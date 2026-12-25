import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { privateNoStore } from './security/private-no-store.middleware';

async function bootstrap() {
  // Configure the parser before Nest initializes routes; message text and file metadata
  // are small JSON payloads, while file bytes use signed object-storage URLs.
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.getHttpAdapter().getInstance().use(require('express').json({ limit: '512kb' }));
  app.use(privateNoStore);
  app.setGlobalPrefix('api/v1');
  const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins, credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const port = Number(process.env.API_PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
}
bootstrap();
