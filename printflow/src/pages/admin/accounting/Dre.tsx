import { useMemo, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { useStore } from '../../../store/StoreContext';
import { Button, Card, CardHeader, PageHeader, Select, Tabs } from '../../../components/ui';
import { monthLabel, ReportMeta } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { dre, monthEnd } from '../../../lib/accounting';
import { axisTick, moneyTick, tooltipStyle } from '../../../lib/chart';
import { downloadCsv, num } from '../../../lib/csv';
import { cls, fmtDate, money, today } from '../../../lib/format';
import { BarChart3 } from 'lucide-react';

const pct = (v: number, base: number) => (base ? `${((v / base) * 100).toFixed(1)}%` : '—');

export default function Dre() {
  const { db, api } = useStore();
  const toast = useToast();
  const t = today();
  const [mode, setMode] = useState<'mes' | 'ano'>('mes');
  const curMonth = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
  const [month, setMonth] = useState(curMonth);
  const [year, setYear] = useState(t.getFullYear());
  const years = [t.getFullYear() - 1, t.getFullYear()];
  const months = useMemo(() => Array.from({ length: 24 }, (_, i) => { const d = new Date(t.getFullYear(), t.getMonth() - i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }), []); // eslint-disable-line react-hooks/exhaustive-deps

  const range = (m: string) => [`${m}-01`, monthEnd(m)] as const;
  const prevMonth = (m: string) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const [from, to] = mode === 'mes' ? range(month) : [`${year}-01-01`, `${year}-12-31`];
  const [pFrom, pTo] = mode === 'mes' ? range(prevMonth(month)) : [`${year - 1}-01-01`, `${year - 1}-12-31`];
  const cur = useMemo(() => dre(db, from, to), [db, from, to]);
  const prev = useMemo(() => dre(db, pFrom, pTo), [db, pFrom, pTo]);
  const base = cur.find((l) => l.key === 'liquida')!.value;
  const pBase = prev.find((l) => l.key === 'liquida')!.value;

  const monthly = useMemo(() => Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`;
    const r = dre(db, `${m}-01`, monthEnd(m));
    const g = (k: string) => r.find((l) => l.key === k)!.value;
    return { m, label: monthLabel(m).split(' ')[0], receita: g('liquida'), custos: -g('custos') - g('adm') - g('com'), resultado: g('liquido'), rows: r };
  }), [db, year]);

  const exportCsv = () => {
    downloadCsv(`dre-${from}-a-${to}.csv`, [['Linha', 'Período', '% receita líquida', 'Período anterior', 'Variação'], ...cur.map((l, i) => [l.label, num(l.value), pct(l.value, base), num(prev[i].value), num(l.value - prev[i].value)])]);
    api.logExport(`DRE ${from} a ${to}`);
    toast.success('DRE exportada');
  };

  return (
    <div>
      <PageHeader title="DRE — Demonstração do resultado" subtitle="Por competência, com comparação ao período anterior e percentual sobre a receita líquida." crumbs={[{ label: 'Contabilidade' }, { label: 'DRE' }]} actions={<Button variant="outline" icon={Download} onClick={exportCsv}>Exportar</Button>} />
      <Card className="mb-6 flex flex-wrap items-center gap-3">
        <Tabs value={mode} onChange={setMode} tabs={[{ id: 'mes', label: 'Mensal' }, { id: 'ano', label: 'Anual' }]} />
        {mode === 'mes' ? (
          <Select value={month} onChange={(e) => setMonth(e.target.value)} className="w-48" aria-label="Mês">{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</Select>
        ) : (
          <Select value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-32" aria-label="Ano">{years.map((y) => <option key={y}>{y}</option>)}</Select>
        )}
        <span className="text-xs text-ink-muted">Comparado a: {fmtDate(pFrom)} – {fmtDate(pTo)} · lançamentos de encerramento excluídos</span>
      </Card>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card>
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-ink-muted [&>th]:px-5 [&>th]:py-2"><th className="w-[34%]" /><th className="text-right">Período</th><th className="text-right">% RL</th><th className="text-right">Anterior</th><th className="text-right">% RL</th><th className="text-right">Var.</th></tr></thead>
              <tbody>
                {cur.map((l, i) => {
                  const p = prev[i].value;
                  const v = p ? ((l.value - p) / Math.abs(p)) * 100 : 0;
                  return (
                    <tr key={l.key} className={cls('[&>td]:px-5 [&>td]:py-2', l.level === 0 && 'border-t border-slate-200 bg-slate-50/70 font-extrabold', l.key === 'liquido' && 'bg-royal-50 text-royal-800')}>
                      <td className={l.level === 2 ? 'pl-9 text-ink-soft' : ''}>{l.label}</td>
                      <td className={cls('text-right tabular-nums', l.value < 0 && 'text-rose-600')}>{money(l.value)}</td>
                      <td className="text-right text-xs text-ink-muted">{pct(l.value, base)}</td>
                      <td className="text-right tabular-nums text-ink-soft">{money(p)}</td>
                      <td className="text-right text-xs text-ink-muted">{pct(p, pBase)}</td>
                      <td className={cls('text-right text-xs font-semibold', v > 0 ? 'text-emerald-600' : v < 0 ? 'text-rose-600' : 'text-ink-muted')}>{p ? `${v > 0 ? '+' : ''}${v.toFixed(0)}%` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ReportMeta period={`${fmtDate(from)} a ${fmtDate(to)} (competência)`} />
        </Card>
        <Card>
          <CardHeader title={`Evolução mensal ${year}`} icon={BarChart3} />
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={monthly} margin={{ left: -6, right: 4 }}>
                <CartesianGrid vertical={false} stroke="#EEF2F7" />
                <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={moneyTick} tick={axisTick} axisLine={false} tickLine={false} />
                <RTooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [money(v), n]} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="receita" name="Receita líquida" fill="#2563EB" radius={[6, 6, 0, 0]} maxBarSize={18} />
                <Bar dataKey="custos" name="Custos + despesas op." fill="#D946EF" radius={[6, 6, 0, 0]} maxBarSize={18} />
                <Line dataKey="resultado" name="Resultado" stroke="#F97316" strokeWidth={3} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader title={`Comparação mensal ${year}`} subtitle="Resultado por mês, por competência" />
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[1100px] text-xs">
            <thead><tr className="border-b border-slate-100 text-left uppercase text-ink-muted [&>th]:px-3 [&>th]:py-2"><th className="pl-5">Linha</th>{monthly.map((m) => <th key={m.m} className="text-right">{m.label}</th>)}</tr></thead>
            <tbody>
              {cur.filter((l) => l.key !== 'tributos').map((l) => (
                <tr key={l.key} className={cls('[&>td]:px-3 [&>td]:py-1.5', l.level === 0 && 'bg-slate-50/70 font-bold')}>
                  <td className="whitespace-nowrap pl-5">{l.label}</td>
                  {monthly.map((m) => { const v = m.rows.find((r) => r.key === l.key)!.value; return <td key={m.m} className={cls('text-right tabular-nums', v < 0 && 'text-rose-600')}>{v ? money(v).replace('R$', '').trim() : '—'}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
