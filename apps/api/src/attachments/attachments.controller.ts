import {
  Body, Controller, Delete, Param, ParseUUIDPipe, Post, UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateAttachmentDto } from './create-attachment.dto';
import { AttachmentsService } from './attachments.service';

@Controller('conversations/:conversationId/attachments')
@UseGuards(JwtAuthGuard)
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Body() dto: CreateAttachmentDto,
  ) {
    return this.attachments.createUpload(user.id, conversationId, dto.sizeBytes);
  }

  @Post(':attachmentId/complete')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('attachmentId', new ParseUUIDPipe()) attachmentId: string,
  ) {
    return this.attachments.completeUpload(user.id, conversationId, attachmentId);
  }

  @Post(':attachmentId/download')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  download(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('attachmentId', new ParseUUIDPipe()) attachmentId: string,
  ) {
    return this.attachments.createDownload(user.id, conversationId, attachmentId);
  }

  @Delete(':attachmentId')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('attachmentId', new ParseUUIDPipe()) attachmentId: string,
  ) {
    return this.attachments.remove(user.id, conversationId, attachmentId);
  }
}
