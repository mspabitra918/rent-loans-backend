import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { literal, Op, Transaction, WhereOptions } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { allowedStatuses, CallOutcome, LeadStatus } from '../common/constants';
import { CryptoService } from '../common/crypto.service';
import { SettingsService } from '../common/settings.service';
import { SuppressionService } from '../common/suppression.service';
import { isLegalCallTime } from '../common/time';
import { normalizeEmail, normalizePhone } from '../common/validation';
import { JobsService } from '../integrations/jobs.service';
import { CallLog, Lead, LeadConsent, LeadNote, LeadStatusHistory, Suppression, User } from '../models';
import { LeadFilterDto } from './dto';

export interface CallInput {
  outcome: CallOutcome;
  durationSeconds: number;
  startedAt: Date;
  source: 'manual' | 'webhook';
  direction: 'inbound' | 'outbound';
  externalId?: string;
}

const STAMPS: Partial<Record<LeadStatus, string>> = {
  Contacted: 'contactedAt', Approved: 'approvedAt', Declined: 'declinedAt', Funded: 'fundedAt', Repaid: 'repaidAt',
};
const LEAD_CALLED_SECONDS = 60;

@Injectable()
export class LeadsService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    @InjectModel(Lead) private readonly leads: typeof Lead,
    @InjectModel(Suppression) private readonly suppressions: typeof Suppression,
    private readonly crypto: CryptoService,
    private readonly settings: SettingsService,
    private readonly suppression: SuppressionService,
    private readonly jobs: JobsService,
  ) {}

  async where(f: LeadFilterDto): Promise<WhereOptions> {
    const and: any[] = [];
    if (f.status) and.push({ status: f.status });
    if (f.angle) and.push({ angle: f.angle });
    if (f.state) and.push({ state: f.state });
    and.push(...(await this.dateRange(f.from, f.to)));
    const q = f.search?.trim();
    if (q) {
      const phone = normalizePhone(q);
      if (phone) and.push({ phoneHash: this.suppression.phoneHash(phone) });
      else if (q.includes('@')) and.push({ emailHash: this.crypto.hash('email', normalizeEmail(q)) });
      else {
        const like = { [Op.iLike]: `%${q.replace(/[\\%_]/g, '\\$&')}%` };
        and.push({ [Op.or]: [{ reference: like }, Sequelize.where(literal(`"Lead"."first_name" || ' ' || "Lead"."last_name"`) as any, like as any)] });
      }
    }
    return { [Op.and]: and };
  }

  /** Dates are whole days in the business time zone. */
  private async dateRange(from?: string, to?: string) {
    if (!from && !to) return [];
    const tz = this.db.escape((await this.settings.all()).callingHours.timezone);
    return [
      from && literal(`"Lead"."created_at" >= (${this.db.escape(from)}::date::timestamp AT TIME ZONE ${tz})`),
      to && literal(`"Lead"."created_at" < ((${this.db.escape(to)}::date + 1)::timestamp AT TIME ZONE ${tz})`),
    ].filter(Boolean);
  }

  async list(f: LeadFilterDto) {
    const page = f.page ?? 1;
    const pageSize = f.pageSize ?? 25;
    const { rows, count } = await this.leads.findAndCountAll({
      where: await this.where(f), order: [['createdAt', 'DESC'], ['id', 'ASC']], limit: pageSize, offset: (page - 1) * pageSize,
    });
    return { items: await this.toRows(rows), total: count, page, pageSize };
  }

  async exportRows(f: LeadFilterDto) {
    return this.toRows(await this.leads.findAll({ where: await this.where(f), order: [['createdAt', 'DESC']], limit: 50_000 }));
  }

  async toRows(leads: Lead[]) {
    const blocked = await this.suppressions.findAll({ where: { phoneHash: [...new Set(leads.map((l) => l.phoneHash))], doNotCall: true }, raw: true });
    const dnc = new Set(blocked.map((s) => s.phoneHash));
    return leads.map((l) => this.row(l, dnc.has(l.phoneHash)));
  }

  private row(l: Lead, doNotCall: boolean) {
    return {
      id: l.id, reference: l.reference, firstName: l.firstName, lastName: l.lastName,
      phone: this.crypto.decrypt(l.phoneEnc), email: this.crypto.decrypt(l.emailEnc),
      state: l.state, loanAmount: l.loanAmount, status: l.status, angle: l.angle,
      verificationChoice: l.verificationChoice, callbackAt: l.callbackAt, timezone: l.timezone,
      createdAt: l.createdAt as Date, doNotCall,
    };
  }

  async find(id: string): Promise<Lead> {
    const lead = await this.leads.findByPk(id);
    if (!lead) throw new NotFoundException('Lead not found');
    return lead;
  }

  async detail(id: string, user: User) {
    const author = { model: User, attributes: ['name'] };
    const lead = await this.leads.findByPk(id, {
      include: [
        { model: LeadConsent, separate: true, order: [['type', 'ASC']] },
        { model: LeadNote, separate: true, include: [author], order: [['createdAt', 'DESC']] },
        { model: LeadStatusHistory, separate: true, include: [author], order: [['createdAt', 'DESC']] },
        { model: CallLog, separate: true, include: [author], order: [['startedAt', 'DESC']] },
      ],
    });
    if (!lead) throw new NotFoundException('Lead not found');
    const flags = await this.suppression.check(lead.phoneHash);
    return {
      ...this.row(lead, flags.doNotCall), smsOptOut: flags.smsOptOut,
      monthlyIncome: Number(this.crypto.decrypt(lead.monthlyIncomeEnc)),
      employment: lead.employment, payFrequency: lead.payFrequency, accountType: lead.accountType,
      routingMasked: `•••••${lead.routingLast4}`, rejectReason: lead.rejectReason, utm: lead.utm,
      contactedAt: lead.contactedAt, verifiedAt: lead.verifiedAt, approvedAt: lead.approvedAt, fundedAt: lead.fundedAt, repaidAt: lead.repaidAt,
      allowedStatuses: allowedStatuses(lead.status, user.role, !!lead.verifiedAt),
      consents: lead.consents!.map((c) => ({ type: c.type, granted: c.granted, wording: c.wording, version: c.version, ip: c.ip, pageVersion: c.pageVersion, createdAt: c.createdAt })),
      notes: lead.notes!.map((n) => ({ id: n.id, body: n.body, author: n.user?.name ?? 'Removed user', createdAt: n.createdAt })),
      history: lead.history!.map((h) => ({ id: h.id, from: h.fromStatus, to: h.toStatus, author: h.user?.name ?? 'System', reason: h.reason, createdAt: h.createdAt })),
      calls: lead.calls!.map((c) => ({ id: c.id, direction: c.direction, outcome: c.outcome, durationSeconds: c.durationSeconds, startedAt: c.startedAt, agent: c.user?.name ?? null, source: c.source })),
    };
  }

  async changeStatus(id: string, to: LeadStatus, user: User, reason?: string): Promise<void> {
    await this.db.transaction(async (transaction) => {
      const lead = await this.lock(id, transaction);
      if (!allowedStatuses(lead.status, user.role, !!lead.verifiedAt).includes(to)) {
        throw new ConflictException(to === 'Approved' && !lead.verifiedAt
          ? 'Mark the lead as verified before approving it'
          : `You cannot move this lead from ${lead.status} to ${to}`);
      }
      await this.applyStatus(lead, to, transaction, user.id, reason);
      if (to === 'Verifying') await this.jobs.enqueue('bank_verification', lead.id, transaction, { once: true });
    });
    this.jobs.kick();
  }

  async markVerified(id: string): Promise<void> {
    await this.db.transaction(async (transaction) => {
      const lead = await this.lock(id, transaction);
      if (lead.status !== 'Verifying') throw new ConflictException('Only a lead in Verifying can be marked as verified');
      await lead.update({ verifiedAt: lead.verifiedAt ?? new Date() }, { transaction });
      await this.jobs.enqueue('crm_sync', lead.id, transaction);
    });
    this.jobs.kick();
  }

  /** The gate for every outgoing call: opt-out list, status and local time. */
  async callCheck(lead: Lead) {
    if ((await this.suppression.check(lead.phoneHash)).doNotCall) return { allowed: false, reason: 'This number is on the do-not-call list.' };
    if (lead.status === 'Rejected') return { allowed: false, reason: 'This application was rejected at screening.' };
    if (!isLegalCallTime(new Date(), lead.timezone)) return { allowed: false, reason: `It is outside 8am to 9pm for this applicant (${lead.timezone}).` };
    const phone = this.crypto.decrypt(lead.phoneEnc);
    return { allowed: true, phone, telHref: `tel:${phone}` };
  }

  async recordCall(id: string, call: CallInput, userId?: string): Promise<void> {
    if (call.startedAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('The call start time is in the future');
    await this.db.transaction(async (transaction) => {
      const lead = await this.lock(id, transaction);
      if (call.externalId && (await CallLog.count({ where: { externalId: call.externalId }, transaction }))) return;
      await CallLog.create({ ...call, externalId: call.externalId ?? null, leadId: lead.id, userId: userId ?? null }, { transaction });
      if (call.outcome !== 'answered') return;
      if (lead.status === 'New') await this.applyStatus(lead, 'Contacted', transaction, userId, 'Call answered');
      if (call.durationSeconds > LEAD_CALLED_SECONDS && lead.status !== 'Rejected') {
        await this.jobs.enqueue('meta_lead_called', lead.id, transaction, { once: true, payload: { at: call.startedAt.toISOString() } });
      }
    });
    this.jobs.kick();
  }

  async queue() {
    const leads = await this.leads.findAll({
      where: { status: 'New', createdAt: { [Op.gt]: new Date(Date.now() - 14 * 86_400_000) } }, order: [['createdAt', 'ASC']], limit: 500,
    });
    const items = (await this.toRows(leads)).filter((r) => !r.doNotCall).map((r) => {
      const dueAt = r.verificationChoice === 'scheduled' ? r.callbackAt! : new Date(r.createdAt.getTime() + (r.verificationChoice === 'call_within_5' ? 300_000 : 0));
      return { ...r, dueAt, waitingSeconds: Math.max(0, Math.floor((Date.now() - r.createdAt.getTime()) / 1000)) };
    }).sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
    return { callNow: items.filter((i) => i.verificationChoice !== 'scheduled'), callbacks: items.filter((i) => i.verificationChoice === 'scheduled') };
  }

  /** Counts each lead once per stage it has ever reached, by the day it was submitted. */
  async angleReport(from?: string, to?: string) {
    const range = await this.dateRange(from, to);
    const n = (condition: string, name: string) => [literal(`COUNT(*) FILTER (WHERE ${condition})::int`), name] as any;
    const rows = (await this.leads.findAll({
      where: { [Op.and]: range as any }, group: ['angle'], order: [[literal('submitted') as any, 'DESC']], raw: true,
      attributes: ['angle', n('true', 'submitted'), n(`status = 'Rejected'`, 'rejected'), n('contacted_at IS NOT NULL', 'reached'),
        n('verified_at IS NOT NULL', 'verified'), n('approved_at IS NOT NULL', 'approved'), n('funded_at IS NOT NULL', 'funded'), n('repaid_at IS NOT NULL', 'repaid')],
    })) as any[];
    const keys = ['submitted', 'rejected', 'reached', 'verified', 'approved', 'funded', 'repaid'];
    return { rows, totals: Object.fromEntries(keys.map((k) => [k, rows.reduce((sum, r) => sum + r[k], 0)])) };
  }

  private async lock(id: string, transaction: Transaction): Promise<Lead> {
    const lead = await this.leads.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!lead) throw new NotFoundException('Lead not found');
    return lead;
  }

  private async applyStatus(lead: Lead, to: LeadStatus, transaction: Transaction, userId?: string, reason?: string) {
    const from = lead.status;
    const stamp = STAMPS[to];
    await lead.update({
      status: to,
      ...(stamp && !(lead as any)[stamp] && { [stamp]: new Date() }),
      // Reopening a declined lead requires a fresh verification; overriding a rejection clears its reason.
      ...(from === 'Declined' && { verifiedAt: null, declinedAt: null }),
      ...(from === 'Rejected' && { rejectReason: null }),
    }, { transaction });
    await LeadStatusHistory.create({ leadId: lead.id, userId: userId ?? null, fromStatus: from, toStatus: to, reason: reason ?? null }, { transaction });
    await this.jobs.enqueue('crm_sync', lead.id, transaction);
    await this.jobs.enqueueStatusEmail(lead.id, to, transaction);
  }
}
