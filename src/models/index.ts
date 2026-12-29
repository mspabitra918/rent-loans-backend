import { literal } from 'sequelize';
import { BelongsTo, Column, DataType, Default, ForeignKey, HasMany, Model, PrimaryKey, Table } from 'sequelize-typescript';
import type { CallOutcome, ConsentKey, JobStatus, LeadStatus, Role, VerificationChoice } from '../common/constants';

const UuidId = Column({ type: DataType.UUID, primaryKey: true, defaultValue: literal('gen_random_uuid()') });
const Str = Column(DataType.STRING);
const Text = Column(DataType.TEXT);
const Json = Column(DataType.JSONB);
const Dt = Column(DataType.DATE);
const Int = Column(DataType.INTEGER);
const Bool = Column(DataType.BOOLEAN);

@Table({ tableName: 'users', underscored: true })
export class User extends Model {
  @UuidId declare id: string;
  @Str declare email: string;
  @Str declare name: string;
  @Str declare role: Role;
  @Str declare passwordHash: string;
  @Text declare totpSecretEnc: string | null;
  @Bool declare totpEnabled: boolean;
  @Column(DataType.BIGINT) declare totpLastStep: string | null;
  @Bool declare active: boolean;
  @Int declare failedAttempts: number;
  @Dt declare lockedUntil: Date | null;
  @Int declare sessionVersion: number;
  @Dt declare lastLoginAt: Date | null;
}

@Table({ tableName: 'audit_logs', underscored: true, updatedAt: false })
export class AuditLog extends Model {
  @ForeignKey(() => User) @Column(DataType.UUID) declare userId: string | null;
  @BelongsTo(() => User) declare user?: User;
  @Str declare action: string;
  @Str declare target: string | null;
  @Json declare details: object | null;
  @Str declare ip: string | null;
}

@Table({ tableName: 'settings', underscored: true, createdAt: false })
export class Setting extends Model {
  @PrimaryKey @Str declare key: string;
  @Json declare value: unknown;
}

@Table({ tableName: 'states', underscored: true, timestamps: false })
export class State extends Model {
  @PrimaryKey @Str declare code: string;
  @Str declare name: string;
  @Str declare timezone: string;
  @Bool declare served: boolean;
}

@Table({ tableName: 'blocked_banks', underscored: true })
export class BlockedBank extends Model {
  @UuidId declare id: string;
  @Str declare name: string;
  @Column(DataType.ARRAY(DataType.STRING)) declare routingNumbers: string[];
  @Default(true) @Bool declare active: boolean;
}

@Table({ tableName: 'consent_texts', underscored: true, updatedAt: false })
export class ConsentText extends Model {
  @UuidId declare id: string;
  @Str declare key: ConsentKey;
  @Str declare version: string;
  @Text declare body: string;
}

@Table({ tableName: 'leads', underscored: true })
export class Lead extends Model {
  @UuidId declare id: string;
  @Str declare reference: string;
  @Column(DataType.UUID) declare submissionId: string;
  @Column(DataType.UUID) declare eventId: string;
  @Str declare status: LeadStatus;
  @Str declare rejectReason: string | null;
  @Str declare firstName: string;
  @Str declare lastName: string;
  @Text declare emailEnc: string;
  @Str declare emailHash: string;
  @Text declare phoneEnc: string;
  @Str declare phoneHash: string;
  @Str declare state: string;
  @Str declare timezone: string;
  @Int declare loanAmount: number;
  @Text declare monthlyIncomeEnc: string;
  @Str declare employment: string;
  @Str declare payFrequency: string;
  @Str declare accountType: string;
  @Text declare routingEnc: string;
  @Str declare routingLast4: string;
  @Str declare angle: string;
  @Json declare utm: Record<string, string>;
  @Str declare fbp: string | null;
  @Str declare fbc: string | null;
  @Bool declare trackingOptOut: boolean;
  @Str declare verificationChoice: VerificationChoice;
  @Dt declare callbackAt: Date | null;
  @Str declare pageVersion: string;
  @Str declare ip: string | null;
  @Str declare userAgent: string | null;
  @Dt declare contactedAt: Date | null;
  @Dt declare verifiedAt: Date | null;
  @Dt declare approvedAt: Date | null;
  @Dt declare declinedAt: Date | null;
  @Dt declare fundedAt: Date | null;
  @Dt declare repaidAt: Date | null;
  @HasMany(() => LeadConsent) declare consents?: LeadConsent[];
  @HasMany(() => LeadNote) declare notes?: LeadNote[];
  @HasMany(() => LeadStatusHistory) declare history?: LeadStatusHistory[];
  @HasMany(() => CallLog) declare calls?: CallLog[];
}

