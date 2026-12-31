import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import { randomInt, randomUUID } from "crypto";
import type { Request } from "express";
import { Op } from "sequelize";
import { Sequelize } from "sequelize-typescript";
import { ANGLES } from "../common/constants";
import { CryptoService } from "../common/crypto.service";
import { Settings, SettingsService } from "../common/settings.service";
import { SuppressionService } from "../common/suppression.service";
import { isTimezone, isValidSlot } from "../common/time";
import { normalizeEmail, normalizePhone } from "../common/validation";
import { JobsService } from "../integrations/jobs.service";
import {
  BlockedBank,
  Lead,
  LeadConsent,
  LeadStatusHistory,
  State,
} from "../models";
import { ApplicationDto } from "./dto";
import { OtpService } from "./otp.service";

type RejectReason = "bank" | "prepaid";
const REFERENCE_CHARS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

@Injectable()
export class ApplicationsService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    @InjectModel(Lead) private readonly leads: typeof Lead,
    @InjectModel(State) private readonly states: typeof State,
    @InjectModel(BlockedBank) private readonly banks: typeof BlockedBank,
    private readonly settings: SettingsService,
    private readonly crypto: CryptoService,
    private readonly suppression: SuppressionService,
    private readonly otp: OtpService,
    private readonly jobs: JobsService,
  ) {}

  async submit(dto: ApplicationDto, req: Request) {
    if (dto.website || (dto.elapsedMs !== undefined && dto.elapsedMs < 3000))
      throw new BadRequestException("We could not accept this application");

    const phone = normalizePhone(dto.phone)!;
    const email = normalizeEmail(dto.email);
    const phoneHash = this.suppression.phoneHash(phone);
    const emailHash = this.crypto.hash("email", email);
    const otpId = this.otp.required
      ? await this.otp.readToken(dto.otpToken, phoneHash)
      : null;
    const [settings, texts, state] = await Promise.all([
      this.settings.all(),
      this.settings.consentTexts(),
      this.states.findByPk(dto.state),
    ]);

    // A retry after a lost response gets the original answer instead of "duplicate".
    const previous = await this.leads.findOne({
      where: { submissionId: dto.submissionId, phoneHash },
    });
    if (previous) return this.result(previous, settings);

    if (!state) throw new BadRequestException("Choose your state");
    if (
      dto.loanAmount < settings.loanMin ||
      dto.loanAmount > settings.loanMax
    ) {
      throw new BadRequestException(
        `Choose an amount from $${settings.loanMin} to $${settings.loanMax}`,
      );
    }
    if (
      dto.loanAmount !== settings.loanMax &&
      (dto.loanAmount - settings.loanMin) % 500 !== 0
    ) {
      throw new BadRequestException("Choose an amount in steps of $500");
    }
    if (
      dto.consentApplicationVersion !== texts.application.version ||
      dto.consentMarketingVersion !== texts.marketing.version
    ) {
      throw new ConflictException({
        code: "CONSENT_OUTDATED",
        message: "The consent wording has changed. Please review it again.",
      });
    }
    const timezone = isTimezone(dto.timezone) ? dto.timezone : state.timezone;
    const callbackAt =
      dto.verificationChoice === "scheduled" ? new Date(dto.callbackAt!) : null;
    if (
      callbackAt &&
      !isValidSlot(settings.callingHours, timezone, callbackAt)
    ) {
      throw new BadRequestException({
        code: "SLOT_UNAVAILABLE",
        message: "That time is no longer available. Please pick another.",
      });
    }

    const lead = await this.db.transaction(async (transaction) => {
      // Locks keep two simultaneous submissions from both passing the duplicate check.
      for (const k of [phoneHash, emailHash].sort()) {
        await this.db.query("SELECT pg_advisory_xact_lock(hashtext(:k))", {
          replacements: { k },
          transaction,
        });
      }
      const since = new Date(
        Date.now() - settings.duplicateWindowDays * 86_400_000,
      );
      const duplicate = await this.leads.findOne({
        where: {
          [Op.or]: [{ phoneHash }, { emailHash }],
          createdAt: { [Op.gt]: since },
        },
        transaction,
      });
      if (duplicate)
        return duplicate.submissionId === dto.submissionId &&
          duplicate.phoneHash === phoneHash
          ? duplicate
          : null;

      if (otpId) await this.otp.consume(otpId, transaction);
      const rejectReason = await this.screen(dto);
      const status = rejectReason ? "Rejected" : "New";
      const row = await this.leads.create(
        {
          reference: `RL-${Array.from({ length: 8 }, () => REFERENCE_CHARS[randomInt(REFERENCE_CHARS.length)]).join("")}`,
          submissionId: dto.submissionId,
          eventId: randomUUID(),
          status,
          rejectReason,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          emailEnc: this.crypto.encrypt(email),
          emailHash,
          phoneEnc: this.crypto.encrypt(phone),
          phoneHash,
          state: state.code,
          timezone,
          loanAmount: dto.loanAmount,
          monthlyIncomeEnc: this.crypto.encrypt(String(dto.monthlyIncome)),
          employment: dto.employment,
          payFrequency: dto.payFrequency,
          accountType: dto.accountType,
          routingEnc: this.crypto.encrypt(dto.routingNumber),
          routingLast4: dto.routingNumber.slice(-4),
          angle: ANGLES.includes(dto.angle ?? "") ? dto.angle : "default",
          utm: dto.utm ?? {},
          trackingOptOut: dto.trackingOptOut,
          fbp: dto.trackingOptOut ? null : (dto.fbp ?? null),
          fbc: dto.trackingOptOut
            ? null
            : (dto.fbc ??
              (dto.fbclid ? `fb.1.${Date.now()}.${dto.fbclid}` : null)),
          verificationChoice: dto.verificationChoice,
          callbackAt,
          pageVersion: dto.pageVersion,
          ip: req.ip ?? null,
          userAgent: req.get("user-agent")?.slice(0, 500) ?? null,
        },
        { transaction },
      );

      const proof = {
        leadId: row.id,
        ip: row.ip,
        userAgent: row.userAgent,
        pageVersion: row.pageVersion,
      };
      await LeadConsent.bulkCreate(
        [
          {
            ...proof,
            type: "application",
            granted: true,
            version: texts.application.version,
            wording: texts.application.body,
          },
          {
            ...proof,
            type: "marketing",
            granted: dto.consentMarketing,
            version: texts.marketing.version,
            wording: texts.marketing.body,
          },
        ],
        { transaction },
      );
      await LeadStatusHistory.create(
        {
          leadId: row.id,
          toStatus: status,
          reason: rejectReason && `Screening: ${rejectReason}`,
        },
        { transaction },
      );

      await this.jobs.enqueue("crm_sync", row.id, transaction);
      if (rejectReason) {
        await this.jobs.enqueueStatusEmail(row.id, "Rejected", transaction);
      } else {
        await this.jobs.enqueue("confirmation_email", row.id, transaction, {
          once: true,
        });
        await this.jobs.enqueue("meta_lead", row.id, transaction, {
          once: true,
        });
        if (dto.verificationChoice !== "scheduled")
          await this.jobs.enqueue("team_alert", row.id, transaction, {
            once: true,
          });
      }
      return row;
    });

    if (!lead)
      return {
        outcome: "duplicate",
        message: settings.rejectionMessages.duplicate.replaceAll(
          "{{days}}",
          String(settings.duplicateWindowDays),
        ),
      };
    this.jobs.kick();
    return this.result(lead, settings);
  }

  private async screen(dto: ApplicationDto): Promise<RejectReason | null> {
    if (dto.accountType === "prepaid") return "prepaid";
    if (dto.accountType === "online_bank") return "bank";
    const blocked = await this.banks.count({
      where: {
        active: true,
        routingNumbers: { [Op.contains]: [dto.routingNumber] },
      },
    });
    return blocked ? "bank" : null;
  }

  private result(lead: Lead, settings: Settings) {
    if (lead.rejectReason) {
      return {
        outcome: "rejected",
        message: settings.rejectionMessages[lead.rejectReason as RejectReason],
        reference: lead.reference,
      };
    }
    return {
      outcome: "eligible",
      message: "We have your application.",
      reference: lead.reference,
      eventId: lead.eventId,
      verificationChoice: lead.verificationChoice,
      callbackAt: lead.callbackAt?.toISOString() ?? null,
      timezone: lead.timezone,
    };
  }
}
