import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';

@Injectable()
export class MessagingService {
  private readonly logger = new Logger('Messaging');
  private readonly mailer?: Transporter;

  constructor(private readonly config: ConfigService) {
    if (config.get('EMAIL_DRIVER') === 'smtp') {
      const port = Number(config.getOrThrow('SMTP_PORT'));
      this.mailer = createTransport({
        host: config.getOrThrow<string>('SMTP_HOST'),
        port,
        // Port 465 is encrypted from the start. Others must upgrade before the password is sent.
        secure: port === 465,
        requireTLS: port !== 465,
        auth: { user: config.getOrThrow<string>('SMTP_USER'), pass: config.getOrThrow<string>('SMTP_PASS') },
      });
    }
  }

  /** True only when texts go to the local log; startup refuses this driver in production. */
  get isDevSms(): boolean {
    return this.config.get('SMS_DRIVER') !== 'twilio' && process.env.NODE_ENV !== 'production';
  }

  /** Low-level send. Texts to applicants must check the opt-out list first. */
  async sms(to: string, body: string): Promise<void> {
    if (this.config.get('SMS_DRIVER') !== 'twilio') {
      this.logger.log(`[dev SMS to ***${to.slice(-4)}] ${body}`);
      return;
    }
    const sid = this.config.getOrThrow<string>('TWILIO_ACCOUNT_SID');
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${sid}:${this.config.get('TWILIO_AUTH_TOKEN')}`).toString('base64')}` },
      body: new URLSearchParams({ To: to, From: this.config.getOrThrow('TWILIO_FROM'), Body: body }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Twilio returned HTTP ${res.status}`);
  }

  async email(to: string, subject: string, text: string, html?: string): Promise<void> {
    if (!this.mailer) {
      this.logger.log(`[dev email] ${subject}`);
      return;
    }
    await this.mailer.sendMail({ from: { name: this.config.getOrThrow<string>('FROM_NAME'), address: this.config.getOrThrow<string>('FROM_EMAIL') }, to, subject, text, html });
  }
}
