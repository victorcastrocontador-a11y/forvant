import type { Account, AccountingMap, Asset, DbState, JournalEntry, JournalLine, EntryOriginType } from '../types';
import { isoDate, parseDate, uid } from './format';

/**
 * Motor contábil da demo (partidas dobradas).
 *
 * TODO(banco de dados): em produção, `journal_entries` e `journal_lines` ficam em tabelas próprias,
 * gravadas em transação junto com o evento de origem (pedido, recebimento, pagamento), com
 * constraint de soma(débito) = soma(crédito) no banco e sem DELETE físico (somente estorno).
 *
 * O plano de contas, os critérios de reconhecimento, a depreciação e os encerramentos devem ser
 * validados pelo contador responsável antes de qualquer uso oficial.
 */

export const round2 = (v: number) => Math.round(v * 100) / 100;

/* ---------------- Plano de contas inicial ---------------- */

type A = [code: string, name: string, synthetic?: boolean, extra?: Partial<Account>];

const tree: { group: Account['group']; nature: 'D' | 'C'; rows: A[] }[] = [
  {
    group: 'ativo',
    nature: 'D',
    rows: [
      ['1', 'Ativo', true],
      ['1.1', 'Ativo circulante', true, { current: true }],
      ['1.1.1', 'Caixa e bancos', true, { current: true }],
      ['1.1.1.01', 'Caixa', false, { current: true }],
      ['1.1.1.02', 'Banco conta movimento', false, { current: true }],
      ['1.1.2', 'Clientes', true, { current: true }],
      ['1.1.2.01', 'Clientes a receber', false, { current: true }],
      ['1.1.3', 'Estoques', true, { current: true }],
      ['1.1.3.01', 'Papéis, tintas e materiais', false, { current: true }],
      ['1.2', 'Ativo não circulante', true, { current: false }],
      ['1.2.1', 'Imobilizado', true, { current: false }],
      ['1.2.1.01', 'Máquinas e equipamentos', false, { current: false }],
      ['1.2.1.02', 'Móveis e utensílios', false, { current: false }],
      ['1.2.1.03', 'Computadores e periféricos', false, { current: false }],
      ['1.2.1.04', 'Veículos', false, { current: false }],
      ['1.2.2', 'Depreciação acumulada', true, { current: false, nature: 'C' }],
      ['1.2.2.01', '(-) Depreciação acumulada', false, { current: false, nature: 'C', allowManual: false }],
    ],
  },
  {
    group: 'passivo',
    nature: 'C',
    rows: [
      ['2', 'Passivo', true],
      ['2.1', 'Passivo circulante', true, { current: true }],
      ['2.1.1', 'Fornecedores', true, { current: true }],
      ['2.1.1.01', 'Fornecedores a pagar', false, { current: true }],
      ['2.1.2', 'Obrigações e contas a pagar', true, { current: true }],
      ['2.1.2.01', 'Salários a pagar', false, { current: true }],
      ['2.1.2.02', 'Outras contas a pagar', false, { current: true }],
      ['2.1.2.03', 'Encargos sociais a recolher (FGTS/INSS)', false, { current: true }],
      ['2.1.2.04', 'Tributos e retenções a recolher', false, { current: true }],
      ['2.1.2.05', 'Benefícios a pagar', false, { current: true }],
      ['2.1.2.06', 'Provisão de férias e 13º salário', false, { current: true }],
      ['2.2', 'Passivo não circulante', true, { current: false }],
      ['2.2.1', 'Empréstimos e financiamentos', true, { current: false }],
      ['2.2.1.01', 'Financiamento de equipamentos', false, { current: false }],
    ],
  },
  {
    group: 'pl',
    nature: 'C',
    rows: [
      ['3', 'Patrimônio líquido', true],
      ['3.1', 'Capital social', true],
      ['3.1.01', 'Capital social integralizado', false],
      ['3.2', 'Reservas e lucros', true],
      ['3.2.01', 'Lucros ou prejuízos acumulados', false],
      ['3.2.02', 'Reserva legal', false],
    ],
  },
  {
    group: 'receita',
    nature: 'C',
    rows: [
      ['4', 'Receitas', true],
      ['4.1', 'Receita bruta', true],
      ['4.1.01', 'Receita de vendas de impressos', false],
      ['4.1.02', 'Receita de fretes e instalação', false],
      ['4.2', 'Deduções da receita', true, { nature: 'D' }],
      ['4.2.01', '(-) Descontos concedidos', false, { nature: 'D' }],
      ['4.2.02', '(-) Devoluções e cancelamentos', false, { nature: 'D' }],
      ['4.3', 'Receitas financeiras', true],
      ['4.3.01', 'Rendimentos de aplicações', false],
    ],
  },
  {
    group: 'custo',
    nature: 'D',
    rows: [
      ['5', 'Custos', true],
      ['5.1', 'Custos de produção', true],
      ['5.1.01', 'Materiais consumidos', false],
      ['5.1.02', 'Acabamentos terceirizados', false],
      ['5.1.03', 'Serviços de produção terceirizados', false],
      ['5.1.04', 'Mão de obra direta — salários', false],
      ['5.1.05', 'Mão de obra direta — encargos', false],
    ],
  },
  {
    group: 'despesa',
    nature: 'D',
    rows: [
      ['6', 'Despesas', true],
      ['6.1', 'Despesas administrativas', true],
      ['6.1.01', 'Energia elétrica', false],
      ['6.1.02', 'Sistemas e softwares', false],
      ['6.1.03', 'Manutenção de equipamentos', false],
      ['6.1.04', 'Outras despesas administrativas', false],
      ['6.1.05', 'Depreciação', false, { allowManual: false }],
      ['6.1.06', 'Salários, ordenados e pró-labore', false],
      ['6.1.07', 'Perdas na baixa de ativos', false],
      ['6.1.08', 'Encargos sociais', false],
      ['6.1.09', 'Benefícios a empregados', false],
      ['6.1.10', 'Provisão de férias e 13º salário', false],
      ['6.2', 'Despesas comerciais', true],
      ['6.2.01', 'Marketing e publicidade', false],
      ['6.2.02', 'Fretes sobre vendas', false],
      ['6.3', 'Despesas financeiras', true],
      ['6.3.01', 'Tarifas e taxas de pagamento', false],
      ['6.3.02', 'Juros sobre financiamentos', false],
    ],
  },
];

