import { Body, Controller, ForbiddenException, Header, Headers, HttpCode, Post, RawBodyRequest, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/sequelize';
import { ApiConsumes, ApiHeader, ApiOperation, ApiProduces, ApiProperty, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { IsIn, IsInt, IsISO8601, IsString, Length, Max, Min } from 'class-validator';
import { createHmac } from 'crypto';
import type { Request } from 'express';
import { LeadsService } from '../admin/leads.service';
import { CALL_OUTCOMES, CallOutcome } from '../common/constants';
import { safeEqual } from '../common/crypto.service';
import { SuppressionService } from '../common/suppression.service';
import { IsUsPhone, normalizePhone } from '../common/validation';
import { Lead } from '../models';

class CallWebhookDto {
  @ApiProperty({ minLength: 1, maxLength: 120 }) @IsString() @Length(1, 120) externalId: string;
  @ApiProperty({ example: '+12125550123' }) @IsUsPhone() phone: string;
  @ApiProperty({ enum: ['inbound', 'outbound'] }) @IsIn(['inbound', 'outbound']) direction: 'inbound' | 'outbound';
  @ApiProperty({ enum: CALL_OUTCOMES }) @IsIn(CALL_OUTCOMES) outcome: CallOutcome;
  @ApiProperty({ type: 'integer', minimum: 0, maximum: 86_400 }) @IsInt() @Min(0) @Max(86_400) durationSeconds: number;
  @ApiProperty({ format: 'date-time' }) @IsISO8601({ strict: true }) startedAt: string;
}

const STOP = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'REVOKE', 'OPTOUT'];
const START = ['START', 'UNSTOP'];

@ApiTags('Webhooks')
@Controller('webhooks')
@SkipThrottle()
export class WebhooksController {
  constructor(
    private readonly config: ConfigService,
    private readonly leads: LeadsService,
    private readonly suppression: SuppressionService,
    @InjectModel(Lead) private readonly leadRows: typeof Lead,
  ) {}

  @Post('calls') @HttpCode(200)
  @ApiHeader({ name: 'x-webhook-signature', required: true, description: 'Hex HMAC-SHA256 of the raw body using CALL_WEBHOOK_SECRET' })
  async call(@Req() req: RawBodyRequest<Request>, @Headers('x-webhook-signature') signature: string, @Body() dto: CallWebhookDto) {
    const secret = this.config.get<string>('CALL_WEBHOOK_SECRET');
    const expected = secret && req.rawBody && createHmac('sha256', secret).update(req.rawBody).digest('hex');
    if (!expected || !safeEqual(expected, signature ?? '')) throw new ForbiddenException('Bad signature');
    const lead = await this.leadRows.findOne({ where: { phoneHash: this.suppression.phoneHash(normalizePhone(dto.phone)!) }, order: [['createdAt', 'DESC']] });
    if (!lead) return { matched: false };
    await this.leads.recordCall(lead.id, {
      externalId: dto.externalId, outcome: dto.outcome, direction: dto.direction, durationSeconds: dto.durationSeconds, startedAt: new Date(dto.startedAt), source: 'webhook',
    });
    return { matched: true };
  }

  /** Twilio inbound messages: STOP and START keep the opt-out list current. */
  @Post('sms') @HttpCode(200) @Header('content-type', 'text/xml')
  @ApiOperation({ summary: 'Twilio inbound messages: STOP and START keep the opt-out list current' })
  @ApiConsumes('application/x-www-form-urlencoded') @ApiProduces('text/xml')
  @ApiHeader({ name: 'x-twilio-signature', required: true })
  async sms(@Req() req: Request, @Headers('x-twilio-signature') signature: string) {
    const token = this.config.get<string>('TWILIO_AUTH_TOKEN');
    const url = this.config.get<string>('TWILIO_INBOUND_URL');
    const body = (req.body ?? {}) as Record<string, string>;
    const signed = url + Object.keys(body).sort().map((k) => k + body[k]).join('');
    if (!token || !url || !safeEqual(createHmac('sha1', token).update(signed).digest('base64'), signature ?? '')) throw new ForbiddenException('Bad signature');
    const phone = normalizePhone(body.From);
    const word = String(body.Body ?? '').trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (phone && STOP.includes(word)) await this.suppression.set(phone, { smsOptOut: true }, `Replied ${word}`);
    if (phone && START.includes(word)) await this.suppression.set(phone, { smsOptOut: false }, `Replied ${word}`);
    return '<Response/>';
  }
}
