import { Module } from '@nestjs/common';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';
import { MlsKeyPackagesController } from './mls-key-packages.controller';
import { MlsKeyPackagesService } from './mls-key-packages.service';

@Module({
  controllers: [DevicesController, MlsKeyPackagesController],
  providers: [DevicesService, MlsKeyPackagesService],
})
export class DevicesModule {}
