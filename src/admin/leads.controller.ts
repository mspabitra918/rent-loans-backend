import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { ApiCookieAuth, ApiProduces, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthGuard, CurrentUser, Roles } from '../auth/auth.guard';
import { AuditService } from '../common/audit.service';
import { CryptoService } from '../common/crypto.service';
import { SuppressionService } from '../common/suppression.service';
import { normalizePhone } from '../common/validation';
import { LeadNote, Suppression, User } from '../models';
import { CallDto, DateRangeDto, LeadFilterDto, NoteDto, StatusDto, SuppressionDto } from './dto';
import { LeadsService } from './leads.service';

/** Quotes a CSV cell and stops spreadsheets from running applicant text as a formula. */
export function csvCell(value: unknown): string {
  let s = value instanceof Date ? value.toISOString() : String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}

const EXPORT_COLUMNS = ['reference', 'createdAt', 'status', 'firstName', 'lastName', 'phone', 'email', 'state', 'loanAmount', 'angle', 'verificationChoice', 'callbackAt', 'timezone', 'doNotCall'] as const;
const ID = new ParseUUIDPipe();

@ApiTags('Admin: leads')
@ApiCookieAuth()
@Controller('admin')
@UseGuards(AuthGuard)
export class LeadsController {
  constructor(
    private readonly leads: LeadsService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly suppression: SuppressionService,
    @InjectModel(Suppression) private readonly suppressions: typeof Suppression,
  ) {}

  @Get('leads')
  async list(@Query() filter: LeadFilterDto, @Req() req: Request) {
    const result = await this.leads.list(filter);
    // The search text can be a phone number or email, so only its presence is logged.
    await this.audit.log(req, 'leads.list', undefined, { page: result.page, searched: !!filter.search, count: result.items.length });
    return result;
  }

  @Get('leads/export') @Roles('admin') @ApiProduces('text/csv')
  async export(@Query() filter: LeadFilterDto, @Req() req: Request, @Res() res: Response) {
    const rows = await this.leads.exportRows(filter);
    await this.audit.log(req, 'leads.export', undefined, { count: rows.length, status: filter.status, from: filter.from, to: filter.to });
    const lines = [EXPORT_COLUMNS.join(','), ...rows.map((r) => EXPORT_COLUMNS.map((c) => csvCell(r[c])).join(','))];
    res.attachment(`leads-${new Date().toISOString().slice(0, 10)}.csv`).type('text/csv; charset=utf-8').send(`\uFEFF${lines.join('\r\n')}`);
  }

  @Get('leads/:id')
  async detail(@Param('id', ID) id: string, @CurrentUser() user: User, @Req() req: Request) {
    const lead = await this.leads.detail(id, user);
    await this.audit.log(req, 'lead.view', lead.reference);
    return lead;
  }

  @Post('leads/:id/status') @HttpCode(200)
  async status(@Param('id', ID) id: string, @Body() dto: StatusDto, @CurrentUser() user: User) {
    await this.leads.changeStatus(id, dto.status, user, dto.reason);
    return this.leads.detail(id, user);
  }

  @Post('leads/:id/verified') @HttpCode(200)
  async verified(@Param('id', ID) id: string, @CurrentUser() user: User, @Req() req: Request) {
    await this.leads.markVerified(id);
    const lead = await this.leads.detail(id, user);
    await this.audit.log(req, 'lead.verified', lead.reference);
    return lead;
  }

  @Post('leads/:id/notes') @HttpCode(200)
  async note(@Param('id', ID) id: string, @Body() dto: NoteDto, @CurrentUser() user: User) {
    await this.leads.find(id);
    await LeadNote.create({ leadId: id, userId: user.id, body: dto.body });
    return this.leads.detail(id, user);
  }

  @Post('leads/:id/reveal-routing') @HttpCode(200) @Roles('admin', 'underwriter')
  async reveal(@Param('id', ID) id: string, @Req() req: Request) {
    const lead = await this.leads.find(id);
    await this.audit.log(req, 'lead.reveal_routing', lead.reference);
    return { routingNumber: this.crypto.decrypt(lead.routingEnc) };
  }

  @Post('leads/:id/call-check') @HttpCode(200)
  async callCheck(@Param('id', ID) id: string, @Req() req: Request) {
    const lead = await this.leads.find(id);
    const result = await this.leads.callCheck(lead);
    await this.audit.log(req, 'lead.call_check', lead.reference, { allowed: result.allowed });
    return result;
  }

  @Post('leads/:id/calls') @HttpCode(200)
  async call(@Param('id', ID) id: string, @Body() dto: CallDto, @CurrentUser() user: User) {
    const startedAt = dto.startedAt ? new Date(dto.startedAt) : new Date(Date.now() - dto.durationSeconds * 1000);
    await this.leads.recordCall(id, { outcome: dto.outcome, durationSeconds: dto.durationSeconds, startedAt, source: 'manual', direction: 'outbound' }, user.id);
    return this.leads.detail(id, user);
  }

  @Get('queue')
  async queue(@Req() req: Request) {
    await this.audit.logView(req, 'queue.view');
    return this.leads.queue();
  }

  @Get('reports/angles')
  report(@Query() range: DateRangeDto) {
    return this.leads.angleReport(range.from, range.to);
  }

  @Get('suppressions')
  @ApiQuery({ name: 'search', required: false, description: 'Phone number' })
  async listSuppressions(@Query('search') search?: string) {
    const phone = normalizePhone(search);
    if (search && !phone) return [];
    const rows = await this.suppressions.findAll({ where: phone ? { phoneHash: this.suppression.phoneHash(phone) } : {}, order: [['createdAt', 'DESC']], limit: 500 });
    return rows.map((r) => this.suppressionView(r));
  }

  @Post('suppressions') @HttpCode(200)
  async addSuppression(@Body() dto: SuppressionDto, @Req() req: Request) {
    // Adding can only add restrictions; lifting one is a separate, admin-only delete.
    const flags = { ...(dto.doNotCall && { doNotCall: true }), ...(dto.smsOptOut && { smsOptOut: true }) };
    const row = await this.suppression.set(normalizePhone(dto.phone)!, flags, dto.reason || 'Added by staff');
    await this.audit.log(req, 'suppression.add', `***${row.phoneLast4}`, flags);
    return this.suppressionView(row);
  }

  @Delete('suppressions/:id') @HttpCode(200) @Roles('admin')
  async removeSuppression(@Param('id', ID) id: string, @Req() req: Request) {
    const row = await this.suppressions.findByPk(id);
    if (!row) throw new NotFoundException('Entry not found');
    await this.audit.log(req, 'suppression.remove', `***${row.phoneLast4}`);
    await row.destroy();
    return { ok: true };
  }

  private suppressionView(r: Suppression) {
    return { id: r.id, phoneMasked: `(•••) •••-${r.phoneLast4}`, doNotCall: r.doNotCall, smsOptOut: r.smsOptOut, reason: r.reason, createdAt: r.createdAt };
  }
}