export function defaultAccounts(): Account[] {
  return tree.flatMap((g) =>
    g.rows.map(([code, name, synthetic, extra]) => {
      const parts = code.split('.');
      return {
        code,
        name,
        group: g.group,
        nature: g.nature,
        synthetic: !!synthetic,
        parent: parts.length > 1 ? parts.slice(0, -1).join('.') : undefined,
        active: true,
        allowManual: !synthetic,
        ...extra,
      } as Account;
    }),
  );
}

export function defaultMap(): AccountingMap {
  return {
    customers: '1.1.2.01',
    suppliers: '2.1.1.01',
    sales: '4.1.01',
    freightRevenue: '4.1.02',
    discounts: '4.2.01',
    refunds: '4.2.02',
    fees: '6.3.01',
    depreciationExpense: '6.1.05',
    accumulatedDepreciation: '1.2.2.01',
    disposalLoss: '6.1.07',
    retainedEarnings: '3.2.01',
    cash: { pix: '1.1.1.02', cartao: '1.1.1.02', boleto: '1.1.1.02', dinheiro: '1.1.1.01' },
    expense: {
      'Papel e materiais': '5.1.01',
      Acabamentos: '5.1.02',
      Produção: '5.1.03',
      Frete: '6.2.02',
      Energia: '6.1.01',
      Manutenção: '6.1.03',
      Marketing: '6.2.01',
      Sistemas: '6.1.02',
      'Salários e pró-labore': '6.1.06',
      'Taxas de pagamento': '6.3.01',
      Outros: '6.1.04',
    },
    assets: {
      'Máquinas e equipamentos': '1.2.1.01',
      'Móveis e utensílios': '1.2.1.02',
      'Computadores e periféricos': '1.2.1.03',
      Veículos: '1.2.1.04',
    },
  };
}

