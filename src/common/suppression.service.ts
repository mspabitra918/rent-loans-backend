import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Suppression } from '../models';
import { CryptoService } from './crypto.service';

/** The do-not-call and SMS opt-out list. Every call and text goes through check(). */
@Injectable()
export class SuppressionService {
  constructor(
    @InjectModel(Suppression) private readonly rows: typeof Suppression,
    private readonly crypto: CryptoService,
  ) {}

  phoneHash(e164: string): string {
    return this.crypto.hash('phone', e164);
  }

  async check(phoneHash: string): Promise<{ doNotCall: boolean; smsOptOut: boolean }> {
    const row = await this.rows.findOne({ where: { phoneHash } });
    return { doNotCall: row?.doNotCall ?? false, smsOptOut: row?.smsOptOut ?? false };
  }

  async set(e164: string, flags: { doNotCall?: boolean; smsOptOut?: boolean }, reason: string): Promise<Suppression> {
    const phoneHash = this.phoneHash(e164);
    const [row] = await this.rows.findOrCreate({
      where: { phoneHash },
      defaults: { phoneHash, phoneLast4: e164.slice(-4), doNotCall: false, smsOptOut: false, reason },
    });
    return row.update({ ...flags, reason });
  }
}
