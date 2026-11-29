import type { DbState, Order } from '../types';
import { addDays, fmtDateShort, isoDate, parseDate, today } from './format';
import { effectiveStatus } from '../store/StoreContext';

/**
 * Cálculos financeiros derivados. Tudo é recalculado a cada alteração do estado.
 * TODO(banco de dados): em produção, agregações pesadas devem ser feitas com SQL/materialized views.
 */

const sameDay = (iso: string, d: Date) => isoDate(new Date(iso)) === isoDate(d);
const inRange = (iso: string, from: Date, to: Date) => {
  const t = new Date(iso).getTime();
  return t >= from.getTime() && t < to.getTime() + 86_400_000;
};

export const isSale = (o: Order) => !['Orçamento', 'Aguardando aprovação', 'Cancelado', 'Reembolsado'].includes(o.commercialStatus);

export function financeSummary(db: DbState, from?: Date, to?: Date) {
  const f = from ?? addDays(today(), -29);
  const t = to ?? today();
  const entradas = db.ledger.filter((l) => l.type === 'entrada');
  const saidas = db.ledger.filter((l) => l.type === 'saida');
  const balance = db.settings.openingBalance + entradas.reduce((a, l) => a + l.amount, 0) - saidas.reduce((a, l) => a + l.amount, 0);
  const receivedPeriod = entradas.filter((l) => inRange(l.date, f, t)).reduce((a, l) => a + l.amount, 0);
  const paidPeriod = saidas.filter((l) => inRange(l.date, f, t)).reduce((a, l) => a + l.amount, 0);
  const pendingRec = db.receivables.filter((r) => ['Pendente', 'Atrasado'].includes(effectiveStatus(r)));
  const pendingPay = db.payables.filter((p) => ['Pendente', 'Atrasado'].includes(effectiveStatus(p)));
  const toReceive = pendingRec.reduce((a, r) => a + r.amount, 0);
  const toPay = pendingPay.reduce((a, p) => a + p.amount, 0);
  const overdueRec = db.receivables.filter((r) => effectiveStatus(r) === 'Atrasado').reduce((a, r) => a + r.amount, 0);
  const overduePay = db.payables.filter((p) => effectiveStatus(p) === 'Atrasado').reduce((a, p) => a + p.amount, 0);
  return {
    balance,
    receivedPeriod,
    paidPeriod,
    result: receivedPeriod - paidPeriod,
    toReceive,
    toPay,
    projected: balance + toReceive - toPay,
    overdueRec,
    overduePay,
    pendingRecCount: pendingRec.length,
    pendingPayCount: pendingPay.length,
  };
}

/** Série diária realizada (últimos N dias) com saldo acumulado. */
export function cashSeries(db: DbState, days = 30) {
  const start = addDays(today(), -(days - 1));
  const before = db.ledger.filter((l) => new Date(l.date) < start);
  let running = db.settings.openingBalance + before.reduce((a, l) => a + (l.type === 'entrada' ? l.amount : -l.amount), 0);
  return Array.from({ length: days }).map((_, i) => {
    const d = addDays(start, i);
    const dayEntries = db.ledger.filter((l) => sameDay(l.date, d));
    const receitas = dayEntries.filter((l) => l.type === 'entrada').reduce((a, l) => a + l.amount, 0);
    const despesas = dayEntries.filter((l) => l.type === 'saida').reduce((a, l) => a + l.amount, 0);
    running += receitas - despesas;
    return { date: isoDate(d), label: fmtDateShort(isoDate(d)), receitas: round(receitas), despesas: round(despesas), saldo: round(running) };
  });
}

/** Projeção dos próximos N dias com base em contas a receber/pagar pendentes. */
export function projectionSeries(db: DbState, days = 30) {
  const s = financeSummary(db);
  let running = s.balance;
  const t0 = today();
  // Atrasados entram no primeiro dia da projeção
  return Array.from({ length: days }).map((_, i) => {
    const d = addDays(t0, i);
    const match = (due: string) => (i === 0 ? parseDate(due) <= d : isoDate(parseDate(due)) === isoDate(d));
    const entra = db.receivables.filter((r) => ['Pendente', 'Atrasado'].includes(effectiveStatus(r)) && match(r.dueDate)).reduce((a, r) => a + r.amount, 0);
    const sai = db.payables.filter((p) => ['Pendente', 'Atrasado'].includes(effectiveStatus(p)) && match(p.dueDate)).reduce((a, p) => a + p.amount, 0);
    running += entra - sai;
    return { date: isoDate(d), label: fmtDateShort(isoDate(d)), entradas: round(entra), saidas: round(sai), saldo: round(running) };
  });
}

export function salesSeries(db: DbState, days = 14) {
  const start = addDays(today(), -(days - 1));
  return Array.from({ length: days }).map((_, i) => {
    const d = addDays(start, i);
    const orders = db.orders.filter((o) => isSale(o) && sameDay(o.createdAt, d));
    return {
      label: d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit' }).replace('.', ''),
      vendas: round(orders.reduce((a, o) => a + o.total, 0)),
      pedidos: orders.length,
    };
  });
}

export function expensesByCategory(db: DbState) {
  const m = new Map<string, number>();
  db.ledger.filter((l) => l.type === 'saida').forEach((l) => m.set(l.category, (m.get(l.category) ?? 0) + l.amount));
  return [...m.entries()].map(([name, value]) => ({ name, value: round(value) })).sort((a, b) => b.value - a.value);
}

export function salesByProduct(db: DbState) {
  const m = new Map<string, { name: string; value: number; qty: number }>();
  db.orders.filter(isSale).forEach((o) =>
    o.items.forEach((it) => {
      const cur = m.get(it.productId) ?? { name: it.productName, value: 0, qty: 0 };
      cur.value += it.price;
      cur.qty += 1;
      m.set(it.productId, cur);
    }),
  );
  return [...m.values()].map((x) => ({ ...x, value: round(x.value) })).sort((a, b) => b.value - a.value);
}

const round = (v: number) => Math.round(v * 100) / 100;

export const CHART_COLORS = ['#2563EB', '#D946EF', '#FACC15', '#F97316', '#7C3AED', '#10B981', '#0EA5E9', '#F43F5E', '#64748B'];
