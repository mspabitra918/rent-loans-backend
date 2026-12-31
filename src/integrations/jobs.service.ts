import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Interval } from "@nestjs/schedule";
import { InjectModel } from "@nestjs/sequelize";
import { waitUntil } from "@vercel/functions";
import { literal, Op, Transaction } from "sequelize";
import type { LeadStatus } from "../common/constants";
import { CryptoService } from "../common/crypto.service";
import { SettingsService } from "../common/settings.service";
import { Job, Lead, LeadConsent } from "../models";
import { confirmationEmail } from "./confirmation-email";
import { postJson, SkipJob } from "./http";
import { MessagingService } from "./messaging.service";
import { MetaService } from "./meta.service";
import { STATUS_EMAILS } from "./status-emails";

export type JobType =
  | "crm_sync"
  | "team_alert"
  | "meta_lead"
  | "meta_lead_called"
  | "decline_notice"
  | "confirmation_email"
  | "status_email"
  | "bank_verification";

const MAX_ATTEMPTS = 8;
const LEASE_MS = 120_000;

@Injectable()
export class JobsService {
  private readonly logger = new Logger("Jobs");
  private current: Promise<void> | null = null;
  private again = false;

  constructor(
    @InjectModel(Job) private readonly jobs: typeof Job,
    @InjectModel(Lead) private readonly leads: typeof Lead,
    private readonly crypto: CryptoService,
    private readonly settings: SettingsService,
    private readonly messaging: MessagingService,
    private readonly meta: MetaService,
    private readonly config: ConfigService,
  ) {}

  /** Call inside the transaction that changes the lead, so neither can exist without the other. */
  async enqueue(
    type: JobType,
    leadId: string,
    transaction: Transaction,
    options: { once?: boolean; payload?: object } = {},
  ): Promise<void> {
    const values = {
      type,
      leadId,
      payload: options.payload ?? {},
      dedupeKey: options.once ? `${type}:${leadId}` : null,
    };
    await this.jobs.bulkCreate([values], {
      transaction,
      ignoreDuplicates: true,
    });
  }

  /**
   * Deliver now instead of waiting for the next tick; used after commit.
   * Vercel freezes the function once the response is sent, so waitUntil keeps it alive until delivery ends.
   * Elsewhere waitUntil does nothing and the jobs simply run in the background.
   */
  kick(): void {
    waitUntil(this.run());
  }

  @Interval(50000)
  run(): Promise<void> {
    // A run in progress may already have made its last claim, so ask it to look once more.
    this.again = true;
    this.current ??= this.drain().finally(() => {
      this.current = null;
    });
    return this.current;
  }

  private async drain(): Promise<void> {
    try {
      while (this.again) {
        this.again = false;
        for (
          let batch = await this.claim();
          batch.length;
          batch = await this.claim()
        )
          await Promise.all(batch.map((j) => this.deliver(j)));
      }
    } catch (e) {
      this.logger.error(`Job run failed: ${(e as Error).message}`);
    }
  }

  async retry(id: string): Promise<void> {
    await this.jobs.update(
      {
        status: "pending",
        attempts: 0,
        nextAttemptAt: new Date(),
        lastError: null,
      },
      { where: { id, status: ["failed", "skipped"] } },
    );
    this.kick();
  }

  /** SKIP LOCKED plus a lease lets several API instances share the queue; a crash returns the job after the lease. */
  private claim(): Promise<Job[]> {
    return this.jobs.sequelize!.transaction(async (transaction) => {
      const rows = await this.jobs.findAll({
        where: { status: "pending", nextAttemptAt: { [Op.lte]: new Date() } },
        order: [
          [
            literal(`CASE WHEN type = 'team_alert' THEN 0 ELSE 1 END`) as any,
            "ASC",
          ],
          ["nextAttemptAt", "ASC"],
        ],
        limit: 10,
        lock: transaction.LOCK.UPDATE,
        skipLocked: true,
        transaction,
      });
      await this.jobs.update(
        {
          attempts: literal("attempts + 1") as any,
          nextAttemptAt: new Date(Date.now() + LEASE_MS),
        },
        { where: { id: rows.map((r) => r.id) }, transaction },
      );
      rows.forEach((r) => {
        r.attempts += 1;
      });
      return rows;
    });
  }

