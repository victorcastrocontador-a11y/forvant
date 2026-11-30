import type { DbState, LedgerEntry, Order, Payable, PayrollImport, Receivable } from '../types';
import { payrollLines } from './payroll';
import { isoDate as _iso } from './format';
import { findEntry, monthEnd, post, reverse, round2, competenceOf } from './accounting';

/**
 * Lançamentos automáticos (integração financeiro → contabilidade).
 * As contas vêm da parametrização (`accountingMap`), editável em Contabilidade › Plano de contas.
 *
 * Venda a prazo ........ D Clientes            C Receita de vendas / fretes   (D Descontos concedidos)
 * Recebimento .......... D Caixa ou Banco      C Clientes                     (D Taxas de pagamento)
 * Despesa / compra ..... D Despesa ou Custo    C Fornecedores
 * Pagamento ............ D Fornecedores        C Caixa ou Banco
 * Reembolso ............ D Devoluções          C Banco
 */

type Mode = 'auto' | 'force';

export function postSale(d: DbState, o: Order, user: string, mode: Mode = 'auto') {
  if (findEntry(d, 'order', o.id, 'sale')) return;
  const m = d.accountingMap;
  return post(
    d,
    {
      competence: competenceOf(o.createdAt),
      history: `Venda — pedido #${o.number} — ${o.customerName}`,
      lines: [
        { account: m.customers, debit: o.total, credit: 0 },
        { account: m.discounts, debit: o.discount, credit: 0 },
        { account: m.sales, debit: 0, credit: o.subtotal },
        { account: m.freightRevenue, debit: 0, credit: o.shipping },
      ],
      origin: { type: 'order', id: o.id, label: `Pedido #${o.number}`, kind: 'sale' },
      document: `Pedido #${o.number}`,
      user,
      createdAt: o.createdAt,
    },
    mode,
  );
}

/** Estorna a venda (pedido cancelado antes do recebimento). */
export function reverseSale(d: DbState, o: Order, reason: string, user: string, competence?: string) {
  const e = findEntry(d, 'order', o.id, 'sale');
  if (e) reverse(d, e.id, reason, user, competence);
}

/** Desconto concedido depois da criação do pedido. */
export function postDiscount(d: DbState, o: Order, amount: number, user: string) {
  const m = d.accountingMap;
  return post(d, {
    competence: competenceOf(new Date().toISOString()),
    history: `Desconto concedido após a venda — pedido #${o.number}`,
    lines: [
      { account: m.discounts, debit: amount, credit: 0 },
      { account: m.customers, debit: 0, credit: amount },
    ],
    origin: { type: 'discount', id: o.id, label: `Pedido #${o.number}` },
    user,
  });
}

/** Conta a receber avulsa (sem pedido): reconhece a receita. */
export function postReceivableAccrual(d: DbState, r: Receivable, user: string, mode: Mode = 'auto') {
  if (r.orderId || findEntry(d, 'receivable', r.id, 'accrual')) return;
  const m = d.accountingMap;
  return post(
    d,
    {
      competence: competenceOf(r.createdAt),
      history: `Receita avulsa — ${r.description} — ${r.customerName}`,
      lines: [
        { account: m.customers, debit: r.amount, credit: 0 },
        { account: m.sales, debit: 0, credit: r.amount },
      ],
      origin: { type: 'receivable', id: r.id, label: r.code, kind: 'accrual' },
      document: r.code,
      user,
    },
    mode,
  );
}

export function postReceipt(d: DbState, r: Receivable, user: string, mode: Mode = 'auto') {
  const m = d.accountingMap;
  const fee = round2(r.fee ?? 0);
  return post(
    d,
    {
      competence: competenceOf(r.paidAt ?? new Date().toISOString()),
      history: `Recebimento ${r.code} — ${r.description} — ${r.customerName}${r.transactionId ? ` (transação ${r.transactionId})` : ''}`,
      lines: [
        { account: m.cash[r.paymentMethod], debit: round2(r.amount - fee), credit: 0 },
        { account: m.fees, debit: fee, credit: 0 },
        { account: m.customers, debit: 0, credit: r.amount },
      ],
      origin: { type: 'receivable', id: r.id, label: r.code, kind: 'receipt' },
      document: r.code,
      user,
      createdAt: r.paidAt,
    },
    mode,
  );
}

export function postPayableAccrual(d: DbState, p: Payable, user: string, mode: Mode = 'auto') {
  if (p.accounting || findEntry(d, 'payable', p.id, 'accrual')) return;
  const m = d.accountingMap;
  return post(
    d,
    {
      competence: competenceOf(p.createdAt),
      history: `${p.category} — ${p.supplier} — ${p.description}`,
      lines: [
        { account: m.expense[p.category] ?? m.expense.Outros, debit: p.amount, credit: 0, costCenter: p.costCenter },
        { account: m.suppliers, debit: 0, credit: p.amount, costCenter: p.costCenter },
      ],
      origin: { type: 'payable', id: p.id, label: p.code, kind: 'accrual' },
      document: p.receipt ?? p.code,
      user,
      createdAt: p.createdAt,
    },
    mode,
  );
}

