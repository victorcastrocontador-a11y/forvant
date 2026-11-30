import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { AlarmClock, Award, Download, FileBarChart, ListOrdered, MessageCircle, PieChart as PieIcon, TrendingUp, Users } from 'lucide-react';
import { downloadCsv, num } from '../../lib/csv';
import { COMMERCIAL_STATUSES } from '../../components/admin/OrderDrawer';
import { StatusBadge } from '../../components/StatusBadge';
import { fmtDate, parseDate, today } from '../../lib/format';
import { useStore } from '../../store/StoreContext';
import { Button, Card, CardHeader, PageHeader } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { CHART_COLORS, isSale, salesByProduct, salesSeries } from '../../lib/finance';
import { axisTick, moneyTick, tooltipStyle } from '../../lib/chart';
import { money } from '../../lib/format';

export default function Reports() {
  const { db, api } = useStore();
  const toast = useToast();
  const sales = db.orders.filter(isSale);
  const byProduct = salesByProduct(db);
  const byChannel = (['site', 'whatsapp'] as const).map((c) => ({ name: c === 'site' ? 'Site' : 'WhatsApp', value: sales.filter((o) => o.channel === c).reduce((a, o) => a + o.total, 0), count: sales.filter((o) => o.channel === c).length }));
  const byPayment = (['pix', 'cartao', 'dinheiro'] as const).map((p) => ({ name: { pix: 'Pix', cartao: 'Cartão', dinheiro: 'Dinheiro' }[p], value: sales.filter((o) => o.paymentMethod === p).length }));
  const topCustomers = db.customers
    .map((c) => ({ c, total: sales.filter((o) => o.customerId === c.id).reduce((a, o) => a + o.total, 0), n: sales.filter((o) => o.customerId === c.id).length }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);
  const weekly = salesSeries(db, 28);
  const quotes = db.orders.filter((o) => o.history.some((h) => h.text === 'Orçamento criado'));
  const converted = quotes.filter((o) => !['Orçamento', 'Aguardando aprovação'].includes(o.commercialStatus)).length;
  const cancelled = db.orders.filter((o) => o.commercialStatus === 'Cancelado').length;
  const ticket = sales.length ? sales.reduce((a, o) => a + o.total, 0) / sales.length : 0;
  const byStatus = COMMERCIAL_STATUSES.map((s) => ({ name: s, value: db.orders.filter((o) => o.commercialStatus === s).length })).filter((x) => x.value);
  const late = db.orders.filter((o) => isSale(o) && parseDate(o.dueDate) < today() && !['Pronto para retirada', 'Enviado', 'Concluído'].includes(o.productionStatus));
  // Margem estimada: receita do pedido − custos lançados em contas a pagar vinculadas ao pedido
  const margins = sales
    .map((o) => {
      const cost = db.payables.filter((p) => p.orderId === o.id && p.status !== 'Cancelado' && p.accounting !== 'none').reduce((a, p) => a + p.amount, 0);
      return { o, cost, margin: o.total - cost, pct: o.total ? ((o.total - cost) / o.total) * 100 : 0 };
    })
    .filter((m) => m.cost > 0);
  const exportAll = () => {
    downloadCsv('relatorio-vendas.csv', [['Pedido', 'Data', 'Cliente', 'Canal', 'Status', 'Produção', 'Total', 'Custos vinculados', 'Margem'], ...sales.map((o) => { const c = db.payables.filter((p) => p.orderId === o.id && p.status !== 'Cancelado' && p.accounting !== 'none').reduce((a, p) => a + p.amount, 0); return [o.number, fmtDate(o.createdAt), o.customerName, o.channel, o.commercialStatus, o.productionStatus, num(o.total), num(c), num(o.total - c)]; })]);
    api.logExport('Relatório de vendas (CSV)');
    toast.success('Relatório exportado em CSV');
  };

  return (
    <div>
      <PageHeader title="Relatórios" subtitle="Indicadores de vendas, produtos, canais e clientes." crumbs={[{ label: 'Relatórios' }]} actions={<><Button variant="outline" icon={Download} onClick={exportAll}>Exportar CSV</Button><Button variant="ghost" onClick={() => toast.info('PDF simulado', 'Em produção, o PDF seria gerado no backend.')}>PDF</Button></>} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Card><p className="text-xs text-ink-muted">Faturamento (pedidos válidos)</p><p className="text-2xl font-extrabold">{money(sales.reduce((a, o) => a + o.total, 0))}</p></Card>
        <Card><p className="text-xs text-ink-muted">Pedidos</p><p className="text-2xl font-extrabold">{sales.length}</p></Card>
        <Card><p className="text-xs text-ink-muted">Conversão de orçamentos</p><p className="text-2xl font-extrabold text-emerald-600">{quotes.length ? Math.round((converted / quotes.length) * 100) : 0}%</p></Card>
        <Card><p className="text-xs text-ink-muted">Ticket médio</p><p className="text-2xl font-extrabold">{money(ticket)}</p></Card>
        <Card><p className="text-xs text-ink-muted">Pedidos em atraso</p><p className="text-2xl font-extrabold text-tangerine-600">{late.length}</p></Card>
        <Card><p className="text-xs text-ink-muted">Taxa de cancelamento</p><p className="text-2xl font-extrabold text-rose-600">{db.orders.length ? Math.round((cancelled / db.orders.length) * 100) : 0}%</p></Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Faturamento por produto" icon={FileBarChart} />
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byProduct} layout="vertical" margin={{ left: 40, right: 16 }}>
                <CartesianGrid horizontal={false} stroke="#EEF2F7" />
                <XAxis type="number" tickFormatter={moneyTick} tick={axisTick} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" tick={{ ...axisTick, fill: '#475569' }} axisLine={false} tickLine={false} width={120} />
                <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => money(v)} cursor={{ fill: '#F1F5F9' }} />
                <Bar dataKey="value" name="Faturamento" radius={[0, 8, 8, 0]} maxBarSize={22}>
                  {byProduct.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Vendas diárias — 4 semanas" icon={PieIcon} iconClass="bg-sun-100 text-amber-600" />
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weekly} margin={{ left: -6 }}>
                <CartesianGrid vertical={false} stroke="#EEF2F7" />
                <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={3} />
                <YAxis tickFormatter={moneyTick} tick={axisTick} axisLine={false} tickLine={false} />
                <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => money(v)} cursor={{ fill: '#F1F5F9' }} />
                <Bar dataKey="vendas" name="Vendas" fill="#F97316" radius={[6, 6, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Canais e formas de pagamento" icon={MessageCircle} iconClass="bg-emerald-50 text-emerald-600" />
          <div className="grid gap-4 sm:grid-cols-2">
            {[byChannel, byPayment].map((data, k) => (
              <div key={k}>
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={data} dataKey="value" nameKey="name" innerRadius={42} outerRadius={72} paddingAngle={3}>
                        {data.map((_, i) => <Cell key={i} fill={CHART_COLORS[(i + k * 3) % CHART_COLORS.length]} />)}
                      </Pie>
                      <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => (k === 0 ? money(v) : `${v} pedidos`)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="space-y-1 text-sm">
                  {data.map((d, i) => (
                    <li key={d.name} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: CHART_COLORS[(i + k * 3) % CHART_COLORS.length] }} /><span className="flex-1 text-ink-soft">{d.name}</span><b>{k === 0 ? money(d.value) : d.value}</b></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="Top clientes" icon={Users} iconClass="bg-grape-50 text-grape-600" />
          <ol className="space-y-3">
            {topCustomers.map(({ c, total, n }, i) => (
              <li key={c.id} className="flex items-center gap-3">
                <span className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${i === 0 ? 'bg-sun-400 text-ink' : 'bg-slate-100 text-ink-soft'}`}>{i === 0 ? <Award className="h-4 w-4" /> : i + 1}</span>
                <span className="flex-1"><b className="text-sm">{c.name}</b><span className="block text-xs text-ink-muted">{n} pedidos · {c.city}</span></span>
                <b>{money(total)}</b>
              </li>
            ))}
          </ol>
        </Card>
        <Card>
          <CardHeader title="Pedidos por status" icon={ListOrdered} iconClass="bg-royal-50 text-royal-600" />
          <ul className="space-y-2">
            {byStatus.map((s) => (
              <li key={s.name} className="flex items-center gap-3 text-sm">
                <span className="w-44"><StatusBadge status={s.name} /></span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-royal-600" style={{ width: `${(s.value / db.orders.length) * 100}%` }} /></span>
                <b className="w-8 text-right">{s.value}</b>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Pedidos em atraso" subtitle="Prazo vencido e ainda não pronto" icon={AlarmClock} iconClass="bg-tangerine-50 text-tangerine-500" />
          {late.length ? (
            <ul className="divide-y divide-slate-50 text-sm">
              {late.map((o) => <li key={o.id} className="flex items-center justify-between gap-2 py-2"><span><b>#{o.number}</b> {o.customerName}<span className="block text-xs text-rose-600">prazo {fmtDate(o.dueDate)}</span></span><StatusBadge status={o.productionStatus} /></li>)}
            </ul>
          ) : <p className="text-sm text-ink-soft">Nenhum pedido atrasado. 🎉</p>}
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Margem estimada por pedido" subtitle="Receita − custos lançados em contas a pagar vinculadas ao pedido" icon={TrendingUp} iconClass="bg-emerald-50 text-emerald-600" />
          {margins.length ? (
            <ul className="divide-y divide-slate-50 text-sm">
              {margins.map(({ o, cost, margin, pct }) => <li key={o.id} className="grid grid-cols-2 gap-2 py-2 sm:grid-cols-5"><span><b>#{o.number}</b> {o.customerName}</span><span className="text-right">Receita {money(o.total)}</span><span className="text-right text-magenta-600">Custos {money(cost)}</span><span className="text-right font-bold">{money(margin)}</span><span className={`text-right font-bold ${pct >= 30 ? 'text-emerald-600' : 'text-amber-600'}`}>{pct.toFixed(0)}%</span></li>)}
            </ul>
          ) : <p className="text-sm text-ink-soft">Vincule despesas a um pedido em Contas a pagar para ver a margem.</p>}
        </Card>
      </div>
    </div>
  );
}
