import type { Department, Employee, JournalLine, PayrollConfig, PayrollField, PayrollImport, PayrollRow, PayrollTotals } from '../types';
import { round2 } from './accounting';

/**
 * Importação do resumo da folha enviado pelo escritório contábil.
 * O sistema NÃO calcula a folha: apenas lê, confere e contabiliza o que o escritório enviou.
 *
 * TODO(backend): parsing e validação no servidor; XLSX via biblioteca (ex.: SheetJS) no backend;
 * arquivo original guardado em storage privado com hash e retenção definida.
 */

export const PAYROLL_FIELDS: { key: PayrollField; label: string; money: boolean; synonyms: string[] }[] = [
  { key: 'competence', label: 'Competência', money: false, synonyms: ['competencia', 'mes', 'periodo', 'referencia'] },
  { key: 'code', label: 'Matrícula / código', money: false, synonyms: ['matricula', 'codigo', 'cod', 'id', 'registro'] },
  { key: 'name', label: 'Colaborador', money: false, synonyms: ['nome', 'colaborador', 'funcionario', 'empregado'] },
  { key: 'department', label: 'Departamento', money: false, synonyms: ['departamento', 'depto', 'setor', 'area'] },
  { key: 'costCenter', label: 'Centro de custo', money: false, synonyms: ['centro de custo', 'centro custo', 'cc', 'ccusto'] },
  { key: 'salaries', label: 'Salários e ordenados', money: true, synonyms: ['salario', 'salarios', 'ordenado', 'salario base', 'pro labore', 'bolsa'] },
  { key: 'overtime', label: 'Horas extras', money: true, synonyms: ['horas extras', 'hora extra', 'he'] },
  { key: 'additionals', label: 'Adicionais', money: true, synonyms: ['adicionais', 'adicional', 'insalubridade', 'noturno'] },
  { key: 'commissions', label: 'Comissões', money: true, synonyms: ['comissoes', 'comissao'] },
  { key: 'benefits', label: 'Benefícios', money: true, synonyms: ['beneficios', 'vale refeicao', 'vr', 'va', 'vt'] },
  { key: 'vacation', label: 'Férias', money: true, synonyms: ['ferias'] },
  { key: 'thirteenth', label: 'Décimo terceiro', money: true, synonyms: ['13', 'decimo terceiro', '13o', 'decimo'] },
  { key: 'severance', label: 'Rescisões', money: true, synonyms: ['rescisao', 'rescisoes', 'verbas rescisorias'] },
  { key: 'deductions', label: 'Descontos dos colaboradores', money: true, synonyms: ['descontos', 'desconto', 'total descontos', 'inss irrf'] },
  { key: 'charges', label: 'Encargos da empresa', money: true, synonyms: ['encargos', 'fgts', 'encargos empresa', 'total encargos'] },
  { key: 'provisions', label: 'Provisões', money: true, synonyms: ['provisoes', 'provisao', 'provisao ferias 13'] },
  { key: 'net', label: 'Salário líquido', money: true, synonyms: ['liquido', 'salario liquido', 'total liquido', 'valor liquido'] },
  { key: 'gross', label: 'Total bruto', money: true, synonyms: ['bruto', 'total bruto', 'total proventos', 'proventos'] },
];

export const EARNINGS: PayrollField[] = ['salaries', 'overtime', 'additionals', 'commissions', 'vacation', 'thirteenth', 'severance'];

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** CSV com ; ou , (detecção automática), aspas e decimal brasileiro. */
export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  const clean = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const firstLine = clean.split('\n')[0] ?? '';
  const delim = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (q) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) out.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) out.push(row);
  return { headers: out[0] ?? [], rows: out.slice(1) };
}

