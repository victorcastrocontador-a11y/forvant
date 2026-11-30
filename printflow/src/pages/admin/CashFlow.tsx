import { useMemo, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownCircle, ArrowUpCircle, LineChart, ListOrdered, Telescope } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { Card, CardHeader, EmptyState, PageHeader, Table, Tabs } from '../../components/ui';
import { cashSeries, financeSummary, projectionSeries } from '../../lib/finance';
import { axisTick, moneyTick, tooltipStyle } from '../../lib/chart';
import { cls, fmtDateTime, money } from '../../lib/format';

export default function CashFlow() {
  const { db } = useStore();
  const [view, setView] = useState<'realizado' | 'projetado'>('realizado');
  const [type, setType] = useState<'todos' | 'entrada' | 'saida'>('todos');
  const fin = financeSummary(db);
  const real = cashSeries(db, 30);
  const proj = projectionSeries(db, 30);
  const ledger = useMemo(() => [...db.ledger].filter((l) => type === 'todos' || l.type === type).sort((a, b) => b.date.localeCompare(a.date)), [db.ledger, type]);

  return (
    <div>
      <PageHeader title="Fluxo de caixa" subtitle={`Saldo inicial da demo: ${money(db.settings.openingBalance)} · ${db.ledger.length} lançamentos realizados`} crumbs={[{ label: 'Financeiro', to: '/admin/financeiro' }, { label: 'Fluxo de caixa' }]} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Card><p className="text-xs text-ink-muted">Saldo inicial (30 dias atrás)</p><p className="text-2xl font-extrabold">{money(real[0].saldo - real[0].receitas + real[0].despesas)}</p></Card>
        <Card><p className="text-xs text-ink-muted">Saldo realizado (hoje)</p><p className="text-2xl font-extrabold text-royal-700">{money(fin.balance)}</p></Card>
        <Card><p className="text-xs text-ink-muted">Variação no período</p>{(() => { const v = fin.balance - (real[0].saldo - real[0].receitas + real[0].despesas); return <p className={cls('text-2xl font-extrabold', v >= 0 ? 'text-emerald-600' : 'text-rose-600')}>{v >= 0 ? '+' : '−'} {money(Math.abs(v))}</p>; })()}</Card>
        <Card><p className="text-xs text-ink-muted">Previsto: + {money(fin.toReceive)} / − {money(fin.toPay)}</p><p className="text-2xl font-extrabold text-emerald-600">{money(fin.toReceive - fin.toPay)}</p></Card>
        <Card><p className="text-xs text-ink-muted">Saldo projetado</p><p className={cls('text-2xl font-extrabold', fin.projected >= 0 ? 'text-grape-700' : 'text-rose-600')}>{money(fin.projected)}</p></Card>
      </div>

      <Card>
        <CardHeader
          title={view === 'realizado' ? 'Realizado — últimos 30 dias' : 'Projeção — próximos 30 dias'}
          subtitle={view === 'realizado' ? 'Entradas e saídas efetivadas' : 'Com base em contas a receber e a pagar em aberto (atrasados entram hoje)'}
          icon={view === 'realizado' ? LineChart : Telescope}
          action={<Tabs value={view} onChange={setView} tabs={[{ id: 'realizado', label: 'Realizado' }, { id: 'projetado', label: 'Projetado' }]} />}
        />
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            {view === 'realizado' ? (
              <AreaChart data={real} margin={{ left: -6, right: 4 }}>
                <defs>
                  <linearGradient id="cfSaldo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7C3AED" stopOpacity={0.3} /><stop offset="1" stopColor="#7C3AED" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#EEF2F7" />
                <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={3} />
                <YAxis tickFormatter={moneyTick} tick={axisTick} axisLine={false} tickLine={false} />
                <RTooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [money(v), n]} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Area type="monotone" dataKey="receitas" name="Receitas" stroke="#2563EB" fill="transparent" strokeWidth={2} />
                <Area type="monotone" dataKey="despesas" name="Despesas" stroke="#D946EF" fill="transparent" strokeWidth={2} />
                <Area type="monotone" dataKey="saldo" name="Saldo" stroke="#7C3AED" fill="url(#cfSaldo)" strokeWidth={3} />
              </AreaChart>
            ) : (
              <BarChart data={proj} margin={{ left: -6, right: 4 }}>
                <CartesianGrid vertical={false} stroke="#EEF2F7" />
                <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={3} />
                <YAxis tickFormatter={moneyTick} tick={axisTick} axisLine={false} tickLine={false} />
                <RTooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [money(v), n]} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="entradas" name="Entradas" fill="#10B981" radius={[6, 6, 0, 0]} maxBarSize={16} />
                <Bar dataKey="saidas" name="Saídas" fill="#F97316" radius={[6, 6, 0, 0]} maxBarSize={16} />
                <Bar dataKey="saldo" name="Saldo projetado" fill="#FACC15" radius={[6, 6, 0, 0]} maxBarSize={16} />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="mt-6">
        <CardHeader title="Lançamentos realizados" icon={ListOrdered} action={<Tabs value={type} onChange={setType} tabs={[{ id: 'todos', label: 'Todos' }, { id: 'entrada', label: 'Entradas' }, { id: 'saida', label: 'Saídas' }]} />} />
        <Table head={<><th>Data</th><th>Descrição</th><th>Categoria</th><th>Origem</th><th className="text-right">Valor</th></>} empty={!ledger.length && <EmptyState title="Sem lançamentos" />}>
          {ledger.map((l) => (
            <tr key={l.id}>
              <td className="whitespace-nowrap text-ink-soft">{fmtDateTime(l.date)}</td>
              <td className="flex items-center gap-2">{l.type === 'entrada' ? <ArrowDownCircle className="h-4 w-4 shrink-0 text-emerald-500" /> : <ArrowUpCircle className="h-4 w-4 shrink-0 text-magenta-500" />}<span className="max-w-[320px] truncate">{l.description}</span></td>
              <td><span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs">{l.category}</span></td>
              <td className="text-xs text-ink-muted">{{ receivable: 'Conta a receber', payable: 'Conta a pagar', refund: 'Reembolso', manual: 'Manual' }[l.refType ?? 'manual']}</td>
              <td className={cls('text-right font-semibold', l.type === 'entrada' ? 'text-emerald-600' : 'text-magenta-600')}>{l.type === 'entrada' ? '+' : '−'} {money(l.amount)}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