/* ---------------- Períodos ---------------- */

export const ym = (date: string | Date) => isoDate(typeof date === 'string' ? toLocal(date) : date).slice(0, 7);
/** Converte ISO com horário ou AAAA-MM-DD para Date local. */
export const toLocal = (s: string) => (s.length <= 10 ? parseDate(s) : new Date(s));
export const competenceOf = (s: string) => isoDate(toLocal(s));

export function isYearClosed(d: DbState, year: number) {
  return d.yearCloses.some((y) => y.year === year && !y.reversed);
}

export function isLocked(d: DbState, competence: string) {
  return d.periods[competence.slice(0, 7)]?.status === 'fechado' || isYearClosed(d, Number(competence.slice(0, 4)));
}

function firstOpenDate(d: DbState, competence: string) {
  let c = competence;
  for (let i = 0; i < 36 && isLocked(d, c); i++) {
    const dt = parseDate(c.slice(0, 7) + '-01');
    dt.setMonth(dt.getMonth() + 1);
    c = isoDate(dt);
  }
  return c;
}

/* ---------------- Lançamentos ---------------- */

export interface PostInput {
  competence: string;
  history: string;
  lines: JournalLine[];
  origin: { type: EntryOriginType; id?: string; label: string; kind?: string };
  user: string;
  status?: 'rascunho' | 'contabilizado';
  document?: string;
  attachment?: string;
  createdAt?: string;
}

export function validateLines(d: DbState, lines: JournalLine[], manual: boolean): string[] {
  const errors: string[] = [];
  const clean = lines.filter((l) => l.debit || l.credit);
  if (clean.length < 2) errors.push('Informe ao menos um débito e um crédito.');
  const deb = round2(clean.reduce((a, l) => a + (l.debit || 0), 0));
  const cred = round2(clean.reduce((a, l) => a + (l.credit || 0), 0));
  if (Math.abs(deb - cred) > 0.004) errors.push(`Lançamento desequilibrado: débitos ${deb.toFixed(2)} ≠ créditos ${cred.toFixed(2)}.`);
  if (!clean.some((l) => l.debit > 0) || !clean.some((l) => l.credit > 0)) errors.push('É preciso ter pelo menos um débito e um crédito.');
  clean.forEach((l) => {
    const acc = d.accounts.find((a) => a.code === l.account);
    if (!acc) errors.push(`Conta ${l.account || '(vazia)'} não existe.`);
    else if (acc.synthetic) errors.push(`A conta ${acc.code} é sintética: use uma conta analítica.`);
    else if (manual && !acc.active) errors.push(`A conta ${acc.code} está inativa.`);
    else if (manual && !acc.allowManual) errors.push(`A conta ${acc.code} não aceita lançamento manual.`);
    if (l.debit < 0 || l.credit < 0) errors.push('Valores não podem ser negativos.');
    if (l.debit > 0 && l.credit > 0) errors.push('Cada linha deve ter débito OU crédito.');
  });
  return [...new Set(errors)];
}

/**
 * Grava um lançamento.
 * - manual: valida conta ativa/permissão e bloqueia período fechado;
 * - auto: período fechado → lança na primeira data aberta e registra no histórico;
 * - force: usado apenas na carga inicial da demo.
 */
