import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { Activity, ArrowDownCircle, ArrowUpCircle, Clock, Factory, MessageCircle, Package, PiggyBank, Receipt, ShoppingBag, TrendingUp, Wallet } from 'lucide-react';
import { useCurrentUser, useStore } from '../../store/StoreContext';
import { Card, CardHeader, PageHeader, StatCard } from '../../components/ui';
import { ChannelBadge, StatusBadge } from '../../components/StatusBadge';
import { OrderDrawer } from '../../components/admin/OrderDrawer';
import { cashSeries, financeSummary, isSale, salesSeries } from '../../lib/finance';
import { moneyTick, tooltipStyle } from '../../lib/chart';
import { isLate } from '../../lib/production';
import { cls, fmtDate, money, relativeTime, today } from '../../lib/format';


export default function Dashboard() {
  const { db } = useStore();
  const user = useCurrentUser();
  const [open, setOpen] = useState<string | null>(null);
  const t0 = today().getTime();
  const sales = db.orders.filter(isSale);
  const todaySales = sales.filter((o) => new Date(o.createdAt).getTime() >= t0);
  const yesterday = sales.filter((o) => { const t = new Date(o.createdAt).getTime(); return t >= t0 - 86400000 && t < t0; });
  const todayTotal = todaySales.reduce((a, o) => a + o.total, 0);
  const yTotal = yesterday.reduce((a, o) => a + o.total, 0);
  const pending = db.orders.filter((o) => ['Aguardando pagamento', 'Pagamento em análise'].includes(o.commercialStatus)).length;
  const inProduction = db.orders.filter((o) => ['Aprovado para produção', 'Em produção', 'Em acabamento'].includes(o.productionStatus) && o.commercialStatus !== 'Cancelado').length;
  const fin = financeSummary(db);
  const ticket = sales.length ? sales.reduce((a, o) => a + o.total, 0) / sales.length : 0;
  const series = salesSeries(db, 14);
  const cash = cashSeries(db, 30);
  const recent = [...db.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6);
  const unread = db.conversations.reduce((a, c) => a + c.unread, 0);
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';

  return (
    <div>
      <PageHeader
        title={`${greet}, ${user.name.split(' ')[0]}! 👋`}
        subtitle="Aqui está o resumo do seu negócio hoje."
        actions={
          <Link to="/admin/whatsapp" className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-white shadow-sm hover:bg-emerald-600">
            <MessageCircle className="h-4 w-4" /> {unread} mensagens não lidas
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Vendas do dia" value={money(todayTotal)} icon={ShoppingBag} color="royal" trend={yTotal ? Math.round(((todayTotal - yTotal) / yTotal) * 100) : undefined} hint={yTotal ? 'vs. ontem' : `${todaySales.length} pedido(s) hoje`} />
        <StatCard label="Pedidos pendentes" value={String(pending)} icon={Clock} color="magenta" hint="Aguardando pagamento" />
        <StatCard label="Em produção" value={String(inProduction)} icon={Factory} color="sun" hint="Aprovados, impressão e acabamento" />
        <StatCard label="Ticket médio" value={money(ticket)} icon={Receipt} color="tangerine" hint={`${sales.length} pedidos válidos`} />
        <StatCard label="Contas a receber" value={money(fin.toReceive)} icon={ArrowDownCircle} color="emerald" hint={`${fin.pendingRecCount} em aberto`} />
        <StatCard label="Contas a pagar" value={money(fin.toPay)} icon={ArrowUpCircle} color="magenta" hint={`${fin.pendingPayCount} em aberto`} />
        <StatCard label="Saldo atual" value={money(fin.balance)} icon={Wallet} color="royal" hint="Caixa realizado" />
        <StatCard label="Saldo projetado" value={money(fin.projected)} icon={PiggyBank} color="grape" hint="Saldo + receber − pagar" />
      </div>

      {db.productionOrders.some((o) => !o.simulated) && (() => {
        const ops = db.productionOrders.filter((o) => !o.simulated && !['Concluída', 'Cancelada'].includes(o.status));
        const late = ops.filter(isLate);
        return (
          <Link to="/admin/ops" className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl border border-slate-100 bg-white p-4 shadow-soft hover:border-royal-200">
            <Factory className="h-5 w-5 text-royal-600" />
            <span className="text-sm"><b>{ops.length}</b> OPs offset ativas</span>
            <span className={cls('text-sm', late.length ? 'font-bold text-rose-600' : 'text-ink-soft')}>{late.length} atrasada(s)</span>
            <span className="text-sm text-ink-soft">{ops.filter((o) => o.status === 'Bloqueada').length} bloqueada(s)</span>
            <span className="ml-auto text-xs font-semibold text-royal-600">Ordens de produção →</span>
          </Link>
        );
      })()}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Vendas nos últimos 14 dias" subtitle="Pedidos válidos (exclui orçamentos e cancelados)" icon={TrendingUp} />
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ left: -10, right: 4 }}>
                <defs>
                  <linearGradient id="gSales" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#7C3AED" />
                    <stop offset="1" stopColor="#2563EB" />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#EEF2F7" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} interval={1} />
                <YAxis tickFormatter={moneyTick} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                <RTooltip contentStyle={tooltipStyle} formatter={(v: number, n) => (n === 'vendas' ? [money(v), 'Vendas'] : [v, 'Pedidos'])} cursor={{ fill: '#F1F5F9' }} />
                <Bar dataKey="vendas" fill="url(#gSales)" radius={[8, 8, 0, 0]} maxBarSize={34} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Receitas x despesas" subtitle="Movimentações realizadas — 30 dias" icon={Wallet} iconClass="bg-magenta-50 text-magenta-500" action={<Link to="/admin/fluxo-de-caixa" className="text-xs font-semibold text-royal-600">Fluxo de caixa →</Link>} />
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={cash} margin={{ left: -10, right: 4 }}>
                <defs>
                  <linearGradient id="gRec" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2563EB" stopOpacity={0.35} /><stop offset="1" stopColor="#2563EB" stopOpacity={0} /></linearGradient>
                  <linearGradient id="gDesp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#D946EF" stopOpacity={0.35} /><stop offset="1" stopColor="#D946EF" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#EEF2F7" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} interval={4} />
                <YAxis tickFormatter={moneyTick} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                <RTooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [money(v), n === 'receitas' ? 'Receitas' : 'Despesas']} />
                <Legend formatter={(v) => (v === 'receitas' ? 'Receitas' : 'Despesas')} iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Area type="monotone" dataKey="receitas" stroke="#2563EB" strokeWidth={2.5} fill="url(#gRec)" />
                <Area type="monotone" dataKey="despesas" stroke="#D946EF" strokeWidth={2.5} fill="url(#gDesp)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Pedidos recentes" icon={Package} iconClass="bg-sun-100 text-amber-600" action={<Link to="/admin/pedidos" className="text-xs font-semibold text-royal-600">Ver todos →</Link>} />
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-ink-muted [&>th]:px-5 [&>th]:py-2.5">
                  <th>Nº</th><th>Cliente</th><th>Canal</th><th>Valor</th><th>Status</th><th>Prazo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {recent.map((o) => (
                  <tr key={o.id} onClick={() => setOpen(o.id)} className="cursor-pointer hover:bg-slate-50 [&>td]:px-5 [&>td]:py-3">
                    <td className="font-bold text-royal-700">#{o.number}</td>
                    <td className="max-w-[180px] truncate">{o.customerName}</td>
                    <td><ChannelBadge channel={o.channel} /></td>
                    <td className="font-semibold">{money(o.total)}</td>
                    <td><StatusBadge status={o.commercialStatus === 'Pago' ? o.productionStatus : o.commercialStatus} /></td>
                    <td className="text-ink-soft">{fmtDate(o.dueDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card>
          <CardHeader title="Atividades recentes" icon={Activity} iconClass="bg-grape-50 text-grape-600" />
          <ol className="space-y-4">
            {db.activities.slice(0, 8).map((a) => (
              <li key={a.id} className="flex gap-3">
                <span className={cls('mt-1 h-2.5 w-2.5 shrink-0 rounded-full', { order: 'bg-royal-600', payment: 'bg-emerald-500', art: 'bg-magenta-500', whatsapp: 'bg-emerald-400', finance: 'bg-tangerine-500', product: 'bg-grape-600', system: 'bg-slate-400' }[a.kind])} />
                <div>
                  <p className="text-sm text-ink">{a.text}</p>
                  <p className="text-[11px] text-ink-muted">{relativeTime(a.at)}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <OrderDrawer orderId={open} onClose={() => setOpen(null)} />
    </div>
  );
}
