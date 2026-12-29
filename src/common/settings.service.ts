import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { ConsentText, Setting } from '../models';
import type { ConsentKey } from './constants';
import type { CallingHours } from './time';

export interface Settings {
  duplicateWindowDays: number;
  loanMin: number;
  loanMax: number;
  loanStep: number;
  callingHours: CallingHours;
  retentionDays: number | null;
  declineNotice: { enabled: boolean; subject: string; body: string };
  rejectionMessages: { bank: string; prepaid: string; duplicate: string };
}

@Injectable()
export class SettingsService {
  constructor(
    @InjectModel(Setting) private readonly settings: typeof Setting,
    @InjectModel(ConsentText) private readonly texts: typeof ConsentText,
  ) {}

  async all(): Promise<Settings> {
    const rows = await this.settings.findAll({ raw: true });
    return Object.fromEntries(rows.map((r) => [r.key, r.value])) as unknown as Settings;
  }

  async update(patch: Partial<Settings>): Promise<Settings> {
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined) await this.settings.upsert({ key, value });
    }
    return this.all();
  }

  async consentTexts(): Promise<Record<ConsentKey, ConsentText>> {
    const find = async (key: ConsentKey) => {
      const row = await this.texts.findOne({ where: { key }, order: [['createdAt', 'DESC']] });
      if (!row) throw new Error(`No ${key} consent wording found. Run the seeders.`);
      return row;
    };
    const [application, marketing] = await Promise.all([find('application'), find('marketing')]);
    return { application, marketing };
  }

  publishConsent(key: ConsentKey, body: string): Promise<ConsentText> {
    return this.texts.create({ key, body, version: new Date().toISOString() });
  }
}
