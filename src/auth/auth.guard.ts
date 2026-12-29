import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { InjectModel } from "@nestjs/sequelize";
import type { Request } from "express";
import type { Role } from "../common/constants";
import { User } from "../models";

export const SESSION_COOKIE = "rl_session";
export const Roles = (...roles: Role[]) => SetMetadata("roles", roles);
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): User =>
    ctx.switchToHttp().getRequest().user,
);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    @InjectModel(User) private readonly users: typeof User,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: User }>();
    // A cross-site page cannot add this header, which backs up the SameSite cookie against CSRF.
    if (
      !["GET", "HEAD"].includes(req.method) &&
      req.get("x-requested-with") !== "rent-loan-admin"
    ) {
      throw new ForbiddenException("Missing X-Requested-With header");
    }
    const claims = await this.jwt
      .verifyAsync<{
        sub: string;
        use: string;
        v: number;
      }>(req.cookies?.[SESSION_COOKIE] ?? "")
      .catch(() => null);
    const user =
      claims?.use === "session" ? await this.users.findByPk(claims.sub) : null;
    if (!user?.active || !user.totpEnabled || user.sessionVersion !== claims?.v)
      throw new UnauthorizedException("Please sign in");
    req.user = user;

    const roles = this.reflector.getAllAndOverride<Role[]>("roles", [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (roles && !roles.includes(user.role))
      throw new ForbiddenException("Your role cannot do this");
    return true;
  }
}
