const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const num = new Intl.NumberFormat('pt-BR');

export const money = (v: number) => brl.format(Number.isFinite(v) ? v : 0);
export const number = (v: number) => num.format(v);

export const DAY = 86_400_000;

export function today(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export const isoDate = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const addDays = (d: Date | string, n: number) => {
  const base = typeof d === 'string' ? parseDate(d) : new Date(d);
  base.setDate(base.getDate() + n);
  return base;
};

/** Soma dias úteis, pulando sábado, domingo e datas bloqueadas (AAAA-MM-DD). */
export const addBusinessDays = (d: Date, n: number, blocked: string[] = []) => {
  const r = new Date(d);
  let left = n;
  while (left > 0) {
    r.setDate(r.getDate() + 1);
    const wd = r.getDay();
    if (wd !== 0 && wd !== 6 && !blocked.includes(isoDate(r))) left--;
  }
  return r;
};

export function parseDate(s: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(s);
}

export const fmtDate = (s?: string) => (s ? parseDate(s).toLocaleDateString('pt-BR') : '—');
export const fmtDateShort = (s: string) =>
  parseDate(s).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
export const fmtDateTime = (s?: string) =>
  s
    ? new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';
export const fmtTime = (s: string) => new Date(s).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function relativeTime(s: string) {
  const diff = Date.now() - new Date(s).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return 'ontem';
  return `há ${d} dias`;
}

export const initials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

export const uid = (prefix = '') => `${prefix}${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;

export const onlyDigits = (s: string) => s.replace(/\D/g, '');

export const maskPhone = (s: string) => {
  const d = onlyDigits(s).slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

export const maskCep = (s: string) => {
  const d = onlyDigits(s).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

export const paymentLabel: Record<string, string> = {
  pix: 'Pix',
  cartao: 'Cartão',
  dinheiro: 'Dinheiro na retirada',
  boleto: 'Boleto',
};

export const cls = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
