import { Injectable } from '@nestjs/common';
import { Ctx } from '../../common/auth';
import { signExpiring, verifyExpiring } from '../../common/crypto';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { config } from '../../config';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.service';
import { AccessService } from '../tickets/access.service';

const BLOCKED_EXT = /\.(exe|bat|cmd|com|scr|msi|js|vbs|ps1|sh|jar|dll|apk|app|html?|svg)$/i;
const ALLOWED_MIME = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|3gpp)|audio\/(ogg|mpeg|mp4|aac|amr|webm|wav|x-wav)|application\/(pdf|zip|x-zip-compressed|xml|json|msword|vnd\.[\w.+-]+)|text\/(plain|csv|xml))$/;

/** Assinaturas mínimas (magic bytes) para detectar tipo real de arquivos comuns. */
function sniff(buf: Buffer): string | null {
  const h = buf.subarray(0, 12);
  if (h.subarray(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return 'image/jpeg';
  if (h.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (h.subarray(0, 4).toString('latin1') === 'RIFF' && h.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (h.subarray(0, 2).toString('latin1') === 'MZ') return 'application/x-msdownload';
  return null;
}

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  async upload(ctx: Ctx, file: Express.Multer.File | undefined, ticketId: string) {
    if (!file) throw badRequest('Envie um arquivo.');
    const t = await this.access.ticketFor(ctx.user, ticketId);
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8').replace(/[\\/\0]/g, '_').slice(0, 200) || 'arquivo';
    if (BLOCKED_EXT.test(name)) throw badRequest('Tipo de arquivo não permitido.');
    const sniffed = sniff(file.buffer);
    if (sniffed === 'application/x-msdownload') throw badRequest('Tipo de arquivo não permitido.');
    const mime = sniffed ?? (file.mimetype || 'application/octet-stream');
    if (!ALLOWED_MIME.test(mime)) throw badRequest(`Tipo de arquivo não suportado (${mime}).`);
    const a = await this.prisma.attachment.create({
      data: { organizationId: t.organizationId, ticketId: t.id, fileName: name, mimeType: mime, sizeBytes: file.size, status: 'pending', uploadedById: ctx.user.id },
    });
    const key = `org/${t.organizationId}/tickets/${t.id}/${a.id}-${name.replace(/[^\w.\-]+/g, '_').slice(-120)}`;
    const stored = await this.storage.put(key, file.buffer, mime);
    const r = await this.prisma.attachment.update({ where: { id: a.id }, data: { storageKey: key, sha256: stored.sha256, sizeBytes: stored.size, status: 'ready' } });
    await this.audit.fromCtx(ctx, 'attachment.upload', 'attachment', a.id, { ticketId: t.id, fileName: name, size: stored.size });
    return { id: r.id, fileName: r.fileName, mimeType: r.mimeType, sizeBytes: r.sizeBytes };
  }

  /** Emite link temporário após verificar acesso ao protocolo. Cada emissão é auditada. */
  async signedUrl(ctx: Ctx, id: string, download = false) {
    const a = await this.prisma.attachment.findFirst({ where: { id, organizationId: ctx.user.organizationId } });
    if (!a || !a.ticketId) throw notFound('Arquivo');
    await this.access.ticketFor(ctx.user, a.ticketId);
    if (a.status !== 'ready') throw badRequest(a.status === 'failed' ? 'Falha ao obter o arquivo.' : 'Arquivo ainda em processamento.');
    const ttl = config().FILE_URL_TTL_SECONDS;
    const token = signExpiring(`file:${a.id}:${download ? 1 : 0}`, ttl);
    await this.audit.fromCtx(ctx, 'attachment.view', 'attachment', a.id, { ticketId: a.ticketId, fileName: a.fileName });
    return { url: `/api/v1/files/${a.id}?d=${download ? 1 : 0}&t=${encodeURIComponent(token)}`, expiresIn: ttl };
  }

  async openSigned(id: string, token: string, download: boolean) {
    if (!verifyExpiring(`file:${id}:${download ? 1 : 0}`, token)) throw forbidden('Link expirado. Abra o arquivo novamente pelo sistema.');
    const a = await this.prisma.attachment.findUnique({ where: { id } });
    if (!a?.storageKey) throw notFound('Arquivo');
    return { attachment: a, stream: await this.storage.get(a.storageKey) };
  }
}
