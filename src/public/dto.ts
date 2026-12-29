import { Type } from 'class-transformer';
import {
  Equals, IsBoolean, IsEmail, IsIn, IsInt, IsISO8601, IsNumber, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import { ACCOUNT_TYPES, EMPLOYMENT_TYPES, PAY_FREQUENCIES, VERIFICATION_CHOICES, type VerificationChoice } from '../common/constants';
import { IsRoutingNumber, IsUsPhone } from '../common/validation';

const values = (list: { value: string }[]) => list.map((o) => o.value);
const NAME = /^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u;

export class SendOtpDto {
  @IsUsPhone() phone: string;
  @IsOptional() @IsString() @MaxLength(4000) captchaToken?: string;
}

export class VerifyOtpDto {
  @IsUsPhone() phone: string;
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code' }) code: string;
}

export class UtmDto {
  @IsOptional() @IsString() @MaxLength(200) source?: string;
  @IsOptional() @IsString() @MaxLength(200) medium?: string;
  @IsOptional() @IsString() @MaxLength(200) campaign?: string;
  @IsOptional() @IsString() @MaxLength(200) content?: string;
  @IsOptional() @IsString() @MaxLength(200) term?: string;
}

export class ApplicationDto {
  @IsUUID() submissionId: string;
  @IsInt() @Min(1) loanAmount: number;
  @Matches(/^[A-Z]{2}$/) state: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1_000_000) monthlyIncome: number;
  @IsIn(values(EMPLOYMENT_TYPES)) employment: string;
  @IsIn(values(PAY_FREQUENCIES)) payFrequency: string;
  @IsIn(values(ACCOUNT_TYPES)) accountType: string;
  @IsRoutingNumber() routingNumber: string;
  @Length(1, 80) @Matches(NAME, { message: 'Enter your first name' }) firstName: string;
  @Length(1, 80) @Matches(NAME, { message: 'Enter your last name' }) lastName: string;
  @IsEmail({}, { message: 'Enter a valid email address' }) @MaxLength(254) email: string;
  @IsUsPhone() phone: string;
  /** Needed unless OTP_REQUIRED=false. */
  @IsOptional() @IsString() @MaxLength(1000) otpToken?: string;
  /** Used only when OTP_REQUIRED=false. */
  @IsOptional() @IsString() @MaxLength(4000) captchaToken?: string;
  @IsIn(VERIFICATION_CHOICES) verificationChoice: VerificationChoice;
  @ValidateIf((o) => o.verificationChoice === 'scheduled') @IsISO8601({ strict: true }) callbackAt?: string;
  @IsString() @MaxLength(60) timezone: string;
  @Equals(true, { message: 'Agree to calls and texts about your application to continue' }) consentApplication: boolean;
  @IsString() @MaxLength(40) consentApplicationVersion: string;
  @IsBoolean() consentMarketing: boolean;
  @IsString() @MaxLength(40) consentMarketingVersion: string;
  @IsOptional() @IsString() @MaxLength(30) angle?: string;
  @IsOptional() @IsObject() @ValidateNested() @Type(() => UtmDto) utm?: UtmDto;
  @IsOptional() @IsString() @MaxLength(500) fbclid?: string;
  @IsOptional() @IsString() @MaxLength(200) fbp?: string;
  @IsOptional() @IsString() @MaxLength(600) fbc?: string;
  @IsBoolean() trackingOptOut: boolean;
  @IsString() @MaxLength(40) pageVersion: string;
  @IsOptional() @IsString() @MaxLength(200) website?: string;
  /** Milliseconds on the page, measured by the browser. A start time would depend on the visitor's clock being right. */
  @IsOptional() @IsNumber() elapsedMs?: number;
}
