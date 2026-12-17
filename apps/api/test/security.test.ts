import { authenticator } from 'otplib';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomToken } from '../src/common/crypto';
import { closeWorld, createWorld, openTicketIn, PASSWORD, World } from './helpers';

let w: World;
let fiscalTicket: string;
beforeAll(async () => {
  w = await createWorld();
  fiscalTicket = (await openTicketIn(w, '5511977770001', '2')).id; // atribuído ao Lucas (Fiscal)
});
afterAll(async () => { await closeWorld(w); });

const http = () => request(w.app.getHttpServer());
const msg = () => ({ clientMessageId: `cm-${randomToken(6)}`, body: 'oi' });

describe('autenticação e sessão', () => {
  it('rotas exigem sessão', async () => {
    await http().get('/api/v1/tickets').expect(401);
  });
  it('senha errada retorna 401 genérico', async () => {
    const r = await http().post('/api/v1/auth/login').set('X-Requested-With', 'fvt').send({ email: 'lucas@teste.dev', password: 'errada-123456' });
    expect(r.status).toBe(401);
    expect(JSON.stringify(r.body)).not.toMatch(/lucas/i);
  });
  it('escrita sem cabeçalho anti-CSRF é bloqueada', async () => {
    const a = request.agent(w.app.getHttpServer());
    await a.post('/api/v1/auth/login').set('X-Requested-With', 'fvt').send({ email: 'mariana@teste.dev', password: PASSWORD }).expect(200);
    await a.post(`/api/v1/tickets/${fiscalTicket}/notes`).send({ body: 'x' }).expect(403);
  });
  it('cookie de sessão é httpOnly', async () => {
    const r = await http().post('/api/v1/auth/login').set('X-Requested-With', 'fvt').send({ email: 'paula@teste.dev', password: PASSWORD }).expect(200);
    expect(String(r.headers['set-cookie'])).toMatch(/HttpOnly/i);
  });
  it('2FA: ativação, login exige código, código válido libera acesso', async () => {
    const a = request.agent(w.app.getHttpServer()).set('X-Requested-With', 'fvt');
    await a.post('/api/v1/auth/login').send({ email: 'helena@teste.dev', password: PASSWORD }).expect(200);
    const setup = await a.post('/api/v1/auth/2fa/setup').send({}).expect(201);
    const en = await a.post('/api/v1/auth/2fa/enable').send({ code: authenticator.generate(setup.body.secret) }).expect(200);
    expect(en.body.recoveryCodes.length).toBeGreaterThanOrEqual(8);

    const b = request.agent(w.app.getHttpServer()).set('X-Requested-With', 'fvt');
    const l = await b.post('/api/v1/auth/login').send({ email: 'helena@teste.dev', password: PASSWORD }).expect(200);
    expect(l.body.mfaRequired).toBe(true);
    await b.get('/api/v1/tickets').expect(401);
    await b.post('/api/v1/auth/2fa/verify').send({ code: '000000' }).expect(401);
    await b.post('/api/v1/auth/2fa/verify').send({ code: en.body.recoveryCodes[0] }).expect(200);
    await b.get('/api/v1/tickets').expect(200);

    // Desativar 2FA respeita os perfis exigidos pela organização
    await w.prisma.organization.update({ where: { id: w.orgId }, data: { settings: { mfaRequiredRoles: ['auditor'] } } });
    await b.post('/api/v1/auth/2fa/disable').send({ password: PASSWORD }).expect(400);
    await w.prisma.organization.update({ where: { id: w.orgId }, data: { settings: { mfaRequiredRoles: [] } } });
    await b.post('/api/v1/auth/2fa/disable').send({ password: 'errada-123456' }).expect(401);
    await b.post('/api/v1/auth/2fa/disable').send({ password: PASSWORD }).expect(200);
    expect((await w.prisma.user.findUniqueOrThrow({ where: { email: 'helena@teste.dev' } })).totpEnabled).toBe(false);
  });
});

describe('LGPD', () => {
  it('excluir cliente anonimiza o cadastro e libera o telefone', async () => {
    const admin = await w.agent('admin');
    const c = await admin.post('/api/v1/contacts').send({ name: 'Titular Dados', email: 'titular@exemplo.com', notes: 'obs', phones: ['+55 11 96666-0001'], marketingOptIn: true });
    expect(c.status).toBe(201);
    expect(await w.prisma.contactPhone.count({ where: { e164: '+5511966660001' } })).toBe(1);
    await (await w.agent('lucas')).delete(`/api/v1/contacts/${c.body.id}`).expect(403);
    await admin.delete(`/api/v1/contacts/${c.body.id}`).expect(200);
    const row = await w.prisma.contact.findUniqueOrThrow({ where: { id: c.body.id }, include: { phones: true } });
    expect(row).toMatchObject({ name: 'Contato excluído', email: null, notes: null, cpf: null, marketingOptIn: false });
    expect(row.deletedAt).not.toBeNull();
    expect(row.phones).toHaveLength(0);
    expect(await w.prisma.contactPhone.count({ where: { e164: '+5511966660001' } })).toBe(0);
    expect(await w.prisma.auditLog.count({ where: { action: 'contact.delete', entityId: c.body.id } })).toBe(1);
    await admin.delete(`/api/v1/contacts/${c.body.id}`).expect(404);
  });
});

