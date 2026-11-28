import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  check() {
    return {
      status: 'ok',
      service: 'chat-api',
      timestamp: new Date().toISOString(),
    };
  }
}
