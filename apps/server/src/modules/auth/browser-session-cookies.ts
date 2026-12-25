import { ForbiddenException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { CookieOptions, Request, Response } from "express";

export function webOrigins(config: ConfigService) {
  return config.get<string>("WEB_ORIGIN", "http://localhost:10086").split(",").map((origin) => origin.trim());
}

const cookieName = (sessionId: string) => `perfectly_session_${sessionId}`;

@Injectable()
export class BrowserSessionCookies {
  constructor(private readonly config: ConfigService) {}

  requireOrigin(request: Request) {
    const origin = request.get("origin");
    if (!origin || !webOrigins(this.config).includes(origin)) {
      throw new ForbiddenException("浏览器来源未获授权");
    }
  }

  read(request: Request, sessionId: string) {
    this.requireOrigin(request);
    const prefix = `${cookieName(sessionId)}=`;
    const cookie = request.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
    const value = cookie?.slice(prefix.length);
    return value && /^[a-f0-9]{64}$/.test(value) ? value : undefined;
  }

  send<T>(request: Request, response: Response, grant: { sessionId: string; body: T; cookie?: { value: string; expires?: Date } }) {
    response.set("Cache-Control", "no-store");
    if (grant.cookie) {
      response.cookie(cookieName(grant.sessionId), grant.cookie.value, { ...this.options(request), expires: grant.cookie.expires });
    }
    return grant.body;
  }

  clear(request: Request, response: Response, sessionId: string) {
    response.clearCookie(cookieName(sessionId), this.options(request));
  }

  private options(request: Request): CookieOptions {
    const secure = request.secure || request.get("origin")?.startsWith("https://") === true;
    return { httpOnly: true, secure, sameSite: secure ? "none" : "lax", path: "/api/v1/auth" };
  }
}
