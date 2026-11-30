import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Download, LogOut, Mail, MapPin, Package, Phone, Receipt, Save, ShoppingBag, Wallet } from 'lucide-react';
import { effectiveStatus, useStore } from '../../store/StoreContext';
import { Avatar, Breadcrumbs, Button, Card, Field, Input, StatCard, Tabs } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toast';
import { fmtDate, maskCep, maskPhone, money, onlyDigits, paymentLabel } from '../../lib/format';

export default function Account() {
  const { db, api } = useStore();
  const toast = useToast();
  const me = db.customers.find((c) => c.id === db.sessionCustomerId);
  const [tab, setTab] = useState<'resumo' | 'pagamentos' | 'dados'>('resumo');
  const [form, setForm] = useState(() => ({ name: me?.name ?? '', phone: me?.phone ?? '', email: me?.email ?? '', document: me?.document ?? '', city: me?.city ?? '', cep: me?.address?.cep ?? '', street: me?.address?.street ?? '', number: me?.address?.number ?? '', district: me?.address?.district ?? '' }));
  if (!me) return <Navigate to="/login" replace />;
  const orders = db.orders.filter((o) => o.customerId === me.id && o.commercialStatus !== 'Orçamento');
  const spent = orders.filter((o) => o.commercialStatus === 'Pago').reduce((a, o) => a + o.total, 0);
  const open = orders.filter((o) => o.productionStatus !== 'Concluído' && o.commercialStatus !== 'Cancelado').length;
  const pays = db.receivables.filter((r) => r.customerId === me.id).sort((a, b) => b.dueDate.localeCompare(a.dueDate));

  const save = () => {
    if (form.name.trim().length < 3) return toast.error('Informe seu nome');
    if (!/^\S+@\S+\.\S+$/.test(form.email)) return toast.error('E-mail inválido');
    if (onlyDigits(form.phone).length < 10) return toast.error('Telefone inválido');
    api.updateProfile({ name: form.name.trim(), phone: form.phone, email: form.email.trim(), document: form.document, city: form.city, address: form.street ? { cep: form.cep, street: form.street, number: form.number, district: form.district, city: form.city } : me.address });
    toast.success('Dados atualizados', 'Serão usados nos próximos pedidos.');
  };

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

      <div className="mt-6"><Tabs value={tab} onChange={setTab} tabs={[{ id: 'resumo', label: 'Resumo' }, { id: 'pagamentos', label: 'Pagamentos', count: pays.length }, { id: 'dados', label: 'Dados cadastrais' }]} /></div>

      {tab === 'resumo' && (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <StatCard label="Pedidos" value={String(orders.length)} icon={ShoppingBag} color="royal" />
            <StatCard label="Em andamento" value={String(open)} icon={Package} color="tangerine" />
            <StatCard label="Total investido" value={money(spent)} icon={Wallet} color="grape" />
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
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
              <Button size="sm" variant="secondary" className="mt-4" onClick={() => setTab('dados')}>Editar dados</Button>
            </Card>
          </div>
        </>
      )}

      {tab === 'pagamentos' && (
        <Card className="mt-6">
          <h2 className="mb-4 font-extrabold">Pagamentos e parcelas</h2>
          {pays.length ? (
            <ul className="divide-y divide-slate-100">
              {pays.map((r) => {
                const o = db.orders.find((x) => x.id === r.orderId);
                const st = effectiveStatus(r);
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                    <Receipt className="h-5 w-5 text-grape-600" />
                    <span className="min-w-0 flex-1">
                      <b>{r.description}</b>
                      <span className="block text-xs text-ink-muted">{paymentLabel[r.paymentMethod]} · vence {fmtDate(r.dueDate)}{r.paidAt && ` · pago em ${fmtDate(r.paidAt)}`}{o && <> · <Link to={`/meus-pedidos/${o.id}`} className="text-royal-600">pedido #{o.number}</Link></>}</span>
                    </span>
                    <StatusBadge status={st} />
                    <b className="w-24 text-right">{money(r.amount)}</b>
                    {r.status === 'Pago' ? (
                      <Button size="sm" variant="outline" icon={Download} onClick={() => toast.info('Comprovante (simulado)', `${r.code} — ${money(r.amount)} — transação ${r.transactionId ?? 'em dinheiro'}`)}>Comprovante</Button>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => toast.info('Link de pagamento (simulado)', `Pix ${db.settings.pixKey} — ${money(r.amount)}`)}>Pagar</Button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-ink-soft">Nenhum pagamento ainda.</p>
          )}
          {/* TODO(gateway de pagamento): link de pagamento real e comprovante emitido pelo gateway. */}
        </Card>
      )}

      {tab === 'dados' && (
        <Card className="mt-6">
          <h2 className="mb-4 font-extrabold">Dados cadastrais</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome completo" required className="sm:col-span-2"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="E-mail" required><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="WhatsApp" required><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: maskPhone(e.target.value) })} /></Field>
            <Field label="CPF ou CNPJ"><Input value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} /></Field>
            <Field label="CEP"><Input value={form.cep} onChange={(e) => setForm({ ...form, cep: maskCep(e.target.value) })} /></Field>
            <Field label="Rua"><Input value={form.street} onChange={(e) => setForm({ ...form, street: e.target.value })} /></Field>
            <Field label="Número"><Input value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} /></Field>
            <Field label="Bairro"><Input value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} /></Field>
            <Field label="Cidade"><Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
          </div>
          <Button className="mt-5" icon={Save} onClick={save}>Salvar dados</Button>
        </Card>
      )}
    </div>
  );
}
