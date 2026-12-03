import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Factory, FileText, MessageCircle, Pencil, Send, ShoppingBag, XCircle } from 'lucide-react';
import type { PaymentMethod } from '../../types';
import { attempt, OFFSET_PERM, OP_PERM, useCurrentUser, useStore } from '../../store/StoreContext';
import { Button, Drawer, Field, Select, Textarea } from '../ui';
import { StatusBadge } from '../StatusBadge';
import { useToast } from '../Toast';
import { OffsetQuoteModal } from './OffsetQuoteModal';
import { OpCreateModal } from './OpCreateModal';
import { OrderDrawer } from './OrderDrawer';
import { clientSummary, currentRev } from '../../lib/offsetQuote';
import { pv } from '../../lib/production';
import { cls, fmtDate, fmtDateTime, money, paymentLabel } from '../../lib/format';

/** Ficha do orçamento Offset: revisões, memória de cálculo, envio, aprovação, conversão e OP. */
export function OffsetQuotePanel({ quoteId, onClose, showConversationLink = false }: { quoteId: string | null; onClose: () => void; showConversationLink?: boolean }) {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const q = db.offsetQuotes.find((x) => x.id === quoteId);
  const [edit, setEdit] = useState(false);
  const [mode, setMode] = useState<null | 'approve' | 'refuse' | 'convert'>(null);
  const [note, setNote] = useState('');
  const [pay, setPay] = useState<PaymentMethod>('boleto');
  const [reqId, setReqId] = useState('');
  const [busy, setBusy] = useState(false);
  const [opOpen, setOpOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState<string | null>(null);

  useEffect(() => {
    setMode(null);
    setNote('');
    setReqId(`req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
  }, [quoteId]);

  if (!q) return null;
  const r = currentRev(q);
  const canAct = OFFSET_PERM.quote(user.role);
  const seeCosts = OFFSET_PERM.seeCosts(user.role);
  const mat = db.materials.find((m) => m.id === r.input.materialId);
  const mach = db.machines.find((m) => m.id === r.input.machineId);
  const order = db.orders.find((o) => o.id === q.orderId);
  const ops = db.productionOrders.filter((o) => o.orderId === q.orderId && o.status !== 'Cancelada');
  const conv = db.conversations.find((c) => c.id === q.conversationId);
  const run = (fn: () => void, ok: string, detail?: string) => {
    if (attempt(fn, (m) => toast.error('Não foi possível concluir', m))) {
      toast.success(ok, detail);
      setMode(null);
      setNote('');
    }
  };
  const convert = () => {
    setBusy(true);
    setTimeout(() => {
      let num = 0;
      run(() => (num = api.convertOffsetQuote(q.id, pay, reqId).number), 'Pedido criado', 'Conta a receber gerada e vinculada à conversa.');
      if (num) toast.info(`Pedido ${pv(num)}`, 'Próximo passo: gerar a OP Offset.');
      setBusy(false);
    }, 300);
  };
  const dl = (l: string, v: string) => <div className="flex justify-between gap-3 py-1"><dt className="text-ink-soft">{l}</dt><dd className="text-right font-medium">{v}</dd></div>;

  return (
    <>
      <Drawer
        open={!!q && !edit && !opOpen && !orderOpen}
        onClose={onClose}
        title={q.number}
        subtitle={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={q.status} /> {q.customerName} · rev. {r.rev}</span>}
        footer={
          canAct && (
            <>
              {['Rascunho', 'Enviado', 'Aprovado', 'Recusado'].includes(q.status) && <Button variant="outline" icon={Pencil} onClick={() => setEdit(true)}>Revisar</Button>}
              {['Rascunho', 'Enviado', 'Aprovado'].includes(q.status) && <Button variant="outline" icon={XCircle} onClick={() => setMode('refuse')}>Recusar</Button>}
              {['Rascunho', 'Enviado'].includes(q.status) && <Button icon={Send} variant={q.status === 'Rascunho' ? 'primary' : 'outline'} onClick={() => run(() => api.sendOffsetQuote(q.id), 'Resumo enviado ao cliente', 'Somente dados comerciais foram enviados.')}>{q.status === 'Enviado' ? 'Reenviar resumo' : 'Enviar resumo pelo WhatsApp'}</Button>}
              {q.status === 'Enviado' && <Button icon={CheckCircle2} onClick={() => { setMode('approve'); setNote('Cliente respondeu "aprovado" no WhatsApp'); }}>Registrar aprovação</Button>}
              {q.status === 'Aprovado' && <Button icon={ShoppingBag} variant="gradient" onClick={() => setMode('convert')}>Converter em pedido</Button>}
              {q.status === 'Convertido' && !ops.length && OP_PERM.create(user.role) && <Button icon={Factory} onClick={() => setOpOpen(true)}>Gerar OP Offset</Button>}
            </>
          )
        }
      >
        {mode && (
          <div className="mb-5 space-y-3 rounded-2xl border border-royal-100 bg-royal-50/50 p-4">
            {mode === 'approve' && (
              <>
                <Field label="Como o cliente aprovou" required><Textarea className="min-h-[60px]" aria-label="Registro da aprovação" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setMode(null)}>Cancelar</Button><Button icon={CheckCircle2} onClick={() => run(() => api.approveOffsetQuote(q.id, note), 'Aprovação registrada', `Revisão ${r.rev}`)}>Confirmar aprovação</Button></div>
              </>
            )}
            {mode === 'refuse' && (
              <>
                <Field label="Motivo da recusa" required><Textarea className="min-h-[60px]" aria-label="Motivo da recusa" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setMode(null)}>Cancelar</Button><Button variant="danger" onClick={() => run(() => api.refuseOffsetQuote(q.id, note), 'Orçamento recusado')}>Confirmar recusa</Button></div>
              </>
            )}
            {mode === 'convert' && (
              <>
                <p className="text-sm">Gera o pedido de <b>{money(r.calc.price)}</b> com a revisão {r.rev} aprovada, a conta a receber e o lançamento contábil da venda.</p>
                <Field label="Forma de pagamento">
                  <Select value={pay} onChange={(e) => setPay(e.target.value as PaymentMethod)} aria-label="Forma de pagamento">
                    {(['boleto', 'pix', 'cartao', 'dinheiro'] as PaymentMethod[]).map((m) => <option key={m} value={m}>{paymentLabel[m]}</option>)}
                  </Select>
                </Field>
                <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setMode(null)}>Cancelar</Button><Button icon={ShoppingBag} loading={busy} onClick={convert}>Confirmar pedido</Button></div>
              </>
            )}
          </div>
        )}

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl bg-white p-4 shadow-soft">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Vínculos</p>
            <dl className="text-sm">
              {dl('Cliente', q.customerName)}
              {dl('Telefone', q.phone)}
              {dl('Atendente', q.attendant)}
              {dl('Validade', fmtDate(q.validUntil))}
            </dl>
            <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
              {conv && showConversationLink && <Link to={`/admin/whatsapp?c=${conv.id}`} className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-emerald-700"><MessageCircle className="h-3.5 w-3.5" /> Conversa</Link>}
              {order && <button onClick={() => setOrderOpen(order.id)} className="inline-flex items-center gap-1 rounded-lg bg-royal-50 px-2 py-1 text-royal-700"><ShoppingBag className="h-3.5 w-3.5" /> {pv(order.number)}</button>}
              {ops.map((o) => <Link key={o.id} to={`/admin/ops/${o.id}`} className="inline-flex items-center gap-1 rounded-lg bg-grape-50 px-2 py-1 text-grape-700"><Factory className="h-3.5 w-3.5" /> {o.number} · {o.status}</Link>)}
            </div>
          </div>
          <div className="rounded-2xl bg-white p-4 shadow-soft">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Dados técnicos (rev. {r.rev})</p>
            <dl className="text-sm">
              {dl('Produto', q.productName)}
              {dl('Quantidade', `${r.input.quantity.toLocaleString('pt-BR')} un`)}
              {dl('Material', mat?.name ?? '—')}
              {dl('Folha / produto', `${r.input.sheetW} x ${r.input.sheetH} · ${r.input.openW} x ${r.input.openH} cm`)}
              {dl('Cores · montagem', `${r.input.colorsFront} x ${r.input.colorsBack} · ${r.input.impositions} p/folha`)}
              {dl('Máquina', mach?.name ?? '—')}
              {dl('Acabamentos', r.input.finishing.join(', ') || '—')}
              {dl('Prazo', `${r.input.productionDays} dias úteis`)}
            </dl>
          </div>
        </section>

        <section className="mt-4 rounded-2xl bg-white p-4 shadow-soft">
          <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-ink-muted"><FileText className="h-3.5 w-3.5" /> Memória de cálculo</p>
          <dl className="grid gap-x-6 text-sm sm:grid-cols-2">
            {dl('Tiragem', `${r.calc.sheets.toLocaleString('pt-BR')} folhas (+${r.calc.spoilageSheets} acerto)`)}
            {dl('Chapas', String(r.calc.plates))}
            {seeCosts && dl('Material', money(r.calc.material))}
            {seeCosts && dl('Chapas (R$)', money(r.calc.platesCost))}
            {seeCosts && dl('Máquina', `${money(r.calc.machine)} (${r.calc.hours} h)`)}
            {seeCosts && dl('Acabamento', money(r.calc.finishing))}
            {seeCosts && dl('Custo estimado', money(r.calc.cost))}
            {seeCosts && dl('Margem', `${r.input.marginPct}% · ${money(r.calc.marginValue)}`)}
            {dl('Preço final', money(r.calc.price))}
            {dl('Unitário', `R$ ${r.calc.unitPrice.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`)}
          </dl>
          {!seeCosts && <p className="mt-2 text-[11px] text-ink-muted">Custos e margem visíveis ao Orçamentista, Financeiro e Contabilidade.</p>}
        </section>

        <section className="mt-4 rounded-2xl bg-white p-4 shadow-soft">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">O que o cliente recebe</p>
          <ul className="text-sm text-ink-soft">{clientSummary(db, q).map((l) => <li key={l}>• {l}</li>)}<li className="font-semibold text-ink">• Total: {money(r.calc.price)} · prazo {r.input.productionDays} dias úteis</li></ul>
        </section>

        <section className="mt-4 rounded-2xl bg-white p-4 shadow-soft">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Revisões</p>
          <ul className="space-y-2 text-sm">
            {[...q.revisions].reverse().map((x) => (
              <li key={x.rev} className={cls('rounded-xl border p-2', x.rev === r.rev ? 'border-royal-200' : 'border-slate-100')}>
                <div className="flex flex-wrap justify-between gap-2"><b>Rev. {x.rev}</b><span>{x.input.quantity.toLocaleString('pt-BR')} un · {money(x.calc.price)}</span></div>
                <p className="text-xs text-ink-muted">{fmtDateTime(x.at)} · {x.by}{x.reason ? ` · ${x.reason}` : ''}{x.sentAt ? ` · enviada ${fmtDateTime(x.sentAt)}` : ' · não enviada'}{q.approval?.rev === x.rev ? ' · aprovada pelo cliente' : ''}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-4 rounded-2xl bg-white p-4 shadow-soft">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Histórico</p>
          <ol className="space-y-1 text-xs text-ink-soft">{[...q.history].reverse().map((h, i) => <li key={i}><b className="text-ink">{fmtDateTime(h.at)}</b> · {h.by} — {h.text}</li>)}</ol>
          {q.refusal && <p className="mt-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">Recusado: {q.refusal.reason}</p>}
        </section>
      </Drawer>
      <OffsetQuoteModal open={edit} onClose={() => setEdit(false)} conversationId={q.conversationId} quote={q} />
      <OpCreateModal open={opOpen} onClose={() => setOpOpen(false)} orderId={q.orderId} />
      <OrderDrawer orderId={orderOpen} onClose={() => setOrderOpen(null)} />
    </>
  );
}
