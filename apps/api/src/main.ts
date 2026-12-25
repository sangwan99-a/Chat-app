import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { privateNoStore } from './security/private-no-store.middleware';

async function bootstrap() {
  // Configure the parser before Nest initializes routes; message text and file metadata
  // are small JSON payloads, while file bytes use signed object-storage URLs.
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const expressInstance = app.getHttpAdapter().getInstance();
  expressInstance.disable('x-powered-by');
  expressInstance.use(require('express').json({ limit: '512kb' }));
  app.use(privateNoStore);
  app.setGlobalPrefix('api/v1');
  const accessSecret = process.env.JWT_ACCESS_SECRET;
  if (!accessSecret || accessSecret.length < 32 || accessSecret.includes('replace-with')) {
    throw new Error('Set JWT_ACCESS_SECRET to a unique random value of at least 32 characters.');
  }
  const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (origins.length === 0 || origins.includes('*')) {
    throw new Error('CORS_ORIGINS must contain explicit trusted origins; wildcard origins are not allowed.');
  }
  if (process.env.NODE_ENV === 'production' && origins.some((origin) => !origin.startsWith('https://'))) {
    throw new Error('Production CORS_ORIGINS must use HTTPS origins.');
  }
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
