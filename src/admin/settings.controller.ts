import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseEnumPipe, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthGuard, CurrentUser, Roles } from '../auth/auth.guard';
import { AuditService } from '../common/audit.service';
import type { ConsentKey } from '../common/constants';
import { CryptoService } from '../common/crypto.service';
import { Settings, SettingsService } from '../common/settings.service';
import { JobsService } from '../integrations/jobs.service';
import { AuditLog, BlockedBank, ConsentText, Job, Lead, State, User } from '../models';
import { ConsentTextDto, CreateBankDto, CreateUserDto, JobFilterDto, PageDto, ServedDto, SettingsDto, UpdateBankDto, UpdateUserDto } from './dto';

const ID = new ParseUUIDPipe();
const CONSENT_KEY = new ParseEnumPipe({ application: 'application', marketing: 'marketing' });

@ApiTags('Admin: settings')
@ApiCookieAuth()
@Controller('admin')
@UseGuards(AuthGuard)
@Roles('admin')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly jobs: JobsService,
    @InjectModel(State) private readonly states: typeof State,
    @InjectModel(BlockedBank) private readonly banks: typeof BlockedBank,
    @InjectModel(User) private readonly users: typeof User,
    @InjectModel(Job) private readonly jobRows: typeof Job,
    @InjectModel(AuditLog) private readonly auditRows: typeof AuditLog,
  ) {}

  @Get('settings')
  getSettings() {
    return this.settings.all();
  }

  @Put('settings')
  async putSettings(@Body() dto: SettingsDto, @Req() req: Request) {
    const next = { ...(await this.settings.all()), ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) } as Settings;
    if (next.loanMin > next.loanMax) throw new BadRequestException('The smallest loan cannot be more than the largest');
    if (next.callingHours.start >= next.callingHours.end) throw new BadRequestException('Calling hours must end after they start');
    if (next.declineNotice.enabled && /\[[^\]]+\]/.test(next.declineNotice.subject + next.declineNotice.body)) {
      throw new BadRequestException('Replace the [bracketed] placeholders in the decline notice before switching it on');
    }
    await this.audit.log(req, 'settings.update', undefined, { changed: Object.keys(dto) });
    return this.settings.update(dto as Partial<Settings>);
  }

  @Get('states')
  listStates() {
    return this.states.findAll({ order: ['name'] });
  }

  @Put('states/:code')
  async putState(@Param('code') code: string, @Body() dto: ServedDto, @Req() req: Request) {
    const state = await this.states.findByPk(code);
    if (!state) throw new NotFoundException('State not found');
    await this.audit.log(req, 'state.update', code, { served: dto.served });
    return state.update({ served: dto.served });
  }

  @Get('blocked-banks')
  async listBanks() {
    return (await this.banks.findAll({ order: ['name'] })).map(bankView);
  }

  @Post('blocked-banks')
  async addBank(@Body() dto: CreateBankDto, @Req() req: Request) {
    await this.audit.log(req, 'bank.add', dto.name);
    return bankView(await this.banks.create({ name: dto.name, routingNumbers: dto.routingNumbers }));
  }

  @Put('blocked-banks/:id')
  async putBank(@Param('id', ID) id: string, @Body() dto: UpdateBankDto, @Req() req: Request) {
    const bank = await this.bank(id);
    await this.audit.log(req, 'bank.update', bank.name, dto);
    return bankView(await bank.update({ ...dto }));
  }

  @Delete('blocked-banks/:id')
  async deleteBank(@Param('id', ID) id: string, @Req() req: Request) {
    const bank = await this.bank(id);
    await this.audit.log(req, 'bank.delete', bank.name);
    await bank.destroy();
    return { ok: true };
  }

  @Get('consent-texts')
  async listConsents() {
    const t = await this.settings.consentTexts();
    return [consentView(t.application), consentView(t.marketing)];
  }

  @Put('consent-texts/:key')
  @ApiParam({ name: 'key', enum: ['application', 'marketing'] })
  async putConsent(@Param('key', CONSENT_KEY) key: ConsentKey, @Body() dto: ConsentTextDto, @Req() req: Request) {
    await this.audit.log(req, 'consent.publish', key);
    return consentView(await this.settings.publishConsent(key, dto.body.trim()));
  }

  @Get('users')
  async listUsers() {
    return (await this.users.findAll({ order: ['name'] })).map(userView);
  }

  @Post('users')
  async addUser(@Body() dto: CreateUserDto, @Req() req: Request) {
    const email = dto.email.trim().toLowerCase();
    if (await this.users.count({ where: { email } })) throw new ConflictException('There is already a user with this email');
    const user = await this.users.create({ email, name: dto.name, role: dto.role, passwordHash: await this.crypto.hashPassword(dto.password) });
    await this.audit.log(req, 'user.add', email, { role: dto.role });
    return userView(await user.reload());
  }

  @Put('users/:id')
  async putUser(@Param('id', ID) id: string, @Body() dto: UpdateUserDto, @CurrentUser() me: User, @Req() req: Request) {
    const user = await this.users.findByPk(id);
    if (!user) throw new NotFoundException('User not found');
    if (user.id === me.id && (dto.active === false || (dto.role && dto.role !== 'admin'))) {
      throw new BadRequestException('You cannot remove your own admin access');
    }
    await this.audit.log(req, 'user.update', user.email, { ...dto, password: dto.password ? 'changed' : undefined });
    const endsSessions = dto.password || dto.resetMfa || dto.active === false;
    await user.update({
      ...(dto.name && { name: dto.name }), ...(dto.role && { role: dto.role }), ...(dto.active !== undefined && { active: dto.active }),
      ...(dto.password && { passwordHash: await this.crypto.hashPassword(dto.password), failedAttempts: 0, lockedUntil: null }),
      ...(dto.resetMfa && { totpEnabled: false, totpSecretEnc: null, totpLastStep: null }),
      ...(endsSessions && { sessionVersion: user.sessionVersion + 1 }),
    });
    return userView(user);
  }

  @Get('jobs')
  async listJobs(@Query() filter: JobFilterDto) {
    const { rows, count } = await this.jobRows.findAndCountAll({
      where: filter.status ? { status: filter.status } : {}, include: [{ model: Lead, attributes: ['reference'] }], order: [['createdAt', 'DESC']], limit: 100,
    });
    return {
      total: count,
      items: rows.map((j) => ({ id: j.id, type: j.type, status: j.status, attempts: j.attempts, lastError: j.lastError, leadReference: j.lead?.reference ?? null, createdAt: j.createdAt, nextAttemptAt: j.nextAttemptAt })),
    };
  }

  @Post('jobs/:id/retry') @HttpCode(200)
  async retry(@Param('id', ID) id: string, @Req() req: Request) {
    await this.audit.log(req, 'job.retry', id);
    await this.jobs.retry(id);
    return { ok: true };
  }

  @Get('audit')
  async listAudit(@Query() { page = 1 }: PageDto) {
    const { rows, count } = await this.auditRows.findAndCountAll({ include: [{ model: User, attributes: ['name'] }], order: [['id', 'DESC']], limit: 50, offset: (page - 1) * 50 });
    return { total: count, items: rows.map((r) => ({ id: r.id, action: r.action, user: r.user?.name ?? null, target: r.target, ip: r.ip, createdAt: r.createdAt })) };
  }

  private async bank(id: string): Promise<BlockedBank> {
    const bank = await this.banks.findByPk(id);
    if (!bank) throw new NotFoundException('Bank not found');
    return bank;
  }
}

const bankView = (b: BlockedBank) => ({ id: b.id, name: b.name, routingNumbers: b.routingNumbers, active: b.active });
const consentView = (c: ConsentText) => ({ key: c.key, version: c.version, body: c.body, createdAt: c.createdAt });
const userView = (u: User) => ({ id: u.id, email: u.email, name: u.name, role: u.role, active: u.active, mfaEnabled: u.totpEnabled, lastLoginAt: u.lastLoginAt });