export function post(d: DbState, input: PostInput, mode: 'manual' | 'auto' | 'force' = 'auto'): JournalEntry {
  const lines = input.lines.filter((l) => l.debit || l.credit).map((l) => ({ ...l, debit: round2(l.debit || 0), credit: round2(l.credit || 0) }));
  const errors = validateLines(d, lines, mode === 'manual');
  if (errors.length) throw new Error(errors[0]);
  let competence = input.competence.slice(0, 10);
  let history = input.history;
  if (mode !== 'force' && isLocked(d, competence)) {
    if (mode === 'manual') throw new Error(`O período ${competence.slice(5, 7)}/${competence.slice(0, 4)} está fechado. Reabra o período para lançar.`);
    const shifted = firstOpenDate(d, competence);
    history += ` (competência ${competence.split('-').reverse().join('/')} em período fechado — lançado em ${shifted.split('-').reverse().join('/')})`;
    competence = shifted;
  }
  const e: JournalEntry = {
    id: uid('je'),
    number: d.journal.reduce((m, x) => Math.max(m, x.number), 0) + 1,
    competence,
    createdAt: input.createdAt ?? new Date().toISOString(),
    history,
    lines,
    origin: input.origin,
    document: input.document,
    attachment: input.attachment,
    status: input.status ?? 'contabilizado',
    user: input.user,
  };
  d.journal.push(e);
  return e;
}

/** Estorno: nunca apaga — cria lançamento inverso e marca o original como estornado. */
export function reverse(d: DbState, entryId: string, reason: string, user: string, competence?: string): JournalEntry | null {
  const o = d.journal.find((e) => e.id === entryId);
  if (!o || o.status !== 'contabilizado') return null;
  const rev = post(
    d,
    {
      competence: competence ?? isoDate(new Date()),
      history: `Estorno do lançamento nº ${o.number}: ${reason}`,
      lines: o.lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit })),
      origin: { type: 'reversal', id: o.id, label: `Estorno nº ${o.number}`, kind: o.origin.kind },
      user,
    },
    'auto',
  );
  rev.reversalOf = o.id;
  o.status = 'estornado';
  o.reversedBy = rev.id;
  return rev;
}

export function findEntry(d: DbState, type: EntryOriginType, id: string, kind?: string) {
  return d.journal.find((e) => e.origin.type === type && e.origin.id === id && (!kind || e.origin.kind === kind) && e.status === 'contabilizado');
}

/* ---------------- Saldos e relatórios ---------------- */

const counted = (e: JournalEntry) => e.status !== 'rascunho';

export interface Totals {
  debit: number;
  credit: number;
}

/** Débitos e créditos por conta analítica no intervalo [from, to] (datas AAAA-MM-DD). */
export function movements(d: DbState, opts: { from?: string; to?: string; excludeClosing?: boolean } = {}) {
  const m = new Map<string, Totals>();
  for (const e of d.journal) {
    if (!counted(e)) continue;
    if (opts.from && e.competence < opts.from) continue;
    if (opts.to && e.competence > opts.to) continue;
    if (opts.excludeClosing && (e.origin.type === 'closing' || (e.origin.type === 'reversal' && e.origin.kind === 'closing'))) continue;
    for (const l of e.lines) {
      const t = m.get(l.account) ?? { debit: 0, credit: 0 };
      t.debit += l.debit;
      t.credit += l.credit;
      m.set(l.account, t);
    }
  }
  return m;
}

export const isUnder = (code: string, parent: string) => code === parent || code.startsWith(parent + '.');

/** Soma (sintéticas agregam as filhas). */
export function sumFor(m: Map<string, Totals>, code: string): Totals {
  let debit = 0;
  let credit = 0;
  m.forEach((t, k) => {
    if (isUnder(k, code)) {
      debit += t.debit;
      credit += t.credit;
    }
  });
  return { debit: round2(debit), credit: round2(credit) };
}

/** Saldo na natureza da conta (positivo = saldo normal). */
export function natural(acc: Pick<Account, 'nature'>, t: Totals) {
  return round2(acc.nature === 'D' ? t.debit - t.credit : t.credit - t.debit);
}

