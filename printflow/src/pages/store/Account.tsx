import { Link, Navigate } from 'react-router-dom';
import { LogOut, Mail, MapPin, Package, Phone, ShoppingBag, Wallet } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { Avatar, Breadcrumbs, Button, Card, StatCard } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { fmtDate, money } from '../../lib/format';

export default function Account() {
  const { db, api } = useStore();
  const me = db.customers.find((c) => c.id === db.sessionCustomerId);
  if (!me) return <Navigate to="/login" replace />;
  const orders = db.orders.filter((o) => o.customerId === me.id && o.commercialStatus !== 'Orçamento');
  const spent = orders.filter((o) => o.commercialStatus === 'Pago').reduce((a, o) => a + o.total, 0);
  const open = orders.filter((o) => o.productionStatus !== 'Concluído' && o.commercialStatus !== 'Cancelado').length;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <Breadcrumbs items={[{ label: 'Minha conta' }]} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar name={me.name} className="h-14 w-14 text-lg" />
          <div>
            <h1 className="text-2xl font-extrabold">Olá, {me.name.split(' ')[0]}!</h1>
            <p className="text-sm text-ink-soft">Cliente desde {fmtDate(me.createdAt)}</p>
          </div>
        </div>
        <Button variant="outline" icon={LogOut} onClick={() => api.logoutCustomer()}>Sair</Button>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Pedidos" value={String(orders.length)} icon={ShoppingBag} color="royal" />
        <StatCard label="Em andamento" value={String(open)} icon={Package} color="tangerine" />
        <StatCard label="Total investido" value={money(spent)} icon={Wallet} color="grape" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-extrabold">Últimos pedidos</h2>
            <Link to="/meus-pedidos" className="text-sm font-semibold text-royal-600">Ver todos</Link>
          </div>
          {orders.length ? (
            <ul className="divide-y divide-slate-100">
              {orders.slice(0, 5).map((o) => (
                <li key={o.id}>
                  <Link to={`/meus-pedidos/${o.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-royal-600">
                    <span>
                      <b>#{o.number}</b> <span className="text-sm text-ink-soft">· {o.items.map((i) => i.productName).join(', ')}</span>
                      <span className="block text-xs text-ink-muted">{fmtDate(o.createdAt)}</span>
                    </span>
                    <span className="text-right"><StatusBadge status={o.productionStatus} /><span className="mt-1 block text-sm font-bold">{money(o.total)}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-ink-soft">Você ainda não fez pedidos. <Link to="/produtos" className="font-semibold text-royal-600">Comece agora</Link></p>
          )}
        </Card>
        <Card>
          <h2 className="mb-4 font-extrabold">Meus dados</h2>
          <ul className="space-y-3 text-sm">
            <li className="flex gap-2"><Mail className="h-4 w-4 text-ink-muted" /> {me.email}</li>
            <li className="flex gap-2"><Phone className="h-4 w-4 text-ink-muted" /> {me.phone}</li>
            <li className="flex gap-2"><MapPin className="h-4 w-4 text-ink-muted" /> {me.address ? `${me.address.street}, ${me.address.number} — ${me.address.city}` : me.city}</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
