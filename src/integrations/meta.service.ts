import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { CryptoService } from '../common/crypto.service';
import { Lead } from '../models';
import { SkipJob } from './http';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');

export interface MetaEvent { name: 'Lead' | 'LeadCalled'; eventId: string; time: Date }

@Injectable()
export class MetaService {
  constructor(private readonly config: ConfigService, private readonly crypto: CryptoService) {}

  /**
   * The complete payload sent to Meta. Income, bank, loan, status and approval details
   * must never be added here, and the source URL carries no query string.
   */
  buildEvent(lead: Lead, event: MetaEvent) {
    return {
      event_name: event.name,
      event_time: Math.floor(event.time.getTime() / 1000),
      event_id: event.eventId,
      action_source: event.name === 'Lead' ? 'website' : 'phone_call',
      ...(event.name === 'Lead' && { event_source_url: `${this.config.getOrThrow<string>('SITE_URL').replace(/\/$/, '')}/` }),
      user_data: {
        em: [sha(this.crypto.decrypt(lead.emailEnc))],
        ph: [sha(this.crypto.decrypt(lead.phoneEnc).replace(/\D/g, ''))],
        fn: [sha(lead.firstName.trim().toLowerCase())],
        ln: [sha(lead.lastName.trim().toLowerCase())],
        country: [sha('us')],
        ...(lead.ip && { client_ip_address: lead.ip }),
        ...(lead.userAgent && { client_user_agent: lead.userAgent }),
        ...(lead.fbp && { fbp: lead.fbp }),
        ...(lead.fbc && { fbc: lead.fbc }),
      },
    };
  }

  async send(lead: Lead, event: MetaEvent): Promise<void> {
    if (lead.trackingOptOut) throw new SkipJob('Applicant opted out of ad tracking');
    const pixel = this.config.get<string>('META_PIXEL_ID');
    const token = this.config.get<string>('META_ACCESS_TOKEN');
    if (!pixel || !token) throw new SkipJob('Meta is not configured');
    const test = this.config.get<string>('META_TEST_EVENT_CODE');
    const res = await fetch(`https://graph.facebook.com/${this.config.get('META_API_VERSION') || 'v23.0'}/${pixel}/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ data: [this.buildEvent(lead, event)], ...(test && { test_event_code: test }) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const body: any = await res.json().catch(() => null);
      throw new Error(`Meta HTTP ${res.status}: ${body?.error?.message ?? 'no message'}`);
    }
  }
}
