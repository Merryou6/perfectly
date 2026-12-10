import { Controller, Get } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

export function isDisposableAcceptanceDatabase(environment: string | undefined, flag: string | undefined, url: string | undefined) {
  if (environment !== "test" || flag !== "yes" || !url) return false;
  try {
    const database = new URL(url);
    return database.protocol === "mysql:" && ["127.0.0.1", "localhost", "[::1]"].includes(database.hostname)
      && /^\/perfectly_test_[a-z0-9_]+$/.test(database.pathname)
      && !database.search && !database.hash;
  } catch {
    return false;
  }
}

@Controller("health")
export class HealthController {
  constructor(private readonly config: ConfigService) {}

  @Get()
  check() {
    return {
      status: "ok",
      service: "perfectly-api",
      timestamp: new Date().toISOString(),
      ...(isDisposableAcceptanceDatabase(
        this.config.get<string>("NODE_ENV"),
        this.config.get<string>("PERFECTLY_DISPOSABLE_DB"),
        this.config.get<string>("DATABASE_URL"),
      ) ? { disposableAcceptanceDatabase: true } : {}),
    };
  }
}