  private async deliver(job: Job): Promise<void> {
    const finish = (values: object) =>
      this.jobs.update(values, { where: { id: job.id } });
    try {
      const lead = await this.leads.findByPk(job.leadId!);
      if (!lead) throw new SkipJob("Lead no longer exists");
      await this.handle(job, lead);
      await finish({ status: "sent", lastError: null });
    } catch (e) {
      const message = String((e as Error).message).slice(0, 500);
      if (e instanceof SkipJob) {
        await finish({ status: "skipped", lastError: message });
        return;
      }
      this.logger.error(
        `${job.type} ${job.id} attempt ${job.attempts} failed: ${message}`,
      );
      const delay = Math.min(30_000 * 2 ** (job.attempts - 1), 6 * 3_600_000);
      await finish(
        job.attempts >= MAX_ATTEMPTS
          ? { status: "failed", lastError: message }
          : { lastError: message, nextAttemptAt: new Date(Date.now() + delay) },
      );
    }
  }

  private async handle(job: Job, lead: Lead): Promise<void> {
    switch (job.type as JobType) {
      case "crm_sync":
        return this.syncCrm(lead);
      case "team_alert":
        return this.alertTeam(job, lead);
      case "meta_lead":
        return this.meta.send(lead, {
          name: "Lead",
          eventId: lead.eventId,
          time: lead.createdAt,
        });
      case "meta_lead_called":
        return this.meta.send(lead, {
          name: "LeadCalled",
          eventId: `${lead.eventId}-called`,
          time: new Date(job.payload.at),
        });
      case "decline_notice":
        return this.declineNotice(lead);
      case "confirmation_email":
        return this.confirmApplication(lead);
      case "status_email": {
        const status = job.payload.status as LeadStatus;
        // A delayed "approved" must not arrive after the application was declined.
        if (lead.status !== status)
          throw new SkipJob(`Lead has since moved to ${lead.status}`);
        return this.emailApplicant(lead, STATUS_EMAILS[status]);
      }
      case "bank_verification":
        return this.verifyBank(lead);
    }
  }

  private async syncCrm(lead: Lead): Promise<void> {
    const url = this.config.get<string>("CRM_WEBHOOK_URL");
    if (!url) throw new SkipJob("CRM is not configured");
    const consents = await LeadConsent.findAll({ where: { leadId: lead.id } });
    await postJson(
      url,
      {
        id: lead.id,
        reference: lead.reference,
        status: lead.status,
        rejectReason: lead.rejectReason,
        firstName: lead.firstName,
        lastName: lead.lastName,
        email: this.crypto.decrypt(lead.emailEnc),
        phone: this.crypto.decrypt(lead.phoneEnc),
        state: lead.state,
        timezone: lead.timezone,
        loanAmount: lead.loanAmount,
        monthlyIncome: Number(this.crypto.decrypt(lead.monthlyIncomeEnc)),
        employment: lead.employment,
        payFrequency: lead.payFrequency,
        accountType: lead.accountType,
        routingNumber: this.crypto.decrypt(lead.routingEnc),
        verificationChoice: lead.verificationChoice,
        callbackAt: lead.callbackAt,
        angle: lead.angle,
        utm: lead.utm,
        pageVersion: lead.pageVersion,
        consents: consents.map((c) => ({
          type: c.type,
          granted: c.granted,
          version: c.version,
          wording: c.wording,
          ip: c.ip,
          at: c.createdAt,
        })),
        createdAt: lead.createdAt,
        updatedAt: lead.updatedAt,
      },
      this.config.get("CRM_WEBHOOK_SECRET"),
    );
  }