export function reversePayableAccrual(d: DbState, p: Payable, reason: string, user: string) {
  const e = findEntry(d, 'payable', p.id, 'accrual');
  if (e) reverse(d, e.id, reason, user);
}

export function postPayablePayment(d: DbState, p: Payable, user: string, mode: Mode = 'auto') {
  if (p.accounting === 'none') return;
  const m = d.accountingMap;
  return post(
    d,
    {
      competence: competenceOf(p.paidAt ?? new Date().toISOString()),
      history: `Pagamento ${p.code} — ${p.supplier}`,
      lines: [
        { account: p.liabilityAccount ?? m.suppliers, debit: p.amount, credit: 0, costCenter: p.costCenter },
        { account: p.paymentAccount ?? m.cash.pix, debit: 0, credit: p.amount, costCenter: p.costCenter },
      ],
      origin: { type: 'payable', id: p.id, label: p.code, kind: 'payment' },
      document: p.receipt ?? p.code,
      attachment: p.receipt,
      user,
      createdAt: p.paidAt,
    },
    mode,
  );
}

export function postRefund(d: DbState, o: Order, amount: number, user: string) {
  const m = d.accountingMap;
  return post(d, {
    competence: competenceOf(new Date().toISOString()),
    history: `Reembolso ao cliente — pedido #${o.number} — ${o.customerName}`,
    lines: [
      { account: m.refunds, debit: amount, credit: 0 },
      { account: m.cash.pix, debit: 0, credit: amount },
    ],
    origin: { type: 'refund', id: o.id, label: `Pedido #${o.number}` },
    user,
  });
}

/** Movimentos de caixa avulsos (vendas de balcão, pequenas despesas). */
export function postCashMovement(d: DbState, l: LedgerEntry, user: string, mode: Mode = 'auto') {
  const m = d.accountingMap;
  const cash = m.cash.dinheiro;
  const other = l.type === 'entrada' ? m.sales : (m.expense as Record<string, string>)[l.category] ?? m.expense.Outros;
  return post(
    d,
    {
      competence: competenceOf(l.date),
      history: l.description,
      lines:
        l.type === 'entrada'
          ? [
              { account: cash, debit: l.amount, credit: 0 },
              { account: other, debit: 0, credit: l.amount },
            ]
          : [
              { account: other, debit: l.amount, credit: 0 },
              { account: cash, debit: 0, credit: l.amount },
            ],
      origin: { type: 'cash', id: l.id, label: 'Movimento de caixa' },
      user,
      createdAt: l.date,
    },
    mode,
  );
}

/* ---------------- Folha importada ---------------- */


/** Lote contábil da folha aprovada (competência = último dia do mês). */
export function postPayroll(d: DbState, imp: PayrollImport, user: string, mode: Mode = 'auto') {
  const [y, m] = imp.competence.split('-');
  return post(
    d,
    {
      competence: monthEnd(imp.competence),
      history: `Folha de pagamento ${m}/${y} — ${imp.totals.employees} colaborador(es) — ${imp.office} — lote ${imp.batchId}`,
      lines: payrollLines(imp, d.payrollConfig, d.settings.departments),
      origin: { type: 'payroll', id: imp.id, label: `Folha ${m}/${y}`, kind: 'payroll' },
      document: imp.fileName,
      attachment: imp.fileName,
      user,
      createdAt: imp.postedAt,
    },
    mode,
  );
}

/** Compromissos financeiros gerados pela folha (a provisão já está no lote; o pagamento baixa o passivo). */
export function payrollPayables(d: DbState, imp: PayrollImport, nextCode: () => string): Payable[] {
  const c = d.payrollConfig.credit;
  const [y, m] = imp.competence.split('-').map(Number);
  const due = (day: number) => {
    return _iso(new Date(y, m, day)); // dia do mês seguinte à competência
  };
  const label = `${String(m).padStart(2, '0')}/${y}`;
  const items: [string, string, number, string, string][] = [
    ['Folha — salários líquidos', `Salários líquidos ${label}`, imp.totals.net, c.net, due(5)],
    ['Operadora de benefícios (VR/VT)', `Benefícios ${label}`, imp.totals.benefits, c.benefits, due(1)],
    ['FGTS Digital', `FGTS ${label}`, imp.totals.charges, c.charges, due(20)],
    ['Receita Federal (DCTFWeb/DAS)', `INSS e IRRF retidos ${label}`, imp.totals.deductions, c.withholdings, due(20)],
  ];
  return items
    .filter(([, , v]) => v > 0)
    .map(([supplier, description, amount, liabilityAccount, dueDate]) => ({
      id: `p-${imp.id}-${liabilityAccount}`,
      code: nextCode(),
      supplier,
      category: 'Salários e pró-labore' as const,
      description,
      amount,
      dueDate,
      recurrence: 'Única' as const,
      status: 'Pendente' as const,
      createdAt: imp.postedAt ?? new Date().toISOString(),
      accounting: 'paymentOnly' as const,
      liabilityAccount,
      payrollImportId: imp.id,
      notes: `Gerado pela folha ${label} (lote ${imp.batchId})`,
    }));
}
