import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import type { Request } from 'express';
import { Op } from 'sequelize';
import { AuditLog, User } from '../models';

@Injectable()
export class AuditService {
  constructor(@InjectModel(AuditLog) private readonly logs: typeof AuditLog) {}

  /** For screens that refresh themselves: one entry per person every 15 minutes, not one per refresh. */
  async logView(req: Request, action: string): Promise<void> {
    const userId = (req as Request & { user?: User }).user?.id ?? null;
    const recent = await this.logs.count({ where: { userId, action, createdAt: { [Op.gt]: new Date(Date.now() - 15 * 60_000) } } });
    if (!recent) await this.log(req, action);
  }

  /** Awaited by callers on purpose: if the access cannot be logged, it does not happen. */
  async log(req: Request, action: string, target?: string, details?: object, user?: User): Promise<void> {
    const actor = user ?? (req as Request & { user?: User }).user;
    await this.logs.create({ userId: actor?.id ?? null, action, target: target ?? null, details: details ?? null, ip: req.ip ?? null });
  }
}