export function parseMoney(v: string | undefined): number | null {
  if (v === undefined || v.trim() === '' || v.trim() === '-') return 0;
  let s = v.replace(/R\$|\s/g, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export const headerSignature = (headers: string[]) => headers.map(norm).join('|');

export function suggestMapping(headers: string[]): Partial<Record<PayrollField, string>> {
  const m: Partial<Record<PayrollField, string>> = {};
  const used = new Set<string>();
  for (const f of PAYROLL_FIELDS) {
    const h = headers.find((x) => !used.has(x) && (norm(x) === norm(f.label) || f.synonyms.some((s) => norm(x) === s)));
    if (h) {
      m[f.key] = h;
      used.add(h);
    }
  }
  return m;
}

export function fileHash(text: string) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `djb2-${(h >>> 0).toString(16)}-${text.length}`;
}

export interface BuildResult {
  rows: PayrollRow[];
  errors: { line: number; message: string }[];
  totals: PayrollTotals;
}

/** Converte linhas do arquivo em linhas da folha e valida cada uma. */
export function buildRows(
  parsed: { headers: string[]; rows: string[][] },
  mapping: Partial<Record<PayrollField, string>>,
  ctx: { competence: string; employees: Employee[]; departments: Department[]; tolerance: number },
): BuildResult {
  const idx = (f: PayrollField) => (mapping[f] ? parsed.headers.indexOf(mapping[f]!) : -1);
  const errors: { line: number; message: string }[] = [];
  if (!mapping.name && !mapping.code) errors.push({ line: 0, message: 'Mapeie a coluna de colaborador ou de matrícula.' });
  if (!mapping.gross && !EARNINGS.some((f) => mapping[f])) errors.push({ line: 0, message: 'Mapeie o total bruto ou pelo menos uma verba (salários, horas extras…).' });
  const rows: PayrollRow[] = [];
  parsed.rows.forEach((r, i) => {
    const line = i + 2;
    const get = (f: PayrollField) => (idx(f) >= 0 ? r[idx(f)] ?? '' : '');
    const num = (f: PayrollField) => {
      if (idx(f) < 0) return 0;
      const v = parseMoney(get(f));
      if (v === null) {
        errors.push({ line, message: `Valor inválido em "${mapping[f]}": "${get(f)}"` });
        return 0;
      }
      if (v < 0) errors.push({ line, message: `Valor negativo em "${mapping[f]}"` });
      return v;
    };
    const code = get('code').trim();
    const name = get('name').trim();
    if (!code && !name) {
      errors.push({ line, message: 'Linha sem colaborador nem matrícula.' });
      return;
    }
    const emp = ctx.employees.find((e) => (code && e.code.toLowerCase() === code.toLowerCase()) || (!code && norm(e.name) === norm(name)));
    if (!emp) errors.push({ line, message: `Colaborador não cadastrado: ${code || name}` });
    else if (emp.status === 'Desligado' && emp.terminatedAt && emp.terminatedAt.slice(0, 7) < ctx.competence) errors.push({ line, message: `${emp.name} foi desligado em ${emp.terminatedAt.split('-').reverse().join('/')}` });
    const comp = get('competence').trim();
    if (comp) {
      const c = comp.includes('/') ? `${comp.split('/')[1]}-${comp.split('/')[0].padStart(2, '0')}` : comp.slice(0, 7);
      if (c !== ctx.competence) errors.push({ line, message: `Competência ${comp} diferente da selecionada` });
    }
    const department = get('department').trim() || emp?.department || '';
    if (!ctx.departments.some((dpt) => dpt.name === department)) errors.push({ line, message: `Departamento inválido: "${department || 'vazio'}"` });
    const costCenter = get('costCenter').trim() || emp?.costCenter || ctx.departments.find((dpt) => dpt.name === department)?.costCenter || '';
    const row: PayrollRow = {
      line,
      employeeId: emp?.id,
      code: code || emp?.code || '',
      name: name || emp?.name || '',
      department,
      costCenter,
      salaries: num('salaries'),
      overtime: num('overtime'),
      additionals: num('additionals'),
      commissions: num('commissions'),
      benefits: num('benefits'),
      vacation: num('vacation'),
      thirteenth: num('thirteenth'),
      severance: num('severance'),
      deductions: num('deductions'),
      charges: num('charges'),
      provisions: num('provisions'),
      gross: 0,
      net: 0,
    };
    const sum = round2(EARNINGS.reduce((a, f) => a + (row[f as keyof PayrollRow] as number), 0));
    row.gross = mapping.gross ? num('gross') : sum;
    if (mapping.gross && EARNINGS.some((f) => mapping[f]) && Math.abs(row.gross - sum) > ctx.tolerance) errors.push({ line, message: `Total bruto ${row.gross.toFixed(2)} ≠ soma das verbas ${sum.toFixed(2)}` });
    const netCalc = round2(row.gross - row.deductions);
    row.net = mapping.net ? num('net') : netCalc;
    if (mapping.net && Math.abs(row.net - netCalc) > ctx.tolerance) errors.push({ line, message: `Líquido ${row.net.toFixed(2)} ≠ bruto − descontos ${netCalc.toFixed(2)}` });
    rows.push(row);
  });
  const seen = new Set<string>();
  rows.forEach((r) => {
    const k = r.employeeId ?? r.code ?? r.name;
    if (seen.has(k)) errors.push({ line: r.line, message: `Colaborador repetido no arquivo: ${r.name}` });
    seen.add(k);
  });
  return { rows, errors, totals: totalsOf(rows) };
}

export function totalsOf(rows: PayrollRow[]): PayrollTotals {
  const s = (f: keyof PayrollRow) => round2(rows.reduce((a, r) => a + (r[f] as number), 0));
  const gross = s('gross');
  const deductions = s('deductions');
  const charges = s('charges');
  const provisions = s('provisions');
  return { gross, deductions, charges, benefits: s('benefits'), provisions, net: s('net'), expected: round2(gross - deductions + charges + provisions), employees: rows.length };
}

/**
 * Linhas do lote contábil da folha, agrupadas conforme a política.
 * D Salários (custo se departamento produtivo, senão despesa) · D Encargos · D Benefícios · D Provisões
 * C Salários a pagar · C Tributos e retenções · C Encargos a recolher · C Benefícios a pagar · C Provisões
 */
export function payrollLines(imp: Pick<PayrollImport, 'rows'>, cfg: PayrollConfig, departments: Department[]): JournalLine[] {
  const productive = (dept: string) => departments.find((d) => d.name === dept)?.productive ?? false;
  const key = (r: PayrollRow) => (cfg.grouping === 'competencia' ? '' : cfg.grouping === 'centroCusto' ? r.costCenter : `${r.costCenter}|${r.code}`);
  const map = new Map<string, JournalLine>();
  const add = (account: string, side: 'debit' | 'credit', value: number, r: PayrollRow) => {
    if (!value) return;
    const k = `${account}|${side}|${key(r)}`;
    const cur = map.get(k) ?? { account, debit: 0, credit: 0, costCenter: cfg.grouping === 'competencia' ? undefined : r.costCenter };
    cur[side] = round2(cur[side] + value);
    map.set(k, cur);
  };
  for (const r of imp.rows) {
    const p = productive(r.department);
    add(p ? cfg.debit.salaries.productive : cfg.debit.salaries.admin, 'debit', r.gross, r);
    add(p ? cfg.debit.charges.productive : cfg.debit.charges.admin, 'debit', r.charges, r);
    add(cfg.debit.benefits, 'debit', r.benefits, r);
    add(cfg.debit.provisions, 'debit', r.provisions, r);
    add(cfg.credit.net, 'credit', r.net, r);
    add(cfg.credit.withholdings, 'credit', r.deductions, r);
    add(cfg.credit.charges, 'credit', r.charges, r);
    add(cfg.credit.benefits, 'credit', r.benefits, r);
    add(cfg.credit.provisions, 'credit', r.provisions, r);
  }
  return [...map.values()].sort((a, b) => (b.debit ? 1 : 0) - (a.debit ? 1 : 0) || a.account.localeCompare(b.account));
}

/** Valores da folha de um colaborador numa competência (usado nos dados de exemplo). */
export function sampleRow(e: Employee, _competence: string, seed: number) {
  const base: Record<string, number> = { 'COL-001': 4200, 'COL-002': 3100, 'COL-003': 2350, 'COL-004': 2050, 'COL-005': 2250, 'COL-006': 2700, 'COL-007': 1900, 'COL-008': 1150 };
  const sal = base[e.code] ?? 2000;
  const r = (k: number) => {
    const x = Math.sin((seed + k) * 9.7) * 1000;
    return x - Math.floor(x);
  };
  const clt = e.bond === 'CLT';
  const away = e.status === 'Afastado'; // afastamento: empresa paga parte do mês
  const salaries = away ? round2(sal / 2) : sal;
  const overtime = clt && ['Produção', 'Acabamento'].includes(e.department) ? round2(80 + r(1) * 260) : 0;
  const additionals = e.department === 'Produção' && clt ? round2(sal * 0.1) : 0;
  const commissions = e.department === 'Atendimento' && clt ? round2(150 + r(2) * 350) : 0;
  const gross = round2(salaries + overtime + additionals + commissions);
  const deductions = e.bond === 'Estágio' ? 0 : round2(gross * (e.bond === 'Pró-labore' ? 0.11 : 0.085) + (gross > 2800 ? (gross - 2800) * 0.075 : 0));
  const charges = clt ? round2(gross * 0.08) : 0; // FGTS (empresa no Simples: CPP no DAS)
  const benefits = e.bond === 'Pró-labore' ? 0 : 484; // VR 22 dias × R$ 22
  const provisions = clt ? round2(gross * (1 / 12 + 1 / 36 + 1 / 12)) : 0; // férias + 1/3 + 13º
  return { salaries, overtime, additionals, commissions, vacation: 0, thirteenth: 0, severance: 0, gross, deductions, charges, benefits, provisions, net: round2(gross - deductions) };
}

const fmt = (v: number) => v.toFixed(2).replace('.', ',');

/** Gera um CSV no layout típico de escritório (colunas em português, ; e decimal com vírgula). */
export function sampleCsv(employees: Employee[], competence: string, variant: 'ok' | 'erro' = 'ok') {
  const header = ['Competência', 'Matrícula', 'Nome', 'Setor', 'Salário', 'Horas extras', 'Adicionais', 'Comissões', 'Férias', '13º', 'Rescisão', 'Total proventos', 'Total descontos', 'Benefícios', 'FGTS', 'Provisões', 'Líquido'];
  const [y, m] = competence.split('-');
  const list = employees.filter((e) => e.status !== 'Desligado' || (e.terminatedAt && e.terminatedAt.slice(0, 7) >= competence));
  const lines = list.map((e, i) => {
    const s = sampleRow(e, competence, Number(m) * 13 + i);
    const row = [`${m}/${y}`, e.code, e.name, e.department, fmt(s.salaries), fmt(s.overtime), fmt(s.additionals), fmt(s.commissions), fmt(s.vacation), fmt(s.thirteenth), fmt(s.severance), fmt(s.gross), fmt(s.deductions), fmt(s.benefits), fmt(s.charges), fmt(s.provisions), fmt(s.net)];
    if (variant === 'erro' && i === 1) row[16] = fmt(s.net + 150); // líquido não bate
    if (variant === 'erro' && i === 3) row[1] = 'COL-099'; // matrícula inexistente
    return row.join(';');
  });
  return [header.join(';'), ...lines].join('\n');
}

export const STATUS_STYLE: Record<string, string> = {
  'Arquivo recebido': 'bg-slate-100 text-slate-600',
  'Em validação': 'bg-sky-50 text-sky-700',
  'Com inconsistências': 'bg-rose-50 text-rose-700',
  'Aguardando aprovação': 'bg-amber-50 text-amber-700',
  Importado: 'bg-royal-50 text-royal-700',
  Contabilizado: 'bg-emerald-50 text-emerald-700',
  Estornado: 'bg-slate-100 text-slate-500 line-through',
};