describe('permissões', () => {
  it('atendente de outro departamento não vê o atendimento (404)', async () => {
    const paula = await w.agent('paula');
    await paula.get(`/api/v1/tickets/${fiscalTicket}`).expect(404);
    await paula.get(`/api/v1/tickets/${fiscalTicket}/timeline`).expect(404);
    const list = await paula.get('/api/v1/tickets?view=all').expect(200);
    expect(list.body.data.some((t: any) => t.id === fiscalTicket)).toBe(false);
  });
  it('colega do mesmo departamento vê, mas não responde atendimento alheio (403)', async () => {
    await w.prisma.user.update({ where: { id: w.users.bruno }, data: { status: 'online' } });
    const bruno = await w.agent('bruno');
    await bruno.get(`/api/v1/tickets/${fiscalTicket}`).expect(200);
    await bruno.post(`/api/v1/tickets/${fiscalTicket}/messages`).send(msg()).expect(403);
  });
  it('supervisor do departamento pode reatribuir', async () => {
    const renato = await w.agent('renato');
    await renato.post(`/api/v1/tickets/${fiscalTicket}/assign`).send({ userId: w.users.bruno }).expect(200);
    await renato.post(`/api/v1/tickets/${fiscalTicket}/assign`).send({ userId: w.users.lucas }).expect(200);
  });
  it('auditor lê tudo, mas não envia mensagens', async () => {
    const helena = request.agent(w.app.getHttpServer()).set('X-Requested-With', 'fvt');
    await w.prisma.user.update({ where: { id: w.users.helena }, data: { totpEnabled: false, totpSecretEnc: null } });
    await helena.post('/api/v1/auth/login').send({ email: 'helena@teste.dev', password: PASSWORD }).expect(200);
    await helena.get(`/api/v1/tickets/${fiscalTicket}`).expect(200);
    await helena.post(`/api/v1/tickets/${fiscalTicket}/messages`).send(msg()).expect(403);
    await helena.get('/api/v1/audit-logs').expect(200);
  });
  it('atendente não acessa administração nem auditoria', async () => {
    const lucas = await w.agent('lucas');
    await lucas.get('/api/v1/audit-logs').expect(403);
    await lucas.post('/api/v1/users').send({ email: 'x@teste.dev', fullName: 'X', roleKey: 'admin' }).expect(403);
  });
});

describe('webhook da WhatsApp Cloud API', () => {
  it('verificação hub.challenge e assinatura HMAC', async () => {
    const ch = await w.prisma.channel.create({
      data: { organizationId: w.orgId, kind: 'whatsapp_cloud', name: 'Cloud', webhookKey: randomToken(12), verifyToken: 'vt-123', externalPhoneId: '999' },
    });
    await http().get(`/api/v1/webhooks/whatsapp/${ch.webhookKey}`).query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'errado', 'hub.challenge': 'abc' }).expect(403);
    const ok = await http().get(`/api/v1/webhooks/whatsapp/${ch.webhookKey}`).query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'vt-123', 'hub.challenge': 'abc' }).expect(200);
    expect(ok.text).toBe('abc');

    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { metadata: { phone_number_id: '999' }, messages: [{ from: '5511966660000', id: 'wamid.sig', timestamp: '1766000000', type: 'text', text: { body: 'oi' } }] } }] }] });
    const sign = (s: string) => 'sha256=' + createHmac('sha256', s).update(body).digest('hex');
    await http().post(`/api/v1/webhooks/whatsapp/${ch.webhookKey}`).set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign('outro-segredo')).send(body).expect(401);
    await http().post(`/api/v1/webhooks/whatsapp/${ch.webhookKey}`).set('Content-Type', 'application/json').send(body).expect(401);
    await http().post(`/api/v1/webhooks/whatsapp/${ch.webhookKey}`).set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign('test-app-secret')).send(body).expect(200);
    expect(await w.prisma.webhookEvent.count({ where: { channelId: ch.id } })).toBe(1);
    expect(await w.prisma.auditLog.count({ where: { action: 'security.webhook_signature_invalid' } })).toBe(2);
  });
  it('canal desconhecido retorna 404', async () => {
    await http().post('/api/v1/webhooks/whatsapp/nao-existe').send({}).expect(404);
  });
});
