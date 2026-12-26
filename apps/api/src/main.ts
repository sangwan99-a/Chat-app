import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { privateNoStore } from './security/private-no-store.middleware';
import { loadRuntimeConfig } from './security/runtime-config';
import { API_JSON_BODY_LIMIT } from './security/request-body-limits';

// Load the same local .env file before fail-fast validation that ConfigModule
// would otherwise load only after Nest creates the application.
require('dotenv').config();

async function bootstrap() {
  // Fail fast on invalid secrets, CORS origins or production storage settings
  // before opening database and Redis connections through Nest modules.
  const runtime = loadRuntimeConfig(process.env);
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const expressInstance = app.getHttpAdapter().getInstance();
  expressInstance.disable('x-powered-by');
  expressInstance.use(require('express').json({ limit: API_JSON_BODY_LIMIT }));
  app.use(privateNoStore);
  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: runtime.corsOrigins, credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Allow Nest providers (Prisma, Redis, scheduled jobs and sockets) to close
  // cleanly when the process receives SIGTERM/SIGINT from Docker or an orchestrator.
  app.enableShutdownHooks();
  await app.listen(runtime.port, '0.0.0.0');
}

bootstrap().catch((error: unknown) => {
  // Startup failures must be visible to the container runtime and must not
  // leave a process alive that never opened its HTTP listener.
  console.error('Chat API failed to start:', error);
  process.exit(1);
});
