import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, MapPin, MessageCircle, Phone, Plus, Save, Search, Users } from 'lucide-react';
import type { Customer } from '../../types';
import { effectiveStatus, useStore } from '../../store/StoreContext';
import { Avatar, Button, Card, Drawer, EmptyState, Field, Input, Modal, PageHeader, Select, Table, Textarea } from '../../components/ui';
import { ChannelBadge, StatusBadge } from '../../components/StatusBadge';
import { OrderDrawer } from '../../components/admin/OrderDrawer';
import { useToast } from '../../components/Toast';
import { isSale } from '../../lib/finance';
import { fmtDate, maskPhone, money, onlyDigits, uid } from '../../lib/format';

const blank = (): Customer => ({ id: '', name: '', phone: '', email: '', city: '', origin: 'site', notes: '', createdAt: new Date().toISOString() });

export default function Customers() {
  const { db, api } = useStore();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [origin, setOrigin] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [edit, setEdit] = useState<Customer | null>(null);
  const [notes, setNotes] = useState('');
  const [order, setOrder] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const rows = useMemo(() => {
    const t = q.toLowerCase();
    return db.customers
      .filter((c) => !origin || c.origin === origin)
      .filter((c) => !t || `${c.name} ${c.email} ${c.phone} ${c.city}`.toLowerCase().includes(t))
      .map((c) => {
        const orders = db.orders.filter((o) => o.customerId === c.id && isSale(o));
        const last = [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
        return { c, count: orders.length, spent: orders.filter((o) => o.commercialStatus === 'Pago').reduce((a, o) => a + o.total, 0), last };
      })
      .sort((a, b) => b.spent - a.spent);
  }, [db.customers, db.orders, q, origin]);

  const selected = db.customers.find((c) => c.id === sel);
  const selOrders = selected ? db.orders.filter((o) => o.customerId === selected.id) : [];
  const selRecs = selected ? db.receivables.filter((r) => r.customerId === selected.id) : [];
  const conv = selected ? db.conversations.find((c) => c.customerId === selected.id) : undefined;

  const save = () => {
    if (!edit) return;
    const e: Record<string, string> = {};
    if (edit.name.trim().length < 2) e.name = 'Informe o nome.';
    if (onlyDigits(edit.phone).length < 10) e.phone = 'Telefone inválido.';
    if (edit.email && !/^\S+@\S+\.\S+$/.test(edit.email)) e.email = 'E-mail inválido.';
    setErrors(e);
    if (Object.keys(e).length) return;
    api.saveCustomer({ ...edit, id: edit.id || uid('c') });
    toast.success(edit.id ? 'Cliente atualizado' : 'Cliente cadastrado');
    setEdit(null);
  };

  return (
    <div>
      <PageHeader title="Clientes" subtitle={`${db.customers.length} clientes cadastrados`} crumbs={[{ label: 'Clientes' }]} actions={<Button icon={Plus} onClick={() => { setErrors({}); setEdit(blank()); }}>Novo cliente</Button>} />
      <Card>
        <div className="mb-4 flex flex-col gap-2 sm:flex-row">
          <label className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome, e-mail, telefone ou cidade" className="pl-9" />
          </label>
          <Select value={origin} onChange={(e) => setOrigin(e.target.value)} className="sm:w-48" aria-label="Origem">
            <option value="">Todas as origens</option>
            <option value="site">Site</option>
            <option value="whatsapp">WhatsApp</option>
          </Select>
        </div>
        <Table head={<><th>Cliente</th><th>Telefone</th><th>Cidade</th><th>Origem</th><th>Pedidos</th><th>Total gasto</th><th>Último pedido</th></>} empty={!rows.length && <EmptyState icon={Users} title="Nenhum cliente encontrado" />}>
          {rows.map(({ c, count, spent, last }) => (
            <tr key={c.id} className="cursor-pointer" onClick={() => { setSel(c.id); setNotes(c.notes); }}>
              <td>
                <div className="flex items-center gap-3">
                  <Avatar name={c.name} />
                  <div className="min-w-0"><p className="truncate font-semibold">{c.name}</p><p className="truncate text-xs text-ink-muted">{c.email || '—'}</p></div>
                </div>
              </td>
              <td className="whitespace-nowrap text-ink-soft">{c.phone}</td>
              <td className="text-ink-soft">{c.city}</td>
              <td><ChannelBadge channel={c.origin} /></td>
              <td className="font-semibold">{count}</td>
              <td className="font-semibold">{money(spent)}</td>
              <td className="text-ink-soft">{last ? `#${last.number} · ${fmtDate(last.createdAt)}` : '—'}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <Drawer
        open={!!selected}
        onClose={() => setSel(null)}
        title={selected?.name ?? ''}
        subtitle={selected?.company}
        footer={selected && <Button variant="outline" onClick={() => { setErrors({}); setEdit(selected); }}>Editar cadastro</Button>}
      >
        {selected && (
          <div className="space-y-5">
            <Card className="grid gap-3 p-4 text-sm sm:grid-cols-2">
              <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-ink-muted" /> {selected.phone}</p>
              <p className="flex items-center gap-2"><Mail className="h-4 w-4 text-ink-muted" /> {selected.email || '—'}</p>
              <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-ink-muted" /> {selected.city}</p>
              <p className="flex items-center gap-2">Origem: <ChannelBadge channel={selected.origin} /></p>
              {conv && <Link to={`/admin/whatsapp?c=${conv.id}`} className="flex items-center gap-2 font-semibold text-emerald-600"><MessageCircle className="h-4 w-4" /> Abrir conversa no WhatsApp</Link>}
            </Card>
            <Card className="p-4">
              <p className="mb-2 text-sm font-bold">Histórico de pedidos</p>
              {selOrders.length ? (
                <ul className="divide-y divide-slate-100">
                  {selOrders.map((o) => (
                    <li key={o.id}>
                      <button onClick={() => setOrder(o.id)} className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm hover:text-royal-600">
                        <span><b>#{o.number}</b> <span className="text-xs text-ink-muted">{fmtDate(o.createdAt)} · {o.items.map((i) => i.productName).join(', ')}</span></span>
                        <span className="flex items-center gap-2"><StatusBadge status={o.commercialStatus} /> <b>{money(o.total)}</b></span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-ink-soft">Nenhum pedido.</p>}
            </Card>
            <Card className="p-4">
              <p className="mb-2 text-sm font-bold">Histórico financeiro</p>
              {selRecs.length ? (
                <ul className="divide-y divide-slate-100">
                  {selRecs.map((r) => (
                    <li key={r.id} className="flex items-center justify-between py-2 text-sm">
                      <span>{r.code} · {r.description}<span className="block text-xs text-ink-muted">vence {fmtDate(r.dueDate)}{r.paidAt && ` · pago ${fmtDate(r.paidAt)}`}</span></span>
                      <span className="flex items-center gap-2"><StatusBadge status={effectiveStatus(r)} /> <b>{money(r.amount)}</b></span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-ink-soft">Sem lançamentos.</p>}
            </Card>
            <Card className="p-4">
              <p className="mb-2 text-sm font-bold">Observações</p>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
              <Button size="sm" variant="secondary" icon={Save} className="mt-2" onClick={() => { api.saveCustomer({ ...selected, notes }); toast.success('Observações salvas'); }}>Salvar</Button>
            </Card>
          </div>
        )}
      </Drawer>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Editar cliente' : 'Novo cliente'} footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
        {edit && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome" required error={errors.name} className="sm:col-span-2"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} invalid={!!errors.name} /></Field>
            <Field label="Telefone" required error={errors.phone}><Input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: maskPhone(e.target.value) })} invalid={!!errors.phone} /></Field>
            <Field label="E-mail" error={errors.email}><Input value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} invalid={!!errors.email} /></Field>
            <Field label="Cidade"><Input value={edit.city} onChange={(e) => setEdit({ ...edit, city: e.target.value })} /></Field>
            <Field label="Origem"><Select value={edit.origin} onChange={(e) => setEdit({ ...edit, origin: e.target.value as Customer['origin'] })}><option value="site">Site</option><option value="whatsapp">WhatsApp</option></Select></Field>
            <Field label="Empresa" className="sm:col-span-2"><Input value={edit.company ?? ''} onChange={(e) => setEdit({ ...edit, company: e.target.value })} /></Field>
            <Field label="Observações" className="sm:col-span-2"><Textarea value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
      <OrderDrawer orderId={order} onClose={() => setOrder(null)} />
    </div>
  );
}
