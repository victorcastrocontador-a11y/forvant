import { Link } from 'react-router-dom';
import { ChevronRight, LogIn, ShoppingBag } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { Breadcrumbs, Button, Card, EmptyState } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { fmtDate, money } from '../../lib/format';

export default function MyOrders() {
  const { db } = useStore();
  const me = db.customers.find((c) => c.id === db.sessionCustomerId);
  const orders = me ? db.orders.filter((o) => o.customerId === me.id && o.commercialStatus !== 'Orçamento') : [];

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <Breadcrumbs items={[{ label: 'Minha conta', to: '/minha-conta' }, { label: 'Meus pedidos' }]} />
      <h1 className="text-3xl font-extrabold tracking-tight">Meus pedidos</h1>
      {!me ? (
        <Card className="mt-6"><EmptyState icon={LogIn} title="Entre para ver seus pedidos" description="Use o e-mail do pedido para acessar o acompanhamento." action={<Link to="/login"><Button>Entrar</Button></Link>} /></Card>
      ) : !orders.length ? (
        <Card className="mt-6"><EmptyState icon={ShoppingBag} title="Nenhum pedido por aqui" action={<Link to="/produtos"><Button>Ver produtos</Button></Link>} /></Card>
      ) : (
        <div className="mt-6 space-y-3">
          {orders.map((o) => (
            <Link key={o.id} to={`/meus-pedidos/${o.id}`} className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-100 bg-white p-4 shadow-soft transition hover:shadow-lift">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-royal-50 font-extrabold text-royal-700">#{String(o.number).slice(-2)}</span>
              <div className="min-w-0 flex-1">
                <p className="font-bold">Pedido #{o.number}</p>
                <p className="truncate text-sm text-ink-soft">{o.items.map((i) => i.productName).join(', ')}</p>
                <p className="text-xs text-ink-muted">{fmtDate(o.createdAt)} · previsão {fmtDate(o.dueDate)}</p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <StatusBadge status={o.commercialStatus} />
                <StatusBadge status={o.productionStatus} />
              </div>
              <p className="w-28 text-right text-lg font-extrabold">{money(o.total)}</p>
              <ChevronRight className="h-5 w-5 text-ink-muted" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
