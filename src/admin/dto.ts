import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateNested,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from "class-validator";
import {
  CALL_OUTCOMES,
  CallOutcome,
  JobStatus,
  LeadStatus,
  Role,
  ROLES,
  STATUSES,
} from "../common/constants";
import { isTimezone } from "../common/time";
import { isRoutingNumber, IsUsPhone } from "../common/validation";

@ValidatorConstraint({ name: "timezone" })
class TimezoneRule implements ValidatorConstraintInterface {
  validate = isTimezone;
  defaultMessage = () => "Unknown time zone";
}
@ValidatorConstraint({ name: "routingNumbers" })
class RoutingNumbersRule implements ValidatorConstraintInterface {
  validate = (v: unknown) => Array.isArray(v) && v.every(isRoutingNumber);
  defaultMessage = () =>
    "Every routing number must be a valid 9-digit ABA number";
}
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class DateRangeDto {
  @IsOptional() @Matches(DAY) @IsISO8601({ strict: true }) from?: string;
  @IsOptional() @Matches(DAY) @IsISO8601({ strict: true }) to?: string;
}
export class LeadFilterDto extends DateRangeDto {
  @IsOptional() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @IsIn(STATUSES) status?: LeadStatus;
  @IsOptional() @IsString() @MaxLength(30) angle?: string;
  @IsOptional() @Matches(/^[A-Z]{2}$/) state?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}
export class StatusDto {
  @IsIn(STATUSES) status: LeadStatus;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
export class NoteDto {
  @IsString() @Length(1, 4000) body: string;
}
export class CallDto {
  @IsIn(CALL_OUTCOMES) outcome: CallOutcome;
  @IsInt() @Min(0) @Max(14_400) durationSeconds: number;
  @IsOptional() @IsISO8601({ strict: true }) startedAt?: string;
}
export class SuppressionDto {
  @IsUsPhone() phone: string;
  @IsBoolean() doNotCall: boolean;
  @IsBoolean() smsOptOut: boolean;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

class CallingHoursDto {
  @Validate(TimezoneRule) timezone: string;
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  days: number[];
  @Matches(TIME) start: string;
  @Matches(TIME) end: string;
}
class DeclineNoticeDto {
  @IsBoolean() enabled: boolean;
  @IsString() @Length(1, 200) subject: string;
  @IsString() @Length(1, 10_000) body: string;
}
class RejectionMessagesDto {
  @IsString() @Length(1, 1000) bank: string;
  @IsString() @Length(1, 1000) prepaid: string;
  @IsString() @Length(1, 1000) duplicate: string;
}
export class SettingsDto {
  @IsOptional() @IsInt() @Min(30) @Max(60) duplicateWindowDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) loanMin?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) loanMax?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000) loanStep?: number;
  @IsOptional() @IsInt() @Min(30) @Max(10_000) retentionDays?: number | null;
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CallingHoursDto)
  callingHours?: CallingHoursDto;
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => DeclineNoticeDto)
  declineNotice?: DeclineNoticeDto;
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => RejectionMessagesDto)
  rejectionMessages?: RejectionMessagesDto;
}
export class ServedDto {
  @IsBoolean() served: boolean;
}
export class CreateBankDto {
  @IsString() @Length(1, 120) name: string;
  @Validate(RoutingNumbersRule) @ArrayMaxSize(200) routingNumbers: string[];
}
export class UpdateBankDto {
  @IsOptional() @IsString() @Length(1, 120) name?: string;
  @IsOptional()
  @Validate(RoutingNumbersRule)
  @ArrayMaxSize(200)
  routingNumbers?: string[];
  @IsOptional() @IsBoolean() active?: boolean;
}
export class ConsentTextDto {
  @IsString() @Length(20, 50000) body: string;
}
export class CreateUserDto {
  @IsEmail() @MaxLength(254) email: string;
  @IsString() @Length(1, 120) name: string;
  @IsIn(ROLES) role: Role;
  @IsString() @Length(12, 200) password: string;
}
export class UpdateUserDto {
  @IsOptional() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsIn(ROLES) role?: Role;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsString() @Length(12, 200) password?: string;
  @IsOptional() @IsBoolean() resetMfa?: boolean;
}
export class JobFilterDto {
  @IsOptional()
  @IsIn(["pending", "sent", "failed", "skipped"])
  status?: JobStatus;
}
export class PageDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page?: number;
}