  private async alertTeam(job: Job, lead: Lead): Promise<void> {
    const list = (key: string) =>
      (this.config.get<string>(key) ?? "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
    const sms = list("ALERT_PHONES").map((to) => ({
      id: `sms:${to}`,
      send: (t: string) => this.messaging.sms(to, t),
    }));
    const email = list("ALERT_EMAILS").map((to) => ({
      id: `email:${to}`,
      send: (t: string) =>
        this.messaging.email(to, `Call request ${lead.reference}`, t),
    }));
    const targets = [...sms, ...email];
    if (!targets.length)
      throw new SkipJob("No alert recipients are configured");

    // No applicant details: these messages leave our systems.
    const when =
      lead.verificationChoice === "call_now" ? "now" : "within 5 minutes";
    const text = `Call request ${lead.reference}: call ${when}. Open the queue: ${this.config.get("ADMIN_URL", "http://localhost:3001").replace(/\/$/, "")}/admin`;
    const done: string[] = job.payload.done ?? [];
    let failure: Error | undefined;
    for (const target of targets.filter((t) => !done.includes(t.id))) {
      try {
        await target.send(text);
        done.push(target.id);
      } catch (e) {
        failure = e as Error;
      }
    }
    // Remember who was reached so a retry does not alert them twice.
    await this.jobs.update(
      { payload: { ...job.payload, done } },
      { where: { id: job.id } },
    );
    if (failure) throw failure;
  }

  private async declineNotice(lead: Lead): Promise<void> {
    const { declineNotice } = await this.settings.all();
    if (!declineNotice.enabled)
      throw new SkipJob("Decline notices are switched off");
    if (!["Rejected", "Declined"].includes(lead.status))
      throw new SkipJob("Lead is no longer declined");
    const fill = (t: string) =>
      t
        .replaceAll("{{firstName}}", lead.firstName)
        .replaceAll("{{reference}}", lead.reference);
    await this.messaging.email(
      this.crypto.decrypt(lead.emailEnc),
      fill(declineNotice.subject),
      fill(declineNotice.body),
    );
  }

  /** Tells the applicant about a new status. The decline notice, when switched on, replaces the general email. */
  async enqueueStatusEmail(
    leadId: string,
    status: LeadStatus,
    transaction: Transaction,
  ): Promise<void> {
    if (status === "Rejected" || status === "Declined") {
      const { declineNotice } = await this.settings.all();
      if (declineNotice.enabled)
        return this.enqueue("decline_notice", leadId, transaction);
    }
    return this.enqueue("status_email", leadId, transaction, {
      payload: { status },
    });
  }

  private async confirmApplication(lead: Lead): Promise<void> {
    const { subject, text, html } = confirmationEmail(
      lead,
      this.config.getOrThrow<string>("SITE_URL"),
    );
    await this.messaging.email(
      this.crypto.decrypt(lead.emailEnc),
      subject,
      text,
      html,
    );
  }

  private async emailApplicant(
    lead: Lead,
    email: { subject: string; body: string },
  ): Promise<void> {
    const { rejectionMessages } = await this.settings.all();
    const reason =
      rejectionMessages[lead.rejectReason as "bank" | "prepaid"] ??
      "We cannot take your application further.";
    const fill = (t: string) =>
      t
        .replaceAll("{{reference}}", lead.reference)
        .replaceAll("{{reason}}", reason);
    const text = [
      `Hi ${lead.firstName},`,
      fill(email.body),
      `Your reference is ${lead.reference}.`,
      `Questions? Our contact details are at ${this.config.get("SITE_URL")}`,
    ].join("\n\n");
    await this.messaging.email(
      this.crypto.decrypt(lead.emailEnc),
      fill(email.subject),
      text,
    );
  }

  private async verifyBank(lead: Lead): Promise<void> {
    const url = this.config.get<string>("BANK_VERIFY_URL");
    if (!url) throw new SkipJob("Bank verification is not configured");
    await postJson(
      url,
      {
        reference: lead.reference,
        firstName: lead.firstName,
        lastName: lead.lastName,
        routingNumber: this.crypto.decrypt(lead.routingEnc),
        accountType: lead.accountType,
      },
      this.config.get("BANK_VERIFY_SECRET"),
    );
  }
}
