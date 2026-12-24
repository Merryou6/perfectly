import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { AuthController } from "./auth.controller";
import { ACCESS_TOKEN_SECONDS, AuthService } from "./auth.service";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { BrowserSessionCookies } from "./browser-session-cookies";

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>("JWT_SECRET"),
        signOptions: { expiresIn: ACCESS_TOKEN_SECONDS },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, BrowserSessionCookies],
  exports: [JwtModule, JwtAuthGuard, AuthService, BrowserSessionCookies],
})
export class AuthModule {}