export function balanceOf(d: DbState, code: string, opts: { from?: string; to?: string; excludeClosing?: boolean } = {}) {
  const acc = d.accounts.find((a) => a.code === code);
  if (!acc) return 0;
  return natural(acc, sumFor(movements(d, opts), code));
}

/** Resultado (receitas − deduções − custos − despesas) no intervalo. */
export function resultOf(m: Map<string, Totals>) {
  const r = sumFor(m, '4');
  const c = sumFor(m, '5');
  const x = sumFor(m, '6');
  return round2(r.credit - r.debit - (c.debit - c.credit) - (x.debit - x.credit));
}

export function trialBalance(d: DbState, from: string, to: string) {
  const before = movements(d, { to: prevDay(from) });
  const within = movements(d, { from, to });
  return d.accounts.map((acc) => {
    const b = sumFor(before, acc.code);
    const w = sumFor(within, acc.code);
    const opening = natural(acc, b);
    return { acc, opening, debit: w.debit, credit: w.credit, closing: round2(opening + natural(acc, w)) };
  });
}

export function prevDay(s: string) {
  const dt = parseDate(s);
  dt.setDate(dt.getDate() - 1);
  return isoDate(dt);
}

export function balanceSheet(d: DbState, asOf: string) {
  const m = movements(d, { to: asOf });
  const bal = (code: string) => {
    const acc = d.accounts.find((a) => a.code === code)!;
    return natural(acc, sumFor(m, code));
  };
  // Resultado ainda não transferido ao PL (exercício em aberto)
  const openResult = resultOf(m);
  const assets = bal('1'); // ativo líquido da depreciação acumulada (conta redutora)
  const liabilities = round2(bal('2'));
  const equity = round2(bal('3') + openResult);
  return { bal, openResult, assets, liabilities, equity, diff: round2(assets - liabilities - equity), m };
}

export interface DreLine {
  key: string;
  label: string;
  value: number;
  level: 0 | 1 | 2;
  codes?: string[];
}

export function dre(d: DbState, from: string, to: string): DreLine[] {
  const m = movements(d, { from, to, excludeClosing: true });
  const cr = (code: string) => {
    const t = sumFor(m, code);
    return round2(t.credit - t.debit);
  };
  const db = (code: string) => {
    const t = sumFor(m, code);
    return round2(t.debit - t.credit);
  };
  const bruta = cr('4.1');
  const deducoes = db('4.2');
  const liquida = round2(bruta - deducoes);
  const custos = db('5');
  const lucroBruto = round2(liquida - custos);
  const adm = db('6.1');
  const com = db('6.2');
  const operacional = round2(lucroBruto - adm - com);
  const financeiro = round2(cr('4.3') - db('6.3'));
  const antes = round2(operacional + financeiro);
  return [
    { key: 'bruta', label: 'Receita bruta', value: bruta, level: 1, codes: ['4.1'] },
    { key: 'deducoes', label: '(−) Deduções e descontos', value: -deducoes, level: 2, codes: ['4.2'] },
    { key: 'liquida', label: 'Receita líquida', value: liquida, level: 0 },
    { key: 'custos', label: '(−) Custos dos produtos e serviços', value: -custos, level: 2, codes: ['5'] },
    { key: 'lucroBruto', label: 'Lucro bruto', value: lucroBruto, level: 0 },
    { key: 'adm', label: '(−) Despesas administrativas', value: -adm, level: 2, codes: ['6.1'] },
    { key: 'com', label: '(−) Despesas comerciais', value: -com, level: 2, codes: ['6.2'] },
    { key: 'operacional', label: 'Resultado operacional', value: operacional, level: 0 },
    { key: 'financeiro', label: 'Resultado financeiro', value: financeiro, level: 2, codes: ['4.3', '6.3'] },
    { key: 'antes', label: 'Resultado antes dos tributos', value: antes, level: 0 },
    { key: 'tributos', label: '(−) Tributos sobre o lucro', value: 0, level: 2 },
    { key: 'liquido', label: 'Resultado líquido do período', value: antes, level: 0 },
  ];
}

