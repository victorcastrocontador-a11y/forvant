import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis, Cell } from 'recharts';
import { ArrowDownCircle, ArrowUpCircle, BarChart3, CalendarClock, Landmark, PiggyBank, Plus, Scale, TrendingUp, Wallet } from 'lucide-react';
import { effectiveStatus, useStore } from '../../store/StoreContext';
import { Button, Card, CardHeader, PageHeader, Select, StatCard } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { cashSeries, CHART_COLORS, expensesByCategory, financeSummary } from '../../lib/finance';
import { axisTick, moneyTick, tooltipStyle } from '../../lib/chart';
import { addDays, fmtDate, money, today } from '../../lib/format';

/**
 * Módulo financeiro próprio.
 * TODO(banco de dados): tabelas `receivables`, `payables`, `ledger_entries` com conciliação bancária (OFX/Open Finance).
 */
export default function Finance() {
  const { db } = useStore();
  const [days, setDays] = useState(30);
  const fin = financeSummary(db, addDays(today(), -(days - 1)), today());
  const series = cashSeries(db, days);
  const byCat = expensesByCategory(db);
  const upcoming = [
    ...db.receivables.filter((r) => ['Pendente', 'Atrasado'].includes(effectiveStatus(r))).map((r) => ({ id: r.id, type: 'in' as const, label: `${r.customerName} · ${r.description}`, due: r.dueDate, amount: r.amount, status: effectiveStatus(r) })),
    ...db.payables.filter((p) => ['Pendente', 'Atrasado'].includes(effectiveStatus(p))).map((p) => ({ id: p.id, type: 'out' as const, label: `${p.supplier} · ${p.description}`, due: p.dueDate, amount: p.amount, status: effectiveStatus(p) })),
  ].sort((a, b) => a.due.localeCompare(b.due)).slice(0, 8);

  return (
    <div>
      <PageHeader
        title="Dashboard financeiro"
        subtitle="Acompanhe a saúde financeira da gráfica em tempo real."
        crumbs={[{ label: 'Financeiro' }]}
        actions={
          <>
            <Select value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-40" aria-label="Período">
              <option value={7}>Últimos 7 dias</option>
              <option value={15}>Últimos 15 dias</option>
              <option value={30}>Últimos 30 dias</option>
            </Select>
            <Link to="/admin/contas-a-pagar?novo=1"><Button icon={Plus}>Novo lançamento</Button></Link>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Saldo atual" value={money(fin.balance)} icon={Wallet} color="royal" hint="Caixa realizado" />
        <StatCard label="Receitas recebidas" value={money(fin.receivedPeriod)} icon={ArrowDownCircle} color="emerald" hint={`Últimos ${days} dias`} />
        <StatCard label="Despesas pagas" value={money(fin.paidPeriod)} icon={ArrowUpCircle} color="magenta" hint={`Últimos ${days} dias`} />
        <StatCard label="Resultado do período" value={money(fin.result)} icon={Scale} color={fin.result >= 0 ? 'grape' : 'tangerine'} hint={fin.result >= 0 ? 'Lucro de caixa' : 'Prejuízo de caixa'} />
        <StatCard label="Receitas previstas" value={money(fin.toReceive)} icon={CalendarClock} color="sun" hint={`${fin.pendingRecCount} a receber · ${money(fin.overdueRec)} atrasado`} />
        <StatCard label="Despesas previstas" value={money(fin.toPay)} icon={Landmark} color="tangerine" hint={`${fin.pendingPayCount} a pagar · ${money(fin.overduePay)} atrasado`} />
        <StatCard label="Saldo projetado" value={money(fin.projected)} icon={PiggyBank} color="grape" hint="Saldo + previstas − despesas" />
        <StatCard label="Margem do período" value={fin.receivedPeriod ? `${Math.round((fin.result / fin.receivedPeriod) * 100)}%` : '—'} icon={TrendingUp} color="emerald" hint="Resultado ÷ receitas" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Fluxo de caixa" subtitle="Receitas, despesas e saldo acumulado" icon={BarChart3} iconClass="bg-grape-50 text-grape-600" action={<Link to="/admin/fluxo-de-caixa" className="text-xs font-semibold text-royal-600">Detalhar →</Link>} />
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ left: -6, right: 4 }}>
                <CartesianGrid vertical={false} stroke="#EEF2F7" />
                <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={Math.ceil(days / 8)} />
                <YAxis yAxisId="l" tickFormatter={moneyTick} tick={axisTick} axisLine={false} tickLine={false} />
                <YAxis yAxisId="r" orientation="right" tickFormatter={moneyTick} tick={axisTick} axisLine={false} tickLine={false} />
                <RTooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [money(v), n]} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="l" dataKey="receitas" name="Receitas" fill="#2563EB" radius={[6, 6, 0, 0]} maxBarSize={14} />
                <Bar yAxisId="l" dataKey="despesas" name="Despesas" fill="#D946EF" radius={[6, 6, 0, 0]} maxBarSize={14} />
                <Line yAxisId="r" type="monotone" dataKey="saldo" name="Saldo" stroke="#FACC15" strokeWidth={3} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Despesas por categoria" icon={ArrowUpCircle} iconClass="bg-magenta-50 text-magenta-500" />
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={byCat} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2}>
                  {byCat.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Pie>
                <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => money(v)} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="mt-2 space-y-1.5 text-sm">
            {byCat.slice(0, 6).map((c, i) => (
              <li key={c.name} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
                <span className="flex-1 text-ink-soft">{c.name}</span>
                <b>{money(c.value)}</b>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Próximos vencimentos" subtitle="A receber e a pagar" icon={CalendarClock} iconClass="bg-sun-100 text-amber-600" />
        <ul className="divide-y divide-slate-50">
          {upcoming.map((u) => (
            <li key={u.id} className="flex items-center gap-3 py-2.5 text-sm">
              {u.type === 'in' ? <ArrowDownCircle className="h-5 w-5 shrink-0 text-emerald-500" /> : <ArrowUpCircle className="h-5 w-5 shrink-0 text-magenta-500" />}
              <span className="min-w-0 flex-1 truncate">{u.label}</span>
              <span className="hidden text-xs text-ink-muted sm:block">{fmtDate(u.due)}</span>
              <StatusBadge status={u.status} />
              <b className={u.type === 'in' ? 'text-emerald-600' : 'text-magenta-600'}>{u.type === 'in' ? '+' : '−'} {money(u.amount)}</b>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
