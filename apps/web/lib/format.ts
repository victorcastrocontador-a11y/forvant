export const STATUS_LABELS: Record<string, string> = {
  new: 'Novo', bot_triage: 'Em triagem', awaiting_distribution: 'Aguardando distribuição', awaiting_agent: 'Aguardando atendente',
  in_progress: 'Em atendimento', awaiting_customer: 'Aguardando cliente', awaiting_internal: 'Aguardando equipe interna',
  scheduled: 'Agendado', transfer_pending: 'Em transferência', reopened: 'Reaberto', resolved: 'Resolvido', closed: 'Encerrado', cancelled: 'Cancelado',
};
export const PRIORITY_LABELS: Record<string, string> = { low: 'Baixa', normal: 'Normal', high: 'Alta', urgent: 'Urgente' };
export const STATUS_TONE: Record<string, '' | 'fv-ok' | 'fv-alerta' | 'fv-erro' | 'fv-info'> = {
  new: 'fv-info', bot_triage: 'fv-info', awaiting_distribution: 'fv-alerta', awaiting_agent: 'fv-alerta', in_progress: 'fv-ok',
  awaiting_customer: '', awaiting_internal: 'fv-info', scheduled: 'fv-info', transfer_pending: 'fv-alerta', reopened: 'fv-alerta',
  resolved: 'fv-ok', closed: '', cancelled: '',
};
/** Status que o atendente pode escolher manualmente. */
export const MANUAL_STATUSES = ['in_progress', 'awaiting_customer', 'awaiting_internal', 'scheduled', 'resolved'] as const;
export const DISTRIBUTION_LABELS: Record<string, string> = {
  manual: 'Manual (atendente assume)', auto_department: 'Fila do departamento', round_robin: 'Rodízio', least_active: 'Menor número de atendimentos',
  availability: 'Disponibilidade (ocioso há mais tempo)', portfolio: 'Carteira do cliente', specialty: 'Especialidade',
};
export const USER_STATUS_LABELS: Record<string, string> = { online: 'Disponível', away: 'Ausente', busy: 'Ocupado', offline: 'Offline' };
export const TAX_REGIMES: Record<string, string> = {
  mei: 'MEI', simples_nacional: 'Simples Nacional', lucro_presumido: 'Lucro Presumido', lucro_real: 'Lucro Real', imune_isenta: 'Imune/Isenta', outro: 'Outro',
};
export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

const TZ = 'America/Sao_Paulo';
const dtf = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const df = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' });
const tf = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

export const fmtDateTime = (d?: string | Date | null) => (d ? dtf.format(new Date(d)) : '—');
export const fmtDate = (d?: string | Date | null) => (d ? df.format(new Date(d)) : '—');
export const fmtTime = (d?: string | Date | null) => (d ? tf.format(new Date(d)) : '');
export const localDay = (d: string | Date) => dayKey.format(new Date(d));

/** "14:32" hoje, "ontem", "12/12" no ano, data completa antes. */
export function fmtRelative(d?: string | Date | null) {
  if (!d) return '';
  const date = new Date(d);
  const today = localDay(new Date());
  const k = localDay(date);
  if (k === today) return fmtTime(date);
  const y = new Date(Date.now() - 86400000);
  if (k === localDay(y)) return 'ontem';
  return k.slice(0, 4) === today.slice(0, 4) ? `${k.slice(8, 10)}/${k.slice(5, 7)}` : fmtDate(date);
}

export function fmtDayHeader(d: string | Date) {
  const k = localDay(d);
  if (k === localDay(new Date())) return 'Hoje';
  if (k === localDay(new Date(Date.now() - 86400000))) return 'Ontem';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(new Date(d));
}

export function fmtMinutes(m?: number | null) {
  if (m === null || m === undefined || Number.isNaN(m)) return '—';
  if (m < 1) return '< 1 min';
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  if (h < 24) return r ? `${h} h ${r} min` : `${h} h`;
  const days = Math.floor(h / 24);
  return `${days} d ${h % 24} h`;
}

/** Tempo restante até o prazo (negativo = atrasado). */
export function fmtDue(due?: string | null) {
  if (!due) return null;
  const diff = (new Date(due).getTime() - Date.now()) / 60000;
  return { overdue: diff < 0, text: diff < 0 ? `atrasado ${fmtMinutes(-diff)}` : `em ${fmtMinutes(diff)}` };
}

export function fmtPhone(e164?: string | null) {
  if (!e164) return '';
  const d = e164.replace(/\D/g, '');
  if (d.startsWith('55') && (d.length === 13 || d.length === 12)) {
    const ddd = d.slice(2, 4);
    const n = d.slice(4);
    return `+55 (${ddd}) ${n.length === 9 ? `${n.slice(0, 5)}-${n.slice(5)}` : `${n.slice(0, 4)}-${n.slice(4)}`}`;
  }
  return `+${d}`;
}

export function fmtCnpj(v?: string | null) {
  const d = (v ?? '').replace(/\D/g, '');
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : v ?? '';
}
export function fmtCpf(v?: string | null) {
  const d = (v ?? '').replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : v ?? '';
}

export function initials(name?: string | null) {
  const p = (name ?? '?').trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? '?') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}

export function fmtBytes(n?: number | null) {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Formatação do WhatsApp (*negrito*, _itálico_, ~riscado~) convertida em segmentos seguros (sem HTML). */
export type Seg = { t: string; b?: boolean; i?: boolean; s?: boolean; url?: string };
export function waSegments(text: string): Seg[] {
  const out: Seg[] = [];
  const re = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|https?:\/\/[^\s]+)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ t: text.slice(last, m.index) });
    const v = m[0];
    if (v.startsWith('http')) out.push({ t: v, url: v });
    else if (v[0] === '*') out.push({ t: v.slice(1, -1), b: true });
    else if (v[0] === '_') out.push({ t: v.slice(1, -1), i: true });
    else out.push({ t: v.slice(1, -1), s: true });
    last = m.index! + v.length;
  }
  if (last < text.length) out.push({ t: text.slice(last) });
  return out;
}