/** Razão: lançamentos de uma conta com saldo corrido. */
export function ledgerOf(d: DbState, code: string, from: string, to: string) {
  const acc = d.accounts.find((a) => a.code === code);
  if (!acc) return { acc, opening: 0, rows: [] as { e: JournalEntry; debit: number; credit: number; balance: number }[] };
  const opening = balanceOf(d, code, { to: prevDay(from) });
  let run = opening;
  const rows = d.journal
    .filter((e) => counted(e) && e.competence >= from && e.competence <= to)
    .sort((a, b) => a.competence.localeCompare(b.competence) || a.number - b.number)
    .flatMap((e) =>
      e.lines
        .filter((l) => isUnder(l.account, code))
        .map((l) => {
          run = round2(run + (acc.nature === 'D' ? l.debit - l.credit : l.credit - l.debit));
          return { e, debit: l.debit, credit: l.credit, balance: run };
        }),
    );
  return { acc, opening, rows };
}

/* ---------------- Patrimônio e depreciação ---------------- */

/** Mês (AAAA-MM) em que a depreciação começa: o mês seguinte à aquisição. */
export function depreciationStart(a: Asset) {
  const dt = parseDate(a.acquiredAt);
  dt.setDate(1);
  dt.setMonth(dt.getMonth() + 1);
  return ym(dt);
}

export const monthlyDepreciation = (a: Asset) => round2((a.value - a.residual) / a.lifeMonths);

/** Depreciação acumulada contabilizada (linhas da conta redutora com o assetId). */
export function accumulatedOf(d: DbState, assetId: string, upTo?: string) {
  let v = 0;
  for (const e of d.journal) {
    if (!counted(e) || (upTo && e.competence > upTo)) continue;
    for (const l of e.lines) if (l.assetId === assetId && l.account === d.accountingMap.accumulatedDepreciation) v += l.credit - l.debit;
  }
  return round2(v);
}

export function depreciableAssets(d: DbState, month: string) {
  return d.assets
    .filter((a) => depreciationStart(a) <= month && (!a.disposedAt || ym(a.disposedAt) > month))
    .map((a) => {
      const acc = accumulatedOf(d, a.id, monthEnd(month));
      const remaining = round2(a.value - a.residual - acc);
      return { a, amount: round2(Math.min(monthlyDepreciation(a), Math.max(0, remaining))) };
    })
    .filter((x) => x.amount > 0);
}

export function monthEnd(month: string) {
  const [y, m] = month.split('-').map(Number);
  return isoDate(new Date(y, m, 0));
}

export function runDepreciation(d: DbState, month: string, user: string, mode: 'auto' | 'force' = 'auto') {
  if (d.depreciationRuns[month]) throw new Error('A depreciação deste mês já foi calculada. Use "Reprocessar".');
  const items = depreciableAssets(d, month);
  if (!items.length) throw new Error('Nenhum bem a depreciar neste mês.');
  const map = d.accountingMap;
  const e = post(
    d,
    {
      competence: monthEnd(month),
      history: `Depreciação mensal ${month.slice(5)}/${month.slice(0, 4)} — ${items.length} bem(ns)`,
      lines: items.flatMap(({ a, amount }) => [
        { account: map.depreciationExpense, debit: amount, credit: 0, costCenter: a.costCenter, assetId: a.id },
        { account: map.accumulatedDepreciation, debit: 0, credit: amount, costCenter: a.costCenter, assetId: a.id },
      ]),
      origin: { type: 'depreciation', id: month, label: `Depreciação ${month}` },
      user,
    },
    mode,
  );
  d.depreciationRuns[month] = e.id;
  return e;
}

/* ---------------- Encerramento anual ---------------- */