@Table({ tableName: 'lead_consents', underscored: true, updatedAt: false })
export class LeadConsent extends Model {
  @UuidId declare id: string;
  @ForeignKey(() => Lead) @Column(DataType.UUID) declare leadId: string;
  @Str declare type: ConsentKey;
  @Bool declare granted: boolean;
  @Str declare version: string;
  @Text declare wording: string;
  @Str declare ip: string | null;
  @Str declare userAgent: string | null;
  @Str declare pageVersion: string;
}

@Table({ tableName: 'lead_notes', underscored: true, updatedAt: false })
export class LeadNote extends Model {
  @UuidId declare id: string;
  @ForeignKey(() => Lead) @Column(DataType.UUID) declare leadId: string;
  @ForeignKey(() => User) @Column(DataType.UUID) declare userId: string | null;
  @BelongsTo(() => User) declare user?: User;
  @Text declare body: string;
}

@Table({ tableName: 'lead_status_history', underscored: true, updatedAt: false })
export class LeadStatusHistory extends Model {
  @UuidId declare id: string;
  @ForeignKey(() => Lead) @Column(DataType.UUID) declare leadId: string;
  @ForeignKey(() => User) @Column(DataType.UUID) declare userId: string | null;
  @BelongsTo(() => User) declare user?: User;
  @Str declare fromStatus: string | null;
  @Str declare toStatus: string;
  @Str declare reason: string | null;
}

@Table({ tableName: 'call_logs', underscored: true, updatedAt: false })
export class CallLog extends Model {
  @UuidId declare id: string;
  @ForeignKey(() => Lead) @Column(DataType.UUID) declare leadId: string;
  @ForeignKey(() => User) @Column(DataType.UUID) declare userId: string | null;
  @BelongsTo(() => User) declare user?: User;
  @Str declare externalId: string | null;
  @Str declare source: 'manual' | 'webhook';
  @Str declare direction: 'inbound' | 'outbound';
  @Str declare outcome: CallOutcome;
  @Int declare durationSeconds: number;
  @Dt declare startedAt: Date;
}

@Table({ tableName: 'otp_codes', underscored: true, updatedAt: false })
export class OtpCode extends Model {
  @UuidId declare id: string;
  @Str declare phoneHash: string;
  @Str declare codeHash: string;
  @Default(0) @Int declare attempts: number;
  @Dt declare expiresAt: Date;
  @Dt declare verifiedAt: Date | null;
  @Dt declare usedAt: Date | null;
}

@Table({ tableName: 'suppressions', underscored: true })
export class Suppression extends Model {
  @UuidId declare id: string;
  @Str declare phoneHash: string;
  @Str declare phoneLast4: string;
  @Bool declare doNotCall: boolean;
  @Bool declare smsOptOut: boolean;
  @Str declare reason: string | null;
}

@Table({ tableName: 'jobs', underscored: true })
export class Job extends Model {
  @UuidId declare id: string;
  @ForeignKey(() => Lead) @Column(DataType.UUID) declare leadId: string | null;
  @BelongsTo(() => Lead) declare lead?: Lead;
  @Str declare type: string;
  @Str declare dedupeKey: string | null;
  @Default({}) @Json declare payload: Record<string, any>;
  @Default('pending') @Str declare status: JobStatus;
  @Default(0) @Int declare attempts: number;
  @Default(DataType.NOW) @Dt declare nextAttemptAt: Date;
  @Str declare lastError: string | null;
}

export const MODELS = [
  User, AuditLog, Setting, State, BlockedBank, ConsentText, Lead, LeadConsent, LeadNote,
  LeadStatusHistory, CallLog, OtpCode, Suppression, Job,
];
