import { useMemo, useState } from 'react';
import { ArrowDownCircle, Ban, CheckCircle2, Pencil, Plus, Search } from 'lucide-react';
import type { FinanceStatus, PaymentMethod, Receivable } from '../../types';
import { effectiveStatus, useStore } from '../../store/StoreContext';
import { Button, Card, ConfirmDialog, EmptyState, Field, IconButton, Input, Modal, PageHeader, Select, Table, Tabs } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { OrderDrawer } from '../../components/admin/OrderDrawer';
import { useToast } from '../../components/Toast';
import { addDays, fmtDate, isoDate, money, paymentLabel, today } from '../../lib/format';

type Draft = { id?: string; customerName: string; description: string; amount: number; dueDate: string; paymentMethod: PaymentMethod; customerId?: string };

export default function Receivables() {
  const { db, api } = useStore();
  const toast = useToast();
  const [tab, setTab] = useState<'todos' | FinanceStatus>('todos');
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<Record<string, string>>({});
  const [pay, setPay] = useState<Receivable | null>(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('pix');
  const [txId, setTxId] = useState('');
  const [cancel, setCancel] = useState<Receivable | null>(null);
  const [order, setOrder] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      db.receivables
        .map((r) => ({ r, st: effectiveStatus(r) }))
        .filter(({ st }) => tab === 'todos' || st === tab)
        .filter(({ r }) => !q || `${r.code} ${r.customerName} ${r.description}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => a.r.dueDate.localeCompare(b.r.dueDate)),
    [db.receivables, tab, q],
  );
  const count = (s: FinanceStatus) => db.receivables.filter((r) => effectiveStatus(r) === s).length;
  const sum = (s: FinanceStatus) => db.receivables.filter((r) => effectiveStatus(r) === s).reduce((a, r) => a + r.amount, 0);

  const save = () => {
    if (!draft) return;
    const e: Record<string, string> = {};
    if (draft.customerName.trim().length < 2) e.customerName = 'Informe o cliente.';
    if (!draft.description.trim()) e.description = 'Informe a descrição.';
    if (!(draft.amount > 0)) e.amount = 'Valor deve ser maior que zero.';
    if (!draft.dueDate) e.dueDate = 'Informe o vencimento.';
    setErr(e);
    if (Object.keys(e).length) return;
    api.saveReceivable(draft);
    toast.success(draft.id ? 'Lançamento atualizado' : 'Conta a receber criada');
    setDraft(null);
  };

  return (
    <div>
      <PageHeader
        title="Contas a receber"
        subtitle="Todo pedido gera automaticamente um recebimento vinculado."
        crumbs={[{ label: 'Financeiro', to: '/admin/financeiro' }, { label: 'Contas a receber' }]}
        actions={<Button icon={Plus} onClick={() => { setErr({}); setDraft({ customerName: '', description: '', amount: 0, dueDate: isoDate(addDays(today(), 7)), paymentMethod: 'pix' }); }}>Novo recebimento</Button>}
      />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Card className="border-l-4 border-l-amber-400"><p className="text-xs text-ink-muted">Pendente</p><p className="text-xl font-extrabold">{money(sum('Pendente'))}</p></Card>
        <Card className="border-l-4 border-l-rose-500"><p className="text-xs text-ink-muted">Atrasado</p><p className="text-xl font-extrabold text-rose-600">{money(sum('Atrasado'))}</p></Card>
        <Card className="border-l-4 border-l-emerald-500"><p className="text-xs text-ink-muted">Recebido</p><p className="text-xl font-extrabold text-emerald-600">{money(sum('Pago'))}</p></Card>
      </div>
      <Card>
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'todos', label: 'Todos', count: db.receivables.length }, ...(['Pendente', 'Atrasado', 'Pago', 'Cancelado', 'Reembolsado'] as FinanceStatus[]).map((s) => ({ id: s, label: s, count: count(s) }))]} />
          <label className="relative lg:ml-auto lg:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" className="pl-9" />
          </label>
        </div>
        <Table head={<><th>Lançamento</th><th>Pedido</th><th>Cliente</th><th>Valor</th><th>Vencimento</th><th>Forma</th><th>Status</th><th>Pagamento</th><th className="text-right">Ações</th></>} empty={!rows.length && <EmptyState icon={ArrowDownCircle} title="Nenhum recebimento" />}>
          {rows.map(({ r, st }) => {
            const o = db.orders.find((x) => x.id === r.orderId);
            return (
              <tr key={r.id}>
                <td><p className="font-bold">{r.code}{r.installment && r.installment.of > 1 && <span className="ml-1.5 rounded bg-royal-50 px-1.5 text-[10px] text-royal-700">{r.installment.n}/{r.installment.of}</span>}</p><p className="max-w-[180px] truncate text-xs text-ink-muted">{r.description}</p>{r.gross !== undefined && <p className="text-[10px] text-ink-muted">Bruto {money(r.gross)}{r.discount ? ` · desc. ${money(r.discount)}` : ''}{r.freight ? ` · frete ${money(r.freight)}` : ''}</p>}</td>
                <td>{o ? <button onClick={() => setOrder(o.id)} className="font-semibold text-royal-600 hover:underline">#{o.number}</button> : <span className="text-ink-muted">—</span>}</td>
                <td className="max-w-[160px] truncate">{r.customerName}</td>
                <td><p className="font-semibold">{money(r.amount)}</p>{!!r.fee && <p className="text-[10px] text-magenta-600">taxa {money(r.fee)}</p>}{r.transactionId && <p className="font-mono text-[10px] text-ink-muted">{r.transactionId}</p>}</td>
                <td className={st === 'Atrasado' ? 'font-semibold text-rose-600' : 'text-ink-soft'}>{fmtDate(r.dueDate)}</td>
                <td className="text-ink-soft">{paymentLabel[r.paymentMethod]}</td>
                <td><StatusBadge status={st} /></td>
                <td className="text-ink-soft">{r.paidAt ? fmtDate(r.paidAt) : '—'}</td>
                <td>
                  <div className="flex justify-end gap-1">
                    {(st === 'Pendente' || st === 'Atrasado') && (
                      <>
                        <Button size="sm" variant="success" icon={CheckCircle2} onClick={() => { setPayMethod(r.paymentMethod); setPay(r); }}>Marcar pago</Button>
                        <IconButton icon={Pencil} label="Editar" onClick={() => { setErr({}); setDraft({ ...r }); }} />
                        <IconButton icon={Ban} label="Cancelar" className="hover:text-rose-600" onClick={() => setCancel(r)} />
                      </>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </Table>
      </Card>

      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft?.id ? 'Editar recebimento' : 'Novo recebimento'} footer={<><Button variant="outline" onClick={() => setDraft(null)}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
        {draft && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Cliente" required error={err.customerName} className="sm:col-span-2">
              <Input list="cust-list" value={draft.customerName} onChange={(e) => { const c = db.customers.find((x) => x.name === e.target.value); setDraft({ ...draft, customerName: e.target.value, customerId: c?.id }); }} invalid={!!err.customerName} />
              <datalist id="cust-list">{db.customers.map((c) => <option key={c.id} value={c.name} />)}</datalist>
            </Field>
            <Field label="Descrição" required error={err.description} className="sm:col-span-2"><Input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} invalid={!!err.description} /></Field>
            <Field label="Valor (R$)" required error={err.amount}><Input type="number" step="0.01" value={draft.amount || ''} onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })} invalid={!!err.amount} /></Field>
            <Field label="Vencimento" required error={err.dueDate}><Input type="date" value={draft.dueDate} onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })} /></Field>
            <Field label="Forma de pagamento"><Select value={draft.paymentMethod} onChange={(e) => setDraft({ ...draft, paymentMethod: e.target.value as PaymentMethod })}>{Object.entries(paymentLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          </div>
        )}
      </Modal>

      <Modal open={!!pay} onClose={() => setPay(null)} size="sm" title="Confirmar recebimento" subtitle={pay ? `${pay.code} · ${money(pay.amount)}` : ''} footer={<><Button variant="outline" onClick={() => setPay(null)}>Voltar</Button><Button variant="success" icon={CheckCircle2} onClick={() => { if (pay) { api.markReceivablePaid(pay.id, payMethod, txId.trim() || undefined); setTxId(''); toast.success('Recebimento confirmado', pay.orderId ? 'Pedido marcado como Pago.' : 'Entrada lançada no caixa.'); } setPay(null); }}>Confirmar</Button></>}>
        <Field label="Recebido via"><Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>{Object.entries(paymentLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="ID da transação" hint="Opcional — gerado automaticamente se vazio" className="mt-3"><Input value={txId} onChange={(e) => setTxId(e.target.value)} placeholder="Ex.: E1234…" /></Field>
        {payMethod === 'cartao' && pay && <p className="mt-3 rounded-xl bg-magenta-50 p-3 text-xs text-magenta-600">Taxa da operadora ({db.settings.cardFeePct}%) de {money(Math.round(pay.amount * db.settings.cardFeePct) / 100)} será registrada separadamente como despesa financeira.</p>}
        {pay?.orderId && <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">O pedido vinculado terá o status comercial alterado para <b>Pago</b>.</p>}
      </Modal>

      <ConfirmDialog open={!!cancel} onClose={() => setCancel(null)} title="Cancelar recebimento?" message={<>O lançamento <b>{cancel?.code}</b> será cancelado. O pedido vinculado não é alterado.</>} confirmLabel="Cancelar lançamento" onConfirm={() => { if (cancel) { api.setReceivableStatus(cancel.id, 'Cancelado'); toast.success('Recebimento cancelado'); } }} />
      <OrderDrawer orderId={order} onClose={() => setOrder(null)} />
    </div>
  );
}
