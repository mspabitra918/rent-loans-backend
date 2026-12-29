import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/sequelize';
import { Op } from 'sequelize';
import { SettingsService } from '../common/settings.service';
import { AuditLog, Lead, OtpCode } from '../models';

@Injectable()
export class RetentionService {
  private readonly logger = new Logger('Retention');

  constructor(
    @InjectModel(Lead) private readonly leads: typeof Lead,
    @InjectModel(OtpCode) private readonly codes: typeof OtpCode,
    @InjectModel(AuditLog) private readonly audit: typeof AuditLog,
    private readonly settings: SettingsService,
  ) {}

  /** Deletes nothing until legal's retention period is set. Open loans are always kept. */
  @Cron('0 30 3 * * *')
  async purge(): Promise<number> {
    await this.codes.destroy({ where: { createdAt: { [Op.lt]: new Date(Date.now() - 86_400_000) } } });
    const { retentionDays } = await this.settings.all();
    if (!retentionDays) return 0;
    const count = await this.leads.destroy({
      where: { updatedAt: { [Op.lt]: new Date(Date.now() - retentionDays * 86_400_000) }, status: { [Op.notIn]: ['Approved', 'Funded', 'Defaulted'] } },
    });
    if (count) await this.audit.create({ action: 'retention.purge', details: { count, retentionDays } });
    this.logger.log(`Purged ${count} leads older than ${retentionDays} days`);
    return count;
  }
}
