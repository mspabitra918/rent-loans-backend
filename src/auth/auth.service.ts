import { Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { InjectModel } from "@nestjs/sequelize";
import type { Request } from "express";
import { literal, Op } from "sequelize";
import { toDataURL } from "qrcode";
import { AuditService } from "../common/audit.service";
import { CryptoService } from "../common/crypto.service";
import { User } from "../models";
import { matchTotp, newTotpSecret } from "./totp";

export const SESSION_HOURS = 10;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

@Injectable()
export class AuthService {
  private readonly dummyHash: Promise<string>;

  constructor(
    @InjectModel(User) private readonly users: typeof User,
    private readonly jwt: JwtService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {
    this.dummyHash = crypto.hashPassword("unused");
  }

  publicUser(u: User) {
    return { id: u.id, email: u.email, name: u.name, role: u.role };
  }

  async login(email: string, password: string, req: Request) {
    const user = await this.users.findOne({
      where: { email: email.trim().toLowerCase(), active: true },
    });
    // Always hash, so response time does not reveal which emails exist.
    const ok = await this.crypto.verifyPassword(
      password,
      user?.passwordHash ?? (await this.dummyHash),
    );
    if (!user || this.isLocked(user) || !ok) {
      if (user && !ok) await this.recordFailure(user, req, "login.failed");
      throw new UnauthorizedException(
        "Email or password is wrong, or the account is locked for a few minutes",
      );
    }

    const mfaToken = await this.jwt.signAsync(
      { sub: user.id, use: "mfa", v: user.sessionVersion },
      { expiresIn: "10m" },
    );
    if (user.totpEnabled) return { mfaToken };

    const secret = newTotpSecret();
    await user.update({
      totpSecretEnc: this.crypto.encrypt(secret),
      totpLastStep: null,
    });
    const uri = `otpauth://totp/${encodeURIComponent(`Rent Loan Admin:${user.email}`)}?secret=${secret}&issuer=${encodeURIComponent("Rent Loan Admin")}`;
    return { mfaToken, setup: { qrDataUrl: await toDataURL(uri), secret } };
  }

  async completeMfa(token: string, code: string, req: Request) {
    const claims = await this.jwt
      .verifyAsync<{ sub: string; use: string; v: number }>(token)
      .catch(() => null);
    const user =
      claims?.use === "mfa" ? await this.users.findByPk(claims.sub) : null;
    if (
      !user?.active ||
      !user.totpSecretEnc ||
      user.sessionVersion !== claims?.v ||
      this.isLocked(user)
    ) {
      throw new UnauthorizedException("Please sign in again");
    }
    const step = matchTotp(
      this.crypto.decrypt(user.totpSecretEnc),
      code,
      Number(user.totpLastStep ?? 0),
    );
    // The conditional update makes each code single-use even for simultaneous requests.
    const [claimed] =
      step === null
        ? [0]
        : await this.users.update(
            {
              totpEnabled: true,
              totpLastStep: step,
              failedAttempts: 0,
              lockedUntil: null,
              lastLoginAt: new Date(),
            },
            {
              where: {
                id: user.id,
                totpLastStep: {
                  [Op.or]: [{ [Op.is]: null }, { [Op.lt]: step }],
                },
              } as any,
            },
          );
    if (!claimed) {
      await this.recordFailure(user, req, "mfa.failed");
      throw new UnauthorizedException(
        "That code is not right. Wait for the next one and try again",
      );
    }
    await this.audit.log(req, "login", undefined, undefined, user);
    const session = await this.jwt.signAsync(
      { sub: user.id, use: "session", v: user.sessionVersion },
      { expiresIn: `${SESSION_HOURS}h` },
    );
    return { user: this.publicUser(user), session };
  }

  /** Ends every session of this user, not only the cookie in this browser. */
  async logout(user: User, req: Request) {
    await user.increment("sessionVersion");
    await this.audit.log(req, "logout");
  }

  private isLocked(user: User): boolean {
    return !!user.lockedUntil && user.lockedUntil > new Date();
  }

  private async recordFailure(user: User, req: Request, action: string) {
    await this.users.update(
      { failedAttempts: literal("failed_attempts + 1") as any },
      { where: { id: user.id } },
    );
    await this.users.update(
      {
        failedAttempts: 0,
        lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000),
      },
      { where: { id: user.id, failedAttempts: { [Op.gte]: MAX_FAILURES } } },
    );
    await this.audit.log(req, action, undefined, undefined, user);
  }
}
