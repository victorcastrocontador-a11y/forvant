import { describe, expect, it } from 'vitest';
import { addBusinessMinutes, businessMinutesBetween, Calendar, DEFAULT_INTERVALS, isWithinBusinessHours, localToUtc } from '../src/common/calendar';
import { decrypt, encrypt, signExpiring, verifyExpiring } from '../src/common/crypto';
import { render } from '../src/common/template';
import { isValidCnpj, isValidCpf, normalizePhone } from '../src/modules/contacts/validators';
import { pickCandidate, Candidate } from '../src/modules/tickets/routing.service';
import { canTransition } from '../src/modules/tickets/ticket-state.service';
import { WhatsAppCloudProvider } from '../src/modules/channels/whatsapp-cloud.provider';

const tz = 'America/Sao_Paulo';
const cal: Calendar = { tz, intervals: DEFAULT_INTERVALS, holidays: [{ dateStart: '2026-12-25', dateEnd: '2026-12-25' }] };
const at = (y: number, m: number, d: number, hh: number, mm = 0) => localToUtc(y, m, d, hh * 60 + mm, tz);

describe('calendário de expediente', () => {
  it('converte horário local para UTC (São Paulo = UTC-3)', () => {
    expect(at(2026, 12, 17, 9).toISOString()).toBe('2026-12-17T12:00:00.000Z');
  });
  it('respeita expediente, intervalo de almoço, fim de semana e feriado', () => {
    expect(isWithinBusinessHours(at(2026, 12, 17, 9), cal)).toBe(true); // quinta 09:00
    expect(isWithinBusinessHours(at(2026, 12, 17, 12, 30), cal)).toBe(false); // almoço
    expect(isWithinBusinessHours(at(2026, 12, 19, 10), cal)).toBe(false); // sábado
    expect(isWithinBusinessHours(at(2026, 12, 25, 10), cal)).toBe(false); // Natal
  });
  it('soma minutos úteis atravessando almoço e noite', () => {
    expect(addBusinessMinutes(at(2026, 12, 17, 11, 30), 60, cal).getTime()).toBe(at(2026, 12, 17, 13, 30).getTime());
    expect(addBusinessMinutes(at(2026, 12, 17, 17), 120, cal).getTime()).toBe(at(2026, 12, 18, 9).getTime());
  });
  it('pula fim de semana e feriado', () => {
    // sexta 24/12 17:00 + 2h úteis → 25 é feriado, 26-27 fim de semana → segunda 28 às 09:00
    expect(addBusinessMinutes(at(2026, 12, 24, 17), 120, cal).getTime()).toBe(at(2026, 12, 28, 9).getTime());
  });
  it('mede minutos úteis entre dois instantes', () => {
    expect(businessMinutesBetween(at(2026, 12, 17, 11), at(2026, 12, 17, 14), cal)).toBe(120);
    expect(businessMinutesBetween(at(2026, 12, 18, 17), at(2026, 12, 21, 9), cal)).toBe(120);
  });
  it('sem expediente configurado usa tempo corrido', () => {
    const c = { ...cal, intervals: [] };
    expect(addBusinessMinutes(at(2026, 12, 19, 10), 60, c).getTime()).toBe(at(2026, 12, 19, 11).getTime());
  });
});

describe('distribuição (escolha do atendente)', () => {
  const c = (userId: string, active: number, status = 'online', last?: number, specialties: string[] = []): Candidate => ({
    userId, active, max: 3, status, statusChangedAt: new Date(), lastAssignedAt: last ? new Date(last) : null, specialties,
  });
  const pool = [c('a', 2, 'online', 300), c('b', 0, 'online', 200), c('c', 1, 'online', 100), c('d', 0, 'away')];
  it('menor quantidade de atendimentos ativos', () => expect(pickCandidate('least_active', pool)).toBe('b'));
  it('round robin segue a ordem após o último', () => {
    expect(pickCandidate('round_robin', pool, { lastUserId: 'a' })).toBe('b');
    expect(pickCandidate('round_robin', pool, { lastUserId: 'c' })).toBe('a');
  });
  it('disponibilidade: ocioso há mais tempo', () => expect(pickCandidate('availability', pool)).toBe('c'));
  it('ignora ausentes e quem atingiu o limite', () => {
    expect(pickCandidate('least_active', [c('x', 3), c('y', 0, 'away')])).toBeNull();
  });
  it('especialidade', () => {
    expect(pickCandidate('specialty', [c('a', 0), c('b', 2, 'online', 0, ['folha'])], { requestType: 'folha' })).toBe('b');
  });
});

describe('máquina de estados', () => {
  it('bloqueia saída de status final', () => {
    expect(canTransition('closed', 'in_progress')).toBe(false);
    expect(canTransition('resolved', 'reopened')).toBe(true);
    expect(canTransition('in_progress', 'awaiting_customer')).toBe(true);
  });
});

describe('utilitários', () => {
  it('renderiza variáveis e aponta ausentes', () => {
    const r = render('Olá {{cliente.primeiro_nome}}! Protocolo {{protocolo}} {{empresa.nome}}', { cliente: { primeiro_nome: 'Ana' }, protocolo: 'FVT-1' });
    expect(r.text).toBe('Olá Ana! Protocolo FVT-1');
    expect(r.missing).toEqual(['empresa.nome']);
  });
  it('valida CPF, CNPJ e telefone', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(isValidCnpj('11.222.333/0001-82')).toBe(false);
    expect(normalizePhone('(11) 98888-7777')).toBe('+5511988887777');
    expect(normalizePhone('+1 415 555 0100')).toBe('+14155550100');
  });
  it('cifra e assina', () => {
    expect(decrypt(encrypt('segredo'))).toBe('segredo');
    const t = signExpiring('file:1', 60);
    expect(verifyExpiring('file:1', t)).toBe(true);
    expect(verifyExpiring('file:2', t)).toBe(false);
  });
  it('interpreta o webhook da Cloud API', () => {
    const p = new WhatsAppCloudProvider();
    const { events, phoneNumberId } = p.parseWebhook({
      entry: [{ changes: [{ value: {
        metadata: { phone_number_id: '123' },
        contacts: [{ wa_id: '5511999990000', profile: { name: 'Ana' } }],
        messages: [
          { from: '5511999990000', id: 'wamid.1', timestamp: '1766000000', type: 'text', text: { body: 'oi' } },
          { from: '5511999990000', id: 'wamid.2', timestamp: '1766000001', type: 'document', document: { id: 'm1', filename: 'guia.pdf', mime_type: 'application/pdf', caption: 'segue' }, context: { id: 'wamid.0' } },
        ],
        statuses: [{ id: 'wamid.9', status: 'read', timestamp: '1766000002' }],
      } }] }],
    });
    expect(phoneNumberId).toBe('123');
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({ kind: 'message', from: '5511999990000', profileName: 'Ana', text: 'oi', type: 'text' });
    expect(events[1]).toMatchObject({ type: 'document', media: { id: 'm1', fileName: 'guia.pdf' }, replyToExternalId: 'wamid.0', text: 'segue' });
    expect(events[2]).toMatchObject({ kind: 'status', status: 'read', externalId: 'wamid.9' });
  });
});
