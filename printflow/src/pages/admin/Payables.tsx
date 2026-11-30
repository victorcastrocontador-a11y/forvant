import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpCircle, CheckCircle2, FileCheck2, Paperclip, Pencil, Plus, Repeat, Search, Trash2, Upload } from 'lucide-react';
import type { ExpenseCategory, FinanceStatus, Payable, Recurrence } from '../../types';
import { attempt, effectiveStatus, useStore } from '../../store/StoreContext';
import { Button, Card, ConfirmDialog, EmptyState, Field, IconButton, Input, Modal, PageHeader, Select, Table, Tabs, Tooltip } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toast';
import { addDays, fmtDate, isoDate, money, today } from '../../lib/format';

const EXPENSE_CATEGORIES: ExpenseCategory[] = ['Papel e materiais', 'Acabamentos', 'Produção', 'Frete', 'Energia', 'Manutenção', 'Marketing', 'Sistemas', 'Salários e pró-labore', 'Taxas de pagamento', 'Outros'];
const RECURRENCES: Recurrence[] = ['Única', 'Semanal', 'Mensal', 'Anual'];

type Draft = Pick<Payable, 'supplier' | 'category' | 'description' | 'amount' | 'dueDate' | 'recurrence'> & { id?: string; orderId?: string; receipt?: string; costCenter?: string; notes?: string };

