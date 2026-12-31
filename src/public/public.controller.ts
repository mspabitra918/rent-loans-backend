import { Body, Controller, Get, HttpCode, Ip, Post, Query, Req } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { ACCOUNT_TYPES, EMPLOYMENT_TYPES, PAY_FREQUENCIES } from '../common/constants';
import { SettingsService } from '../common/settings.service';
import { callbackSlots, hoursText, isOpen, isTimezone } from '../common/time';
import { State } from '../models';
import { ApplicationsService } from './applications.service';
import { CaptchaService } from './captcha.service';
import { ApplicationDto, SendOtpDto, VerifyOtpDto } from './dto';
import { OtpService } from './otp.service';

@ApiTags('Public')
@Controller('public')
export class PublicController {
  constructor(
    private readonly settings: SettingsService,
    private readonly otp: OtpService,
    private readonly captcha: CaptchaService,
    private readonly applications: ApplicationsService,
    @InjectModel(State) private readonly states: typeof State,
  ) {}

  @Get('config')
  async config() {
    const [s, texts, states] = await Promise.all([
      this.settings.all(), this.settings.consentTexts(), this.states.findAll({ attributes: ['code', 'name', 'served'], order: ['name'] }),
    ]);
    return {
      otpRequired: this.otp.required,
      loan: { min: s.loanMin, max: s.loanMax, step: 500 },
      states, employmentTypes: EMPLOYMENT_TYPES, payFrequencies: PAY_FREQUENCIES, accountTypes: ACCOUNT_TYPES,
      consents: {
        application: { version: texts.application.version, text: texts.application.body },
        marketing: { version: texts.marketing.version, text: texts.marketing.body },
      },
      calling: { isOpen: isOpen(s.callingHours, new Date()), hoursText: hoursText(s.callingHours), timezone: s.callingHours.timezone },
    };
  }

  @Get('callback-slots')
  @ApiQuery({ name: 'timezone', required: false, example: 'America/New_York' })
  async slots(@Query('timezone') timezone?: string) {
    const { callingHours } = await this.settings.all();
    const tz = isTimezone(timezone) ? timezone : callingHours.timezone;
    return { timezone: tz, slots: callbackSlots(callingHours, tz) };
  }

  @Post('otp/send') @HttpCode(200) @Throttle({ default: { limit: 8, ttl: 600_000 } })
  async sendOtp(@Body() dto: SendOtpDto, @Ip() ip: string) {
    await this.captcha.verify(dto.captchaToken, ip);
    return this.otp.send(dto.phone);
  }

  @Post('otp/verify') @HttpCode(200) @Throttle({ default: { limit: 20, ttl: 600_000 } })
  verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.otp.verify(dto.phone, dto.code);
  }

  @Post('applications') @HttpCode(200) @Throttle({ default: { limit: 10, ttl: 600_000 } })
  async apply(@Body() dto: ApplicationDto, @Req() req: Request) {
    // With codes on, the captcha was already checked before the code was sent.
    if (!this.otp.required) await this.captcha.verify(dto.captchaToken, req.ip);
    return this.applications.submit(dto, req);
  }
}
