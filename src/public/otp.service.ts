import { BadRequestException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/sequelize';
import { randomInt } from 'crypto';
import { literal, Op, Transaction } from 'sequelize';
import { CryptoService } from '../common/crypto.service';
import { SuppressionService } from '../common/suppression.service';
import { normalizePhone } from '../common/validation';
import { MessagingService } from '../integrations/messaging.service';
import { OtpCode } from '../models';

const RESEND_SECONDS = 45;
const MAX_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

const invalid = () => new BadRequestException({ code: 'OTP_INVALID', message: 'Please confirm your mobile number again' });

@Injectable()
export class OtpService {
  constructor(
    @InjectModel(OtpCode) private readonly codes: typeof OtpCode,
    private readonly crypto: CryptoService,
    private readonly suppression: SuppressionService,
    private readonly messaging: MessagingService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  /** On unless OTP_REQUIRED=false, so a missing setting never drops the check. */
  get required(): boolean {
    return this.config.get<string>('OTP_REQUIRED') !== 'false';
  }

  async send(rawPhone: string) {
    const phone = normalizePhone(rawPhone)!;
    const phoneHash = this.suppression.phoneHash(phone);
    if ((await this.suppression.check(phoneHash)).smsOptOut) {
      throw new BadRequestException({ code: 'SMS_OPTED_OUT', message: 'This number has opted out of our texts. Reply START to a past message from us, or use another number.' });
    }

    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const row = await this.codes.sequelize!.transaction(async (transaction) => {
      await this.codes.sequelize!.query('SELECT pg_advisory_xact_lock(hashtext(:k))', { replacements: { k: `otp:${phoneHash}` }, transaction });
      const recent = await this.codes.findAll({
        where: { phoneHash, createdAt: { [Op.gt]: new Date(Date.now() - 3_600_000) } }, order: [['createdAt', 'DESC']], transaction,
      });
      if (recent.length >= MAX_PER_HOUR || (recent[0] && Date.now() - recent[0].createdAt.getTime() < RESEND_SECONDS * 1000)) {
        throw new HttpException({ statusCode: 429, message: 'Too many codes requested. Wait a little and try again.' }, 429);
      }
      return this.codes.create({ phoneHash, codeHash: this.crypto.hash('otp', `${phoneHash}:${code}`), expiresAt: new Date(Date.now() + 10 * 60_000) }, { transaction });
    });

    try {
      await this.messaging.sms(phone, `${code} is your code to confirm your mobile number. It expires in 10 minutes. We will never call to ask for it.`);
    } catch {
      await row.destroy();
      throw new ServiceUnavailableException('We could not send the text. Check the number and try again.');
    }
    return { sent: true, resendInSeconds: RESEND_SECONDS, ...(this.messaging.isDevSms && { devCode: code }) };
  }

  async verify(rawPhone: string, code: string) {
    const phoneHash = this.suppression.phoneHash(normalizePhone(rawPhone)!);
    const row = await this.codes.findOne({ where: { phoneHash }, order: [['createdAt', 'DESC']] });
    // Count the attempt before comparing, in one statement, so parallel guesses cannot exceed the limit.
    const [counted] = row ? await this.codes.update(
      { attempts: literal('attempts + 1') as any },
      { where: { id: row.id, attempts: { [Op.lt]: MAX_ATTEMPTS }, usedAt: null, expiresAt: { [Op.gt]: new Date() } } },
    ) : [0];
    if (!row || !counted) throw new BadRequestException({ code: 'OTP_EXPIRED', message: 'This code has expired. Request a new one.' });
    if (row.codeHash !== this.crypto.hash('otp', `${phoneHash}:${code}`)) {
      throw new BadRequestException({ code: 'OTP_WRONG', message: 'That code is not right. Check the text and try again.' });
    }
    await row.update({ verifiedAt: new Date() });
    return { otpToken: await this.jwt.signAsync({ use: 'otp', sub: row.id, ph: phoneHash }, { expiresIn: '30m' }) };
  }

  /** Returns the code id when the token proves control of this phone. */
  async readToken(token: string | undefined, phoneHash: string): Promise<string> {
    if (!token) throw invalid();
    const claims = await this.jwt.verifyAsync<{ use: string; sub: string; ph: string }>(token).catch(() => null);
    if (claims?.use !== 'otp' || claims.ph !== phoneHash) throw invalid();
    return claims.sub;
  }

  async consume(id: string, transaction: Transaction): Promise<void> {
    const [n] = await this.codes.update({ usedAt: new Date() }, { where: { id, usedAt: null, verifiedAt: { [Op.ne]: null } } as any, transaction });
    if (!n) throw invalid();
  }
}