export default function Payables() {
  const { db, api } = useStore();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<'todos' | FinanceStatus>('todos');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<Record<string, string>>({});
  const [pay, setPay] = useState<Payable | null>(null);
  const [receipt, setReceipt] = useState('');
  const [payAccount, setPayAccount] = useState('1.1.1.02');
  const [del, setDel] = useState<Payable | null>(null);

  const newDraft = (): Draft => ({ supplier: '', category: 'Papel e materiais', description: '', amount: 0, dueDate: isoDate(addDays(today(), 7)), recurrence: 'Única' });

  useEffect(() => {
    if (params.get('novo')) {
      setDraft(newDraft());
      setParams({}, { replace: true });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(
    () =>
      db.payables
        .map((p) => ({ p, st: effectiveStatus(p) }))
        .filter(({ st }) => tab === 'todos' || st === tab)
        .filter(({ p }) => !cat || p.category === cat)
        .filter(({ p }) => !q || `${p.code} ${p.supplier} ${p.description}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => a.p.dueDate.localeCompare(b.p.dueDate)),
    [db.payables, tab, cat, q],
  );
  const count = (s: FinanceStatus) => db.payables.filter((p) => effectiveStatus(p) === s).length;
  const sum = (s: FinanceStatus) => db.payables.filter((p) => effectiveStatus(p) === s).reduce((a, p) => a + p.amount, 0);

  const save = () => {
    if (!draft) return;
    const e: Record<string, string> = {};
    if (draft.supplier.trim().length < 2) e.supplier = 'Informe o fornecedor.';
    if (!draft.description.trim()) e.description = 'Informe a descrição.';
    if (!(draft.amount > 0)) e.amount = 'Valor deve ser maior que zero.';
    if (!draft.dueDate) e.dueDate = 'Informe o vencimento.';
    setErr(e);
    if (Object.keys(e).length) return;
    api.savePayable({ ...draft, orderId: draft.orderId || undefined });
    toast.success(draft.id ? 'Conta atualizada' : 'Conta a pagar lançada');
    setDraft(null);
  };

  return (
    <div>
      <PageHeader
        title="Contas a pagar"
        subtitle="Despesas da gráfica, com recorrência, comprovantes e vínculo a pedidos."
        crumbs={[{ label: 'Financeiro', to: '/admin/financeiro' }, { label: 'Contas a pagar' }]}
        actions={<Button icon={Plus} onClick={() => { setErr({}); setDraft(newDraft()); }}>Nova despesa</Button>}
      />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Card className="border-l-4 border-l-amber-400"><p className="text-xs text-ink-muted">A pagar</p><p className="text-xl font-extrabold">{money(sum('Pendente'))}</p></Card>
        <Card className="border-l-4 border-l-rose-500"><p className="text-xs text-ink-muted">Vencido</p><p className="text-xl font-extrabold text-rose-600">{money(sum('Atrasado'))}</p></Card>
        <Card className="border-l-4 border-l-emerald-500"><p className="text-xs text-ink-muted">Pago</p><p className="text-xl font-extrabold text-emerald-600">{money(sum('Pago'))}</p></Card>
      </div>
      <Card>
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'todos', label: 'Todos', count: db.payables.length }, ...(['Pendente', 'Atrasado', 'Pago', 'Cancelado'] as FinanceStatus[]).map((s) => ({ id: s, label: s, count: count(s) }))]} />
          <div className="flex gap-2 lg:ml-auto">
            <Select value={cat} onChange={(e) => setCat(e.target.value)} className="w-48" aria-label="Categoria">
              <option value="">Todas categorias</option>
              {EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </Select>
            <label className="relative w-56">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" className="pl-9" />
            </label>
          </div>
        </div>
        <Table head={<><th>Fornecedor</th><th>Categoria</th><th>Descrição</th><th>Valor</th><th>Vencimento</th><th>Recorrência</th><th>Status</th><th>Comprov.</th><th className="text-right">Ações</th></>} empty={!rows.length && <EmptyState icon={ArrowUpCircle} title="Nenhuma conta a pagar" description="Lance despesas para acompanhar o fluxo de caixa." />}>
          {rows.map(({ p, st }) => {
            const o = p.orderId ? db.orders.find((x) => x.id === p.orderId) : undefined;
            return (
              <tr key={p.id}>
                <td><p className="font-semibold">{p.supplier}</p><p className="text-xs text-ink-muted">{p.code}{p.costCenter && ` · ${p.costCenter}`}</p>{p.notes && <p className="max-w-[180px] truncate text-[10px] text-ink-muted" title={p.notes}>{p.notes}</p>}</td>
                <td><span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs">{p.category}</span></td>
                <td className="max-w-[200px]"><p className="truncate text-ink-soft">{p.description}</p>{o && <p className="text-xs text-royal-600">Pedido #{o.number}</p>}</td>
                <td className="font-semibold">{money(p.amount)}</td>
                <td className={st === 'Atrasado' ? 'font-semibold text-rose-600' : 'text-ink-soft'}>{fmtDate(p.dueDate)}</td>
                <td className="text-ink-soft">{p.recurrence !== 'Única' ? <span className="flex items-center gap-1"><Repeat className="h-3.5 w-3.5" />{p.recurrence}</span> : 'Única'}</td>
                <td><StatusBadge status={st} /></td>
                <td>{p.receipt ? <Tooltip label={p.receipt}><button onClick={() => toast.info('Comprovante (simulado)', p.receipt)} className="text-emerald-600"><FileCheck2 className="h-4 w-4" /></button></Tooltip> : <span className="text-ink-muted">—</span>}</td>
                <td>
                  <div className="flex justify-end gap-1">
                    {(st === 'Pendente' || st === 'Atrasado') && <Button size="sm" variant="success" icon={CheckCircle2} onClick={() => { setReceipt(''); setPay(p); }}>Pagar</Button>}
                    {p.status !== 'Pago' && <IconButton icon={Pencil} label="Editar" onClick={() => { setErr({}); setDraft({ ...p }); }} />}
                    <IconButton icon={Trash2} label="Excluir" className="hover:text-rose-600" onClick={() => setDel(p)} />
                  </div>
                </td>
              </tr>
            );
          })}
        </Table>
      </Card>

      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft?.id ? 'Editar despesa' : 'Nova despesa'} footer={<><Button variant="outline" onClick={() => setDraft(null)}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
        {draft && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Fornecedor" required error={err.supplier}><Input value={draft.supplier} onChange={(e) => setDraft({ ...draft, supplier: e.target.value })} invalid={!!err.supplier} /></Field>
            <Field label="Categoria" required><Select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as ExpenseCategory })}>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label="Descrição" required error={err.description} className="sm:col-span-2"><Input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} invalid={!!err.description} /></Field>
            <Field label="Valor (R$)" required error={err.amount}><Input type="number" step="0.01" value={draft.amount || ''} onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })} invalid={!!err.amount} /></Field>
            <Field label="Vencimento" required error={err.dueDate}><Input type="date" value={draft.dueDate} onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })} /></Field>
            <Field label="Recorrência"><Select value={draft.recurrence} onChange={(e) => setDraft({ ...draft, recurrence: e.target.value as Recurrence })}>{RECURRENCES.map((r) => <option key={r}>{r}</option>)}</Select></Field>
            <Field label="Centro de custo">
              <Select value={draft.costCenter ?? ''} onChange={(e) => setDraft({ ...draft, costCenter: e.target.value || undefined })}>
                <option value="">Nenhum</option>
                {db.settings.costCenters.map((c) => <option key={c}>{c}</option>)}
              </Select>
            </Field>
            <Field label="Vincular a pedido" hint="Opcional — custo direto de um pedido">
              <Select value={draft.orderId ?? ''} onChange={(e) => setDraft({ ...draft, orderId: e.target.value })}>
                <option value="">Nenhum</option>
                {db.orders.filter((o) => o.commercialStatus !== 'Orçamento').map((o) => <option key={o.id} value={o.id}>#{o.number} — {o.customerName}</option>)}
              </Select>
            </Field>
            <Field label="Observações" className="sm:col-span-2"><Input value={draft.notes ?? ''} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></Field>
            <Field label="Comprovante / nota" className="sm:col-span-2">
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border-2 border-dashed border-slate-200 p-3 text-sm hover:border-royal-300">
                <Paperclip className="h-4 w-4 text-royal-600" /> {draft.receipt ?? 'Anexar arquivo (simulado)'}
                <input type="file" className="sr-only" onChange={(e) => setDraft({ ...draft, receipt: e.target.files?.[0]?.name })} />
              </label>
            </Field>
          </div>
        )}
      </Modal>

      <Modal open={!!pay} onClose={() => setPay(null)} size="sm" title="Registrar pagamento" subtitle={pay ? `${pay.supplier} · ${money(pay.amount)}` : ''} footer={<><Button variant="outline" onClick={() => setPay(null)}>Voltar</Button><Button variant="success" icon={CheckCircle2} onClick={() => { if (pay) { api.markPayablePaid(pay.id, receipt || undefined, payAccount); toast.success('Pagamento registrado', pay.recurrence !== 'Única' ? 'Próxima parcela gerada automaticamente.' : 'Saída lançada no caixa.'); } setPay(null); }}>Confirmar pagamento</Button></>}>
        <Field label="Pago com" className="mb-3">
          <Select value={payAccount} onChange={(e) => setPayAccount(e.target.value)}>
            <option value="1.1.1.02">Banco conta movimento</option>
            <option value="1.1.1.01">Caixa (dinheiro)</option>
          </Select>
        </Field>
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-slate-200 p-4 text-sm hover:border-royal-300">
          {receipt ? <FileCheck2 className="h-5 w-5 text-emerald-600" /> : <Upload className="h-5 w-5 text-royal-600" />}
          {receipt || 'Anexar comprovante (opcional, simulado)'}
          <input type="file" className="sr-only" onChange={(e) => setReceipt(e.target.files?.[0]?.name ?? '')} />
        </label>
        {pay?.recurrence !== 'Única' && <p className="mt-3 text-xs text-ink-soft">Conta recorrente ({pay?.recurrence}): a próxima será criada automaticamente.</p>}
      </Modal>

      <ConfirmDialog open={!!del} onClose={() => setDel(null)} title="Excluir despesa?" message={<>A conta <b>{del?.code} — {del?.supplier}</b> será removida e a provisão contábil será <b>estornada</b> (o lançamento original é mantido). Contas já pagas não podem ser excluídas.</>} confirmLabel="Excluir" onConfirm={() => { if (del && attempt(() => api.deletePayable(del.id), (m) => toast.error('Não foi possível excluir', m))) toast.success('Despesa excluída', 'Provisão estornada na contabilidade.'); }} />
    </div>
  );
}
