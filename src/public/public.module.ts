import { Module } from '@nestjs/common';
import { ApplicationsService } from './applications.service';
import { CaptchaService } from './captcha.service';
import { OtpService } from './otp.service';
import { PublicController } from './public.controller';

@Module({ controllers: [PublicController], providers: [ApplicationsService, CaptchaService, OtpService] })
export class PublicModule {}
