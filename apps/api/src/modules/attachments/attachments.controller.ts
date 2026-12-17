import { Controller, Get, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { Ctx, Public, RequestCtx } from '../../common/auth';
import { badRequest } from '../../common/errors';
import { config } from '../../config';
import { AttachmentsService } from './attachments.service';

const INLINE = /^(image\/(jpeg|png|webp|gif)|application\/pdf|audio\/|video\/)/;

@ApiTags('attachments')
@Controller()
export class AttachmentsController {
  constructor(private readonly svc: AttachmentsService) {}

  @Post('attachments')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: config().UPLOAD_MAX_MB * 1024 * 1024, files: 1 } }))
  upload(@RequestCtx() ctx: Ctx, @UploadedFile() file: Express.Multer.File, @Query('ticketId') ticketId: string) {
    if (!ticketId) throw badRequest('Informe o protocolo.');
    return this.svc.upload(ctx, file, ticketId);
  }

  @Get('attachments/:id/url')
  url(@RequestCtx() ctx: Ctx, @Param('id', ParseUUIDPipe) id: string, @Query('download') download?: string) {
    return this.svc.signedUrl(ctx, id, download === '1');
  }

  /** Link temporário assinado (sem cookie): validade curta e verificação HMAC. */
  @Public()
  @Get('files/:id')
  async file(@Param('id', ParseUUIDPipe) id: string, @Query('t') t: string, @Query('d') d: string, @Res() res: Response) {
    const download = d === '1';
    const { attachment, stream } = await this.svc.openSigned(id, t ?? '', download);
    const inline = !download && INLINE.test(attachment.mimeType);
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; sandbox");
    if (attachment.sizeBytes) res.setHeader('Content-Length', String(attachment.sizeBytes));
    stream.pipe(res);
  }
}
