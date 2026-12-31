import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiProperty, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsEmail, IsString, Matches, MaxLength } from "class-validator";
import type { Request, Response } from "express";
import { User } from "../models";
import { AuthGuard, CurrentUser, SESSION_COOKIE } from "./auth.guard";
import { AuthService, SESSION_HOURS } from "./auth.service";

class LoginDto {
  @ApiProperty({ format: "email" }) @IsEmail() email: string;
  @ApiProperty({ maxLength: 200 }) @IsString() @MaxLength(200) password: string;
}
class MfaDto {
  @ApiProperty({ description: "Returned by POST /api/auth/login" })
  @IsString()
  @MaxLength(1000)
  mfaToken: string;
  @ApiProperty({ example: "123456" })
  @Matches(/^\d{6}$/, { message: "Enter the 6-digit code" }) code: string;
}

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("login")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto.email, dto.password, req);
  }

  @Post("mfa")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async mfa(
    @Body() dto: MfaDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, session } = await this.auth.completeMfa(
      dto.mfaToken,
      dto.code,
      req,
    );
    res.cookie(SESSION_COOKIE, session, {
      ...this.cookie,
      maxAge: SESSION_HOURS * 3_600_000,
    });
    return { user };
  }

  @Get("me")
  @ApiCookieAuth()
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: User) {
    return { user: this.auth.publicUser(user) };
  }

  @Post("logout")
  @ApiCookieAuth()
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async logout(
    @CurrentUser() user: User,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.logout(user, req);
    res.clearCookie(SESSION_COOKIE, this.cookie);
    return { ok: true };
  }

  private readonly cookie = {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/api",
  } as const;
}
