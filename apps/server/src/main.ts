import "reflect-metadata";
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { RealtimeGateway } from "./modules/channel/realtime.gateway";
import { webOrigins } from "./modules/auth/browser-session-cookies";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useBodyParser('json', {limit:'320kb'});
  const config = app.get(ConfigService);
  const allowedOrigins = webOrigins(config);

  app.setGlobalPrefix("api/v1");
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  const port = config.get<number>("PORT", 3000);
  app.get(RealtimeGateway).attach(app.getHttpServer(), allowedOrigins);
  app.enableShutdownHooks();
  await app.listen(port, config.get<string>("BIND_HOST", "0.0.0.0"));
  console.log(`Perfectly API listening on http://localhost:${port}/api/v1`);
}

void bootstrap();
