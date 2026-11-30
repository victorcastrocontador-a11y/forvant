import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { Download, Users } from 'lucide-react';
import { canSeePayslips, useCurrentUser, useStore } from '../../../store/StoreContext';
import { Button, Card, CardHeader, PageHeader, Select, Tabs } from '../../../components/ui';
import { monthLabel, ReportMeta } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { axisTick, moneyTick, tooltipStyle } from '../../../lib/chart';
import { downloadCsv, num } from '../../../lib/csv';
import { round2 } from '../../../lib/accounting';
import { STATUS_STYLE } from '../../../lib/payroll';
import { cls, money } from '../../../lib/format';

type TabId = 'competencia' | 'departamento' | 'encargos' | 'colaboradores' | 'holerites' | 'conciliacao' | 'inconsistencias';

export default function HrReports() {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const [tab, setTab] = useState<TabId>('competencia');
  const official = db.payrollImports.filter((i) => i.status === 'Contabilizado').sort((a, b) => a.competence.localeCompare(b.competence));
  const [comp, setComp] = useState(official.at(-1)?.competence ?? '');
  const sel = official.find((i) => i.competence === comp);
  const [groupBy, setGroupBy] = useState<'department' | 'costCenter'>('department');

  const series = official.map((i) => ({ label: monthLabel(i.competence), salarios: i.totals.gross, encargos: i.totals.charges, beneficios: i.totals.benefits, provisoes: i.totals.provisions }));
  const grouped = useMemo(() => {
    if (!sel) return [];
    const m = new Map<string, { k: string; n: number; gross: number; charges: number; benefits: number; provisions: number; net: number }>();
    sel.rows.forEach((r) => {
      const k = r[groupBy] || '—';
      const c = m.get(k) ?? { k, n: 0, gross: 0, charges: 0, benefits: 0, provisions: 0, net: 0 };
      c.n++;
      c.gross += r.gross; c.charges += r.charges; c.benefits += r.benefits; c.provisions += r.provisions; c.net += r.net;
      m.set(k, c);
    });
    return [...m.values()].sort((a, b) => b.gross - a.gross);
  }, [sel, groupBy]);

  const recon = db.payrollImports.filter((i) => i.entryId).map((i) => {
    const e = db.journal.find((x) => x.id === i.entryId);
    const debits = round2(e?.lines.reduce((a, l) => a + l.debit, 0) ?? 0);
    const cost = round2(i.totals.gross + i.totals.charges + i.totals.benefits + i.totals.provisions);
    return { i, e, debits, cost, diff: round2(cost - debits) };
  });

  const exportCsv = () => {
    downloadCsv('folha-por-competencia.csv', [['Competência', 'Status', 'Colaboradores', 'Bruto', 'Descontos', 'Encargos', 'Benefícios', 'Provisões', 'Líquido', 'Lote'], ...db.payrollImports.map((i) => [i.competence, i.status, i.totals.employees, num(i.totals.gross), num(i.totals.deductions), num(i.totals.charges), num(i.totals.benefits), num(i.totals.provisions), num(i.totals.net), i.batchId ?? ''])]);
    api.logExport('Relatório de folha por competência');
    toast.success('Relatório exportado');
  };

  const th = 'border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-ink-muted [&>th]:px-5 [&>th]:py-2';
  const tabs: { id: TabId; label: string }[] = [
    { id: 'competencia', label: 'Por competência' },
    { id: 'departamento', label: 'Departamento / CC' },
    { id: 'encargos', label: 'Encargos e provisões' },
    { id: 'colaboradores', label: 'Colaboradores' },
    ...(canSeePayslips(user.role) ? [{ id: 'holerites' as TabId, label: 'Holerites' }] : []),
    { id: 'conciliacao', label: 'Importado × contabilizado' },
    { id: 'inconsistencias', label: 'Inconsistências' },
  ];

  return (
    <div>
      <PageHeader title="Relatórios de RH e folha" subtitle="Custos de pessoal, encargos, lotes contabilizados e conferências." crumbs={[{ label: 'Recursos humanos' }, { label: 'Relatórios' }]} actions={<Button variant="outline" icon={Download} onClick={exportCsv}>Exportar CSV</Button>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={tabs} /></div>

      {tab === 'competencia' && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader title="Folha por competência" subtitle="Lotes contabilizados e demais estados" />
            <div className="-mx-5 overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead><tr className={th}><th>Competência</th><th>Status</th><th className="text-right">Bruto</th><th className="text-right">Encargos</th><th className="text-right">Líquido</th><th>Lote</th></tr></thead>
                <tbody className="divide-y divide-slate-50">{[...db.payrollImports].sort((a, b) => b.competence.localeCompare(a.competence)).map((i) => <tr key={i.id} className="[&>td]:px-5 [&>td]:py-2"><td >{monthLabel(i.competence)}</td><td><span className={cls('rounded-md px-2 py-0.5 text-[11px] font-semibold', STATUS_STYLE[i.status])}>{i.status}</span></td><td className="text-right tabular-nums">{money(i.totals.gross)}</td><td className="text-right tabular-nums">{money(i.totals.charges)}</td><td className="text-right tabular-nums">{money(i.totals.net)}</td><td className="font-mono text-xs">{i.batchId ?? '—'}</td></tr>)}</tbody>
              </table>
            </div>
          </Card>
          <Card>
            <CardHeader title="Custos de pessoal por período" subtitle="Folhas contabilizadas" />
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series} margin={{ left: -6 }}>
                  <CartesianGrid vertical={false} stroke="#EEF2F7" />
                  <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={moneyTick} tick={axisTick} axisLine={false} tickLine={false} />
                  <RTooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [money(v), n]} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="salarios" name="Salários" stackId="a" fill="#2563EB" />
                  <Bar dataKey="encargos" name="Encargos" stackId="a" fill="#7C3AED" />
                  <Bar dataKey="beneficios" name="Benefícios" stackId="a" fill="#D946EF" />
                  <Bar dataKey="provisoes" name="Provisões" stackId="a" fill="#FACC15" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>
      )}

      {tab === 'departamento' && (
        <Card>
          <div className="mb-4 flex flex-wrap gap-2">
            <Select value={comp} onChange={(e) => setComp(e.target.value)} className="w-48" aria-label="Competência">{official.map((i) => <option key={i.id} value={i.competence}>{monthLabel(i.competence)}</option>)}</Select>
            <Tabs value={groupBy} onChange={setGroupBy} tabs={[{ id: 'department', label: 'Departamento' }, { id: 'costCenter', label: 'Centro de custo' }]} />
          </div>
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className={th}><th>{groupBy === 'department' ? 'Departamento' : 'Centro de custo'}</th><th>Colab.</th><th className="text-right">Bruto</th><th className="text-right">Encargos</th><th className="text-right">Benefícios</th><th className="text-right">Provisões</th><th className="text-right">Custo total</th><th className="text-right">%</th></tr></thead>
              <tbody className="divide-y divide-slate-50">
                {grouped.map((g) => { const total = g.gross + g.charges + g.benefits + g.provisions; const all = grouped.reduce((a, x) => a + x.gross + x.charges + x.benefits + x.provisions, 0); return <tr key={g.k} className="[&>td]:px-5 [&>td]:py-2"><td className="font-semibold">{g.k}</td><td>{g.n}</td><td className="text-right tabular-nums">{money(g.gross)}</td><td className="text-right tabular-nums">{money(g.charges)}</td><td className="text-right tabular-nums">{money(g.benefits)}</td><td className="text-right tabular-nums">{money(g.provisions)}</td><td className="text-right font-bold tabular-nums">{money(total)}</td><td className="text-right text-xs text-ink-muted">{((total / all) * 100).toFixed(1)}%</td></tr>; })}
              </tbody>
            </table>
          </div>
          <ReportMeta period={sel ? monthLabel(sel.competence) : '—'} />
        </Card>
      )}

      {tab === 'encargos' && (
        <Card>
          <CardHeader title="Encargos e provisões" subtitle="Por competência contabilizada e saldo das provisões no balanço" />
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr className={th}><th>Competência</th><th className="text-right">Encargos (FGTS)</th><th className="text-right">Retenções (INSS/IRRF)</th><th className="text-right">Provisões férias/13º</th><th className="text-right">% encargos s/ bruto</th></tr></thead>
              <tbody className="divide-y divide-slate-50">{official.map((i) => <tr key={i.id} className="[&>td]:px-5 [&>td]:py-2"><td >{monthLabel(i.competence)}</td><td className="text-right tabular-nums">{money(i.totals.charges)}</td><td className="text-right tabular-nums">{money(i.totals.deductions)}</td><td className="text-right tabular-nums">{money(i.totals.provisions)}</td><td className="text-right text-ink-muted">{((i.totals.charges / i.totals.gross) * 100).toFixed(1)}%</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'colaboradores' && (
        <div className="grid gap-4 sm:grid-cols-3">
          {(['Ativo', 'Afastado', 'Desligado'] as const).map((s) => (
            <Card key={s}>
              <CardHeader title={`${s}s`} subtitle={`${db.employees.filter((e) => e.status === s).length} colaborador(es)`} icon={Users} />
              <ul className="space-y-1 text-sm">{db.employees.filter((e) => e.status === s).map((e) => <li key={e.id} className="flex justify-between gap-2"><span>{e.name}</span><span className="text-xs text-ink-muted">{e.department}</span></li>)}</ul>
            </Card>
          ))}
        </div>
      )}

      {tab === 'holerites' && (
        <Card>
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className={th}><th>Competência</th><th>Holerites recebidos</th><th>Pendentes</th></tr></thead>
              <tbody className="divide-y divide-slate-50">{official.map((i) => { const got = db.payslips.filter((p) => p.competence === i.competence).length; return <tr key={i.id} className="[&>td]:px-5 [&>td]:py-2"><td >{monthLabel(i.competence)}</td><td>{got}</td><td className={i.totals.employees - got > 0 ? 'font-semibold text-amber-600' : 'text-emerald-600'}>{Math.max(0, i.totals.employees - got)}</td></tr>; })}</tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'conciliacao' && (
        <Card>
          <CardHeader title="Resumo importado × lotes contabilizados" subtitle="Custo total da folha (bruto + encargos + benefícios + provisões) versus débitos do lote" />
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className={th}><th>Competência</th><th>Lote</th><th>Lançamento</th><th className="text-right">Importado</th><th className="text-right">Contabilizado</th><th className="text-right">Diferença</th><th>Status</th></tr></thead>
              <tbody className="divide-y divide-slate-50">{recon.map(({ i, e, debits, cost, diff }) => <tr key={i.id} className="[&>td]:px-5 [&>td]:py-2"><td >{monthLabel(i.competence)}</td><td className="font-mono text-xs">{i.batchId}</td><td>nº {e?.number} <span className="text-xs text-ink-muted">({e?.status})</span></td><td className="text-right tabular-nums">{money(cost)}</td><td className="text-right tabular-nums">{money(debits)}</td><td className={cls('text-right font-semibold', Math.abs(diff) > 0.01 ? 'text-rose-600' : 'text-emerald-600')}>{Math.abs(diff) > 0.01 ? money(diff) : '✓'}</td><td><span className={cls('rounded-md px-2 py-0.5 text-[11px] font-semibold', STATUS_STYLE[i.status])}>{i.status}</span></td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'inconsistencias' && (
        <Card>
          {db.payrollImports.filter((i) => i.status === 'Com inconsistências').map((i) => (
            <div key={i.id} className="mb-4 rounded-xl border border-rose-100 p-4">
              <p className="font-semibold">{monthLabel(i.competence)} — {i.fileName}</p>
              <ul className="mt-1 text-xs text-rose-700">{i.errors.map((e, k) => <li key={k}>{e.line ? `Linha ${e.line}: ` : ''}{e.message}</li>)}</ul>
            </div>
          ))}
          {!db.payrollImports.some((i) => i.status === 'Com inconsistências') && <p className="text-sm text-ink-soft">Nenhuma folha com inconsistências.</p>}
        </Card>
      )}
    </div>
  );
}
