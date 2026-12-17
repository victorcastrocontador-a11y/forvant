import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeWorld, createWorld, openTicketIn, World } from './helpers';

let w: World;
beforeAll(async () => { w = await createWorld(); });
afterAll(async () => { await closeWorld(w); });

const outboxTexts = (to: string) => w.sandbox.outbox.filter((o) => o.msg.to.replace(/\D/g, '') === to).map((o) => o.msg.text ?? '');
let n = 0;
const phone = () => `55119${String(70000000 + ++n * 37).padStart(8, '0')}`;
const cmid = () => `cm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

describe('protocolo', () => {
  it('200 aberturas simultâneas geram protocolos únicos e sequenciais', async () => {
    const svc = w.app.get((await import('../src/modules/tickets/tickets.service')).TicketsService);
    const results = await Promise.all(Array.from({ length: 200 }, () => svc.nextProtocol(w.prisma, w.orgId)));
    expect(new Set(results).size).toBe(200);
    expect(results.every((p) => /^FVT-\d{8}-\d{6}$/.test(p))).toBe(true);
    const nums = results.map((p) => Number(p.slice(-6))).sort((a, b) => a - b);
    expect(nums[199] - nums[0]).toBe(199);
  });
});

describe('fluxo de entrada', () => {
  it('nova conversa: protocolo, menu, roteamento por departamento e atribuição automática', async () => {
    const from = phone();
    const t = await openTicketIn(w, from, '2');
    expect(t.protocol).toMatch(/^FVT-\d{8}-\d{6}$/);
    expect(t.currentDepartmentId).toBe(w.deps.FIS);
    expect(t.assigneeId).toBe(w.users.lucas); // bruno está offline
    const out = outboxTexts(from);
    expect(out.some((x) => x.includes(t.protocol))).toBe(true);
    expect(out.some((x) => x.includes('Fiscal'))).toBe(true); // menu
    expect(out.some((x) => x.includes('Lucas Martins'))).toBe(true); // apresentação
  });

  it('webhook repetido 10x em paralelo gera uma única mensagem', async () => {
    const from = phone();
    const body = { messages: [{ from, name: 'Dup', id: 'wamid.dup-1', text: 'Olá' }] };
    const request = (await import('supertest')).default;
    const rs = await Promise.all(Array.from({ length: 10 }, () => request(w.app.getHttpServer()).post(`/api/v1/webhooks/whatsapp/${w.channelKey}`).send(body)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    await w.drain();
    expect(await w.prisma.message.count({ where: { externalId: 'wamid.dup-1' } })).toBe(1);
  });

  it('rajada de mensagens de contato novo cria um único atendimento', async () => {
    const from = phone();
    await Promise.all(Array.from({ length: 8 }, (_, i) => w.inbound(from, `msg ${i}`)));
    await w.drain();
    const c = await w.prisma.contactPhone.findMany({ where: { e164: '+' + from } });
    expect(c).toHaveLength(1);
    expect(await w.prisma.ticket.count({ where: { contactId: c[0].contactId } })).toBe(1);
    expect(await w.prisma.message.count({ where: { ticket: { contactId: c[0].contactId }, direction: 'inbound' } })).toBe(8);
  });

  it('status de entrega é monotônico (read não volta para delivered)', async () => {
    const from = phone();
    const t = await openTicketIn(w, from, '2');
    const lucas = await w.agent('lucas');
    const r = await lucas.post(`/api/v1/tickets/${t.id}/messages`).send({ clientMessageId: cmid(), body: 'Teste' }).expect(202);
    await w.drain();
    const m = await w.prisma.message.findUniqueOrThrow({ where: { id: r.body[0].id } });
    expect(m.status).toBe('sent');
    const request = (await import('supertest')).default;
    const st = (status: string) => request(w.app.getHttpServer()).post(`/api/v1/webhooks/whatsapp/${w.channelKey}`).send({ statuses: [{ id: m.externalId, status }] });
    await st('read');
    await st('delivered');
    await w.drain();
    expect((await w.prisma.message.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('read');
  });
});

describe('atendimento', () => {
  let ticketId: string;
  let from: string;
  beforeEach(async () => {
    from = phone();
    ticketId = (await openTicketIn(w, from, '2')).id;
    w.sandbox.outbox.length = 0;
  });

  it('identificação do atendente na primeira mensagem', async () => {
    const lucas = await w.agent('lucas');
    await lucas.post(`/api/v1/tickets/${ticketId}/messages`).send({ clientMessageId: cmid(), body: 'Segue a guia.' }).expect(202);
    await lucas.post(`/api/v1/tickets/${ticketId}/messages`).send({ clientMessageId: cmid(), body: 'Algo mais?' }).expect(202);
    await w.drain();
    const out = outboxTexts(from);
    expect(out[0]).toBe('*Lucas Martins | Departamento Fiscal*\n\nSegue a guia.');
    expect(out[1]).toBe('Algo mais?');
  });

  it('clientMessageId repetido não duplica envio', async () => {
    const lucas = await w.agent('lucas');
    const id = cmid();
    const a = await lucas.post(`/api/v1/tickets/${ticketId}/messages`).send({ clientMessageId: id, body: 'Uma vez' });
    const b = await lucas.post(`/api/v1/tickets/${ticketId}/messages`).send({ clientMessageId: id, body: 'Uma vez' });
    expect(a.status).toBe(202);
    expect(a.body[0].id).toBe(b.body[0].id);
    await w.drain();
    expect(outboxTexts(from).filter((x) => x.endsWith('Uma vez'))).toHaveLength(1);
  });

  it('anotação interna nunca é enviada ao cliente', async () => {
    const lucas = await w.agent('lucas');
    await lucas.post(`/api/v1/tickets/${ticketId}/notes`).send({ body: 'NOTA-SECRETA-123 cliente atrasou DAS', mentions: [w.users.renato] }).expect(201);
    await w.drain();
    expect(w.sandbox.outbox.some((o) => JSON.stringify(o.msg).includes('NOTA-SECRETA'))).toBe(false);
    expect(await w.prisma.message.count({ where: { ticketId, body: { contains: 'NOTA-SECRETA' } } })).toBe(0);
    const tl = await lucas.get(`/api/v1/tickets/${ticketId}/timeline`).expect(200);
    expect(tl.body.items.some((i: any) => i.entry === 'note' && i.body.includes('NOTA-SECRETA'))).toBe(true);
    expect(await w.prisma.notification.count({ where: { userId: w.users.renato, type: 'note.mention' } })).toBe(1);
  });

  it('transferência preserva protocolo e histórico; atendente anterior perde acesso', async () => {
    const lucas = await w.agent('lucas');
    const before = await w.prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    await lucas.post(`/api/v1/tickets/${ticketId}/messages`).send({ clientMessageId: cmid(), body: 'Vou transferir' }).expect(202);
    await lucas.post(`/api/v1/tickets/${ticketId}/transfer`).send({ toDepartmentId: w.deps.DP, reason: 'Assunto de folha', note: 'Cliente quer rescisão' }).expect(200);
    await w.drain();
    const after = await w.prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    expect(after.protocol).toBe(before.protocol);
    expect(after.currentDepartmentId).toBe(w.deps.DP);
    expect(after.assigneeId).toBe(w.users.paula);
    expect(await w.prisma.ticketTransfer.count({ where: { ticketId } })).toBe(1);
    await lucas.post(`/api/v1/tickets/${ticketId}/messages`).send({ clientMessageId: cmid(), body: 'x' }).expect(404);
    const paula = await w.agent('paula');
    const tl = await paula.get(`/api/v1/tickets/${ticketId}/timeline`).expect(200);
    expect(tl.body.items.some((i: any) => i.body === 'Vou transferir')).toBe(true);
    // identificação novamente após transferência
    await paula.post(`/api/v1/tickets/${ticketId}/messages`).send({ clientMessageId: cmid(), body: 'Oi' }).expect(202);
    await w.drain();
    expect(outboxTexts(from).at(-1)).toBe('*Paula Ribeiro | Departamento Pessoal*\n\nOi');
  });

  it('encerramento → pesquisa → nota → nova mensagem abre novo protocolo', async () => {
    const lucas = await w.agent('lucas');
    const t0 = await w.prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    await lucas.post(`/api/v1/tickets/${ticketId}/close`).send({ reason: 'Resolvido', sendSurvey: true }).expect(200);
    await w.drain();
    expect((await w.prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).status).toBe('closed');
    expect(outboxTexts(from).some((x) => x.startsWith('Como você avalia'))).toBe(true);
    await w.inbound(from, '5').expect(200);
    await w.drain();
    expect((await w.prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).rating).toBe(5);
    await w.inbound(from, 'Muito bom').expect(200);
    await w.drain();
    await w.inbound(from, 'Preciso de outra coisa').expect(200);
    await w.drain();
    const tickets = await w.prisma.ticket.findMany({ where: { contactId: t0.contactId }, orderBy: { openedAt: 'asc' } });
    expect(tickets).toHaveLength(2);
    expect(tickets[1].protocol).not.toBe(t0.protocol);
  });

  it('corrida no "assumir": um vence, outro recebe 409', async () => {
    const from2 = phone();
    await w.inbound(from2, 'Olá').expect(200);
    await w.drain();
    await w.inbound(from2, '0').expect(200); // falar com atendente → ATD
    await w.drain();
    const phoneRow = await w.prisma.contactPhone.findFirstOrThrow({ where: { e164: '+' + from2 } });
    const t = await w.prisma.ticket.findFirstOrThrow({ where: { contactId: phoneRow.contactId } });
    await w.prisma.ticket.update({ where: { id: t.id }, data: { assigneeId: null, status: 'awaiting_agent', currentDepartmentId: w.deps.FIS } });
    const lucas = await w.agent('lucas');
    const renato = await w.agent('renato');
    const [a, b] = await Promise.all([lucas.post(`/api/v1/tickets/${t.id}/claim`).send({}), renato.post(`/api/v1/tickets/${t.id}/claim`).send({})]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
  });

  it('falha de envio fica registrada e pode ser reenviada', async () => {
    const lucas = await w.agent('lucas');
    const { ProviderError } = await import('../src/modules/channels/provider');
    w.sandbox.failNext = new ProviderError('Número inválido', false, 131026);
    const r = await lucas.post(`/api/v1/tickets/${ticketId}/messages`).send({ clientMessageId: cmid(), body: 'Vai falhar' }).expect(202);
    await w.drain();
    const m = await w.prisma.message.findUniqueOrThrow({ where: { id: r.body[0].id } });
    expect(m.status).toBe('failed');
    expect(m.error).toContain('Número inválido');
    await lucas.post(`/api/v1/messages/${m.id}/retry`).send({}).expect(202);
    await w.drain();
    expect((await w.prisma.message.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('sent');
  });
});

describe('relatórios', () => {
  it('dashboard e exportação CSV', async () => {
    const admin = await w.agent('admin');
    const d = await admin.get('/api/v1/dashboard').expect(200);
    expect(d.body.totals.total).toBeGreaterThan(0);
    const csv = await admin.get('/api/v1/reports/tickets.csv').expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.split('\n')[0]).toContain('Protocolo');
    const v = await admin.get('/api/v1/audit-logs/verify').expect(200);
    expect(v.body.ok).toBe(true);
  });
});
