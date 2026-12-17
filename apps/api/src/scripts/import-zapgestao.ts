import { PrismaClient } from '@prisma/client';
import { randomToken } from '../common/crypto';
import { normalizePhone } from '../modules/contacts/validators';

/**
 * Migração do ZapGestão (SQLite) → FORVANT Atendimento (DATABASE.md §6). Idempotente.
 * Usuários NÃO são migrados (senhas e perfis são recriados com 2FA).
 */
export async function importZapGestao(prisma: PrismaClient, file: string, slug: string) {
  const Database = (await import('better-sqlite3')).default;
  const db = new Database(file, { readonly: true, fileMustExist: true });
  const org = await prisma.organization.findUniqueOrThrow({ where: { slug } });
  let channel = await prisma.channel.findFirst({ where: { organizationId: org.id, name: 'ZapGestão (histórico importado)' } });
  channel ??= await prisma.channel.create({
    data: { organizationId: org.id, kind: 'whatsapp_cloud', name: 'ZapGestão (histórico importado)', status: 'disabled', webhookKey: randomToken(18), verifyToken: randomToken(18) },
  });

  const tags = db.prepare('SELECT * FROM tags').all() as { id: number; name: string; color: string }[];
  const tagMap = new Map<number, string>();
  for (const t of tags) {
    const r = await prisma.tag.upsert({ where: { organizationId_name: { organizationId: org.id, name: t.name } }, create: { organizationId: org.id, name: t.name, color: t.color || '#0E8A5C' }, update: {} });
    tagMap.set(t.id, r.id);
  }

  const qr = db.prepare('SELECT * FROM quick_replies').all() as { shortcut: string; body: string }[];
  for (const q of qr) {
    const body = q.body.replace(/\{\{\s*primeiro_nome\s*\}\}/g, '{{cliente.primeiro_nome}}').replace(/\{\{\s*nome\s*\}\}/g, '{{cliente.nome}}').replace(/\{\{\s*empresa\s*\}\}/g, '{{empresa.nome}}');
    const shortcut = q.shortcut.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30) || 'resposta';
    await prisma.quickReply.upsert({ where: { organizationId_shortcut: { organizationId: org.id, shortcut } }, create: { organizationId: org.id, shortcut, title: shortcut, body }, update: {} });
  }

  const contacts = db.prepare('SELECT * FROM contacts').all() as any[];
  const contactTags = db.prepare('SELECT * FROM contact_tags').all() as { contact_id: number; tag_id: number }[];
  let nContacts = 0, nMessages = 0, nTickets = 0;
  for (const c of contacts) {
    const e164 = normalizePhone(c.phone);
    if (!e164) continue;
    let phone = await prisma.contactPhone.findUnique({ where: { organizationId_e164: { organizationId: org.id, e164 } } });
    if (!phone) {
      const notes = [c.notes, c.company ? `Empresa (ZapGestão): ${c.company}` : null].filter(Boolean).join('\n') || null;
      const created = await prisma.contact.create({
        data: {
          organizationId: org.id,
          name: c.name || c.push_name || e164,
          email: c.email || null,
          notes,
          tags: { connect: contactTags.filter((ct) => ct.contact_id === c.id).map((ct) => ({ id: tagMap.get(ct.tag_id)! })).filter((x) => x.id) },
          phones: { create: { organizationId: org.id, e164, waId: c.jid ? String(c.jid).split('@')[0] : null } },
        },
        include: { phones: true },
      });
      phone = created.phones[0];
      nContacts++;
    }
    const conv = db.prepare('SELECT * FROM conversations WHERE contact_id = ?').get(c.id) as any;
    if (!conv) continue;
    const msgs = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id').all(conv.id) as any[];
    if (!msgs.length) continue;
    const conversation = await prisma.conversation.upsert({
      where: { channelId_contactId: { channelId: channel.id, contactId: phone.contactId } },
      create: { organizationId: org.id, channelId: channel.id, contactId: phone.contactId },
      update: {},
    });
    const protocol = `${org.protocolPrefix}-IMP-${String(conv.id).padStart(6, '0')}`;
    let ticket = await prisma.ticket.findUnique({ where: { protocol } });
    if (!ticket) {
      const first = new Date(msgs[0].created_at + 'Z');
      const last = new Date(msgs[msgs.length - 1].created_at + 'Z');
      ticket = await prisma.ticket.create({
        data: {
          organizationId: org.id, protocol, conversationId: conversation.id, contactId: phone.contactId, channelId: channel.id,
          subject: 'Histórico importado do ZapGestão', status: 'closed', origin: 'import', openedAt: first, closedAt: last, closeReason: 'Importação',
          lastMessageAt: last, lastMessagePreview: (msgs[msgs.length - 1].body ?? '').slice(0, 140),
        },
      });
      nTickets++;
    }
    for (const m of msgs) {
      const externalId = m.wa_id ? `zap:${m.wa_id}` : `zap:local:${m.id}`;
      const r = await prisma.message.createMany({
        data: [{
          organizationId: org.id, channelId: channel.id, conversationId: conversation.id, ticketId: ticket.id,
          direction: m.from_me ? 'outbound' : 'inbound', authorType: m.from_me ? (m.sender === 'Bot' ? 'bot' : 'user') : 'contact',
          authorName: m.sender || null, type: ['text', 'image', 'document', 'audio', 'video', 'sticker'].includes(m.type) ? m.type : 'text',
          body: m.body ?? (m.media_name ? `[mídia não migrada: ${m.media_name}]` : null), externalId,
          status: m.from_me ? 'sent' : 'received', createdAt: new Date(m.created_at + 'Z'),
        }],
        skipDuplicates: true,
      });
      nMessages += r.count;
    }
  }
  db.close();
  console.log(`Importação concluída: ${nContacts} contato(s), ${nTickets} protocolo(s) histórico(s), ${nMessages} mensagem(ns), ${tags.length} etiqueta(s), ${qr.length} resposta(s) rápida(s).`);
}
