import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { privateNoStore } from './security/private-no-store.middleware';
import { loadRuntimeConfig } from './security/runtime-config';

async function bootstrap() {
  // Configure the parser before Nest initializes routes; message text and file metadata
  // are small JSON payloads, while file bytes use signed object-storage URLs.
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const expressInstance = app.getHttpAdapter().getInstance();
  expressInstance.disable('x-powered-by');
  expressInstance.use(require('express').json({ limit: '512kb' }));
  app.use(privateNoStore);
  app.setGlobalPrefix('api/v1');
  const runtime = loadRuntimeConfig(process.env);
  app.enableCors({ origin: runtime.corsOrigins, credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  await app.listen(runtime.port, '0.0.0.0');
}
bootstrap();
