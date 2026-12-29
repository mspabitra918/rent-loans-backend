import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class CaptchaService {
  constructor(private readonly config: ConfigService) {}

  /** Checked before a code is texted, or with the application itself when OTP_REQUIRED=false. */
  async verify(token: string | undefined, ip?: string): Promise<void> {
    const secret = this.config.get<string>('TURNSTILE_SECRET');
    if (!secret) return;
    const result: any = token
      ? await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          body: new URLSearchParams({ secret, response: token, ...(ip && { remoteip: ip }) }),
          signal: AbortSignal.timeout(8000),
        }).then((r) => r.json()).catch(() => null)
      : null;
    if (!result?.success) throw new BadRequestException({ code: 'CAPTCHA_FAILED', message: 'We could not confirm you are human. Please try again.' });
  }
}