export function closingSimulation(d: DbState, year: number) {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const m = movements(d, { from, to });
  const resultAccounts = d.accounts.filter((a) => !a.synthetic && ['receita', 'custo', 'despesa'].includes(a.group));
  const lines: JournalLine[] = [];
  for (const acc of resultAccounts) {
    const t = m.get(acc.code);
    if (!t) continue;
    const net = round2(t.debit - t.credit); // >0 saldo devedor
    if (Math.abs(net) < 0.005) continue;
    lines.push(net > 0 ? { account: acc.code, debit: 0, credit: net } : { account: acc.code, debit: -net, credit: 0 });
  }
  const result = resultOf(m);
  if (result > 0) lines.push({ account: d.accountingMap.retainedEarnings, debit: 0, credit: result });
  else if (result < 0) lines.push({ account: d.accountingMap.retainedEarnings, debit: -result, credit: 0 });
  return { lines, result, from, to };
}

export function closingChecks(d: DbState, year: number) {
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const drafts = d.journal.filter((e) => e.status === 'rascunho' && e.competence.startsWith(String(year))).length;
  const openMonths = months.filter((mm) => d.periods[mm]?.status !== 'fechado');
  const missingDep = months.filter((mm) => !d.depreciationRuns[mm] && depreciableAssets(d, mm).length > 0);
  const unbalanced = d.journal.filter((e) => Math.abs(e.lines.reduce((a, l) => a + l.debit - l.credit, 0)) > 0.004).length;
  return [
    { label: 'Lançamentos desequilibrados', ok: unbalanced === 0, detail: `${unbalanced}` },
    { label: 'Rascunhos pendentes no exercício', ok: drafts === 0, detail: `${drafts}` },
    { label: 'Depreciação calculada em todos os meses', ok: missingDep.length === 0, detail: missingDep.length ? missingDep.map((x) => x.slice(5)).join(', ') : 'ok' },
    { label: 'Todos os meses fechados', ok: openMonths.length === 0, detail: openMonths.length ? openMonths.map((x) => x.slice(5)).join(', ') : 'ok' },
  ];
}

export function monthChecks(d: DbState, month: string) {
  const entries = d.journal.filter((e) => e.competence.startsWith(month));
  const drafts = entries.filter((e) => e.status === 'rascunho').length;
  const unbalanced = entries.filter((e) => Math.abs(e.lines.reduce((a, l) => a + l.debit - l.credit, 0)) > 0.004).length;
  const needsDep = depreciableAssets(d, month).length > 0 && !d.depreciationRuns[month];
  const inactive = entries.flatMap((e) => e.lines).filter((l) => !d.accounts.find((a) => a.code === l.account)).length;
  return [
    { label: 'Lançamentos desequilibrados', ok: unbalanced === 0, detail: String(unbalanced) },
    { label: 'Rascunhos pendentes', ok: drafts === 0, detail: String(drafts) },
    { label: 'Depreciação do mês calculada', ok: !needsDep, detail: needsDep ? 'pendente' : 'ok' },
    { label: 'Contas sem parametrização', ok: inactive === 0, detail: String(inactive) },
  ];
}

export const GROUP_LABEL: Record<Account['group'], string> = {
  ativo: 'Ativo',
  passivo: 'Passivo',
  pl: 'Patrimônio líquido',
  receita: 'Receita',
  custo: 'Custo',
  despesa: 'Despesa',
};

export const ORIGIN_LABEL: Record<EntryOriginType, string> = {
  order: 'Pedido',
  receivable: 'Conta a receber',
  payable: 'Conta a pagar',
  cash: 'Caixa',
  asset: 'Patrimônio',
  depreciation: 'Depreciação',
  manual: 'Manual',
  payroll: 'Folha importada',
  production: 'Produção (OP)',
  stock: 'Estoque',
  opening: 'Abertura',
  closing: 'Encerramento',
  reversal: 'Estorno',
  refund: 'Reembolso',
  discount: 'Desconto',
};
