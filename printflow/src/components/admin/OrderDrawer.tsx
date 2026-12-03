import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { OpCreateModal } from './OpCreateModal';
import { isReleased } from '../../lib/production';
import { BadgePercent, Ban, Factory, BookOpen, CheckCircle2, Download, FileText, MessageCircle, Phone, Receipt, RotateCcw, Save, Wand2 } from 'lucide-react';
import type { CommercialStatus, ProductionStatus } from '../../types';
import { attempt, canSeeMoney, effectiveStatus, OP_PERM, useCurrentUser, useStore } from '../../store/StoreContext';
import { Button, Card, ConfirmDialog, Drawer, Field, Input, Modal, Select, Textarea } from '../ui';
import { ChannelBadge, StatusBadge } from '../StatusBadge';
import { HistoryList, PRODUCTION_FLOW } from '../OrderTimeline';
import { useToast } from '../Toast';
import { fmtDate, fmtDateTime, money, paymentLabel } from '../../lib/format';

export const COMMERCIAL_STATUSES: CommercialStatus[] = ['Orçamento', 'Aguardando aprovação', 'Aguardando pagamento', 'Pagamento em análise', 'Pago', 'Cancelado', 'Reembolsado'];

export function OrderDrawer({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  const { db, api } = useStore();
  const toast = useToast();
  const o = db.orders.find((x) => x.id === orderId);
  const [notes, setNotes] = useState(o?.notes ?? '');
  const [confirm, setConfirm] = useState<null | 'cancel' | 'refund'>(null);
  const [statusNote, setStatusNote] = useState('');
  const [disc, setDisc] = useState<null | { amount: string; reason: string }>(null);
  const [opModal, setOpModal] = useState(false);
  const navigate = useNavigate();
  const user = useCurrentUser();
  const showMoney = canSeeMoney(user.role);

  useEffect(() => setNotes(o?.notes ?? ''), [o?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!o) return null;
  const allOps = db.productionOrders.filter((x) => x.orderId === o.id && !x.simulated);
  const ops = allOps.filter((x) => x.status !== 'Cancelada' && x.status !== 'Concluída');
  const recs = db.receivables.filter((r) => r.orderId === o.id);
  const isQuote = o.commercialStatus === 'Orçamento' || o.commercialStatus === 'Aguardando aprovação';

  const changeCommercial = (s: CommercialStatus) => {
    if (s === 'Cancelado') return setConfirm('cancel');
    if (s === 'Reembolsado') return setConfirm('refund');
    if (!attempt(() => api.setCommercialStatus(o.id, s, statusNote.trim() || undefined), (m) => toast.error('Não foi possível', m))) return;
    setStatusNote('');
    toast.success('Status comercial atualizado', s === 'Pago' ? 'Conta a receber baixada automaticamente.' : s);
  };

  return (
    <>
      <Drawer
        open={!!o}
        onClose={onClose}
        title={`${isQuote ? 'Orçamento' : 'Pedido'} #${o.number}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {o.customerName} · <ChannelBadge channel={o.channel} /> · criado em {fmtDateTime(o.createdAt)}
          </span>
        }
        footer={
          <>
            {isQuote && (
              <Button variant="gradient" icon={Wand2} onClick={() => { api.convertQuote(o.id); toast.success('Orçamento transformado em pedido', 'Conta a receber criada.'); }}>
                Transformar em pedido
              </Button>
            )}
            {o.commercialStatus !== 'Pago' && !isQuote && o.commercialStatus !== 'Cancelado' && o.commercialStatus !== 'Reembolsado' && (
              <Button variant="success" icon={CheckCircle2} onClick={() => changeCommercial('Pago')}>Confirmar pagamento</Button>
            )}
            {o.commercialStatus === 'Pago' && <Button variant="outline" icon={RotateCcw} onClick={() => setConfirm('refund')}>Reembolsar</Button>}
            {o.commercialStatus !== 'Cancelado' && o.commercialStatus !== 'Reembolsado' && <Button variant="outline" icon={Ban} onClick={() => setConfirm('cancel')} className="text-rose-600">Cancelar</Button>}
          </>
        }
      >
        <div className="space-y-5">
          <Input value={statusNote} onChange={(e) => setStatusNote(e.target.value)} placeholder="Observação da próxima alteração de status (opcional — vai para o histórico)" aria-label="Observação da alteração de status" />
          <div className="grid gap-3 sm:grid-cols-2">
            <Card className="p-4">
              <p className="mb-1.5 text-xs font-semibold text-ink-muted">Status comercial</p>
              <Select value={o.commercialStatus} onChange={(e) => changeCommercial(e.target.value as CommercialStatus)} aria-label="Status comercial">
                {COMMERCIAL_STATUSES.map((s) => <option key={s}>{s}</option>)}
              </Select>
              <div className="mt-2"><StatusBadge status={o.commercialStatus} /></div>
            </Card>
            <Card className="p-4">
              <p className="mb-1.5 text-xs font-semibold text-ink-muted">Status de produção</p>
              <Select value={o.productionStatus} onChange={(e) => { api.setProductionStatus(o.id, e.target.value as ProductionStatus, statusNote.trim() || undefined); setStatusNote(''); toast.success('Produção atualizada', e.target.value); }} aria-label="Status de produção">
                {PRODUCTION_FLOW.map((s) => <option key={s}>{s}</option>)}
              </Select>
              <div className="mt-2"><StatusBadge status={o.productionStatus} /></div>
            </Card>
          </div>

          <Card className="p-4">
            <div className="grid gap-4 text-sm sm:grid-cols-3">
              <div><p className="text-xs text-ink-muted">Cliente</p><p className="font-semibold">{o.customerName}</p><p className="flex items-center gap-1 text-xs text-ink-soft"><Phone className="h-3 w-3" />{o.customerPhone}</p></div>
              <div><p className="text-xs text-ink-muted">Pagamento</p><p className="font-semibold">{paymentLabel[o.paymentMethod]}</p></div>
              <div><p className="text-xs text-ink-muted">Prazo estimado</p><p className="font-semibold">{fmtDate(o.dueDate)}</p></div>
              <div><p className="text-xs text-ink-muted">Entrega</p><p className="font-semibold">{o.delivery.label}</p></div>
              <div><p className="text-xs text-ink-muted">Canal</p><ChannelBadge channel={o.channel} /></div>
              {o.offsetQuoteId && <div><p className="text-xs text-ink-muted">Orçamento Offset</p><Link to={`/admin/orcamentos-offset?id=${o.offsetQuoteId}`} className="font-semibold text-grape-700">{db.offsetQuotes.find((x) => x.id === o.offsetQuoteId)?.number}</Link></div>}
              {o.conversationId && <div><p className="text-xs text-ink-muted">Conversa</p><Link to={`/admin/whatsapp?c=${o.conversationId}`} className="flex items-center gap-1 font-semibold text-emerald-600"><MessageCircle className="h-3.5 w-3.5" /> Abrir chat</Link></div>}
            </div>
          </Card>

          <Card className="p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-bold">Ordens de produção</p>
              {!isQuote && OP_PERM.create(user.role) && !['Cancelado', 'Reembolsado'].includes(o.commercialStatus) && <Button size="sm" variant="secondary" icon={Factory} onClick={() => setOpModal(true)}>Gerar OP</Button>}
            </div>
            {ops.length || allOps.length ? (
              <ul className="space-y-1">{allOps.map((x) => <li key={x.id}><Link to={`/admin/ops/${x.id}`} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50"><span className="font-mono font-semibold text-royal-700">{x.number}</span><span className="text-xs">{x.status} · prazo {fmtDate(x.dueDate)}</span></Link></li>)}</ul>
            ) : <p className="text-sm text-ink-soft">Nenhuma OP gerada para este pedido.</p>}
          </Card>

          <Card className="p-4">
            <p className="mb-2 text-sm font-bold">Produtos</p>
            <ul className="divide-y divide-slate-100">
              {o.items.map((it) => (
                <li key={it.id} className="flex justify-between gap-3 py-2 text-sm">
                  <span><b>{it.productName}</b><span className="block text-xs text-ink-soft">{it.summary.join(' · ')}</span></span>
                  <span className="text-right">
                    {showMoney && <b className="block whitespace-nowrap">{money(it.price)}</b>}
                    {it.priceVersion && <span className="text-[10px] text-ink-muted">tabela v{it.priceVersion}</span>}
                  </span>
                </li>
              ))}
            </ul>
            {showMoney && <dl className="mt-2 space-y-1 border-t border-dashed pt-2 text-sm">
              <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(o.subtotal)}</dd></div>
              <div className="flex justify-between"><dt>Entrega</dt><dd>{money(o.shipping)}</dd></div>
              {o.discount > 0 && <div className="flex justify-between text-emerald-600"><dt>Desconto {o.couponCode}</dt><dd>− {money(o.discount)}</dd></div>}
              <div className="flex justify-between font-extrabold"><dt>Total</dt><dd>{money(o.total)}</dd></div>
            </dl>}
            {showMoney && !isQuote && !['Cancelado', 'Reembolsado', 'Pago'].includes(o.commercialStatus) && (
              <Button size="sm" variant="ghost" icon={BadgePercent} className="mt-2" onClick={() => setDisc({ amount: '', reason: '' })}>Conceder desconto</Button>
            )}
          </Card>

          <div className="grid gap-3 sm:grid-cols-2">
            <Card className="p-4">
              <p className="mb-2 text-sm font-bold">Arquivos enviados</p>
              {o.files.length ? o.files.map((f) => (
                <button key={f} onClick={() => toast.info('Download simulado', f)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50">
                  <FileText className="h-4 w-4 text-royal-600" /> <span className="flex-1 truncate">{f}</span> <Download className="h-3.5 w-3.5 text-ink-muted" />
                </button>
              )) : <p className="text-sm text-ink-soft">Nenhum arquivo.</p>}
            </Card>
            {showMoney && <Card className="p-4">
              <p className="mb-2 text-sm font-bold">Financeiro vinculado</p>
              {recs.length ? recs.map((r) => (
                <Link key={r.id} to="/admin/contas-a-receber" className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                  <span className="flex items-center gap-2"><Receipt className="h-4 w-4 text-grape-600" /> {r.code}</span>
                  <span className="flex items-center gap-2">{money(r.amount)} <StatusBadge status={effectiveStatus(r)} /></span>
                </Link>
              )) : <p className="text-sm text-ink-soft">{isQuote ? 'Orçamentos não geram conta a receber.' : 'Sem lançamentos.'}</p>}
              {db.journal.some((e) => e.origin.id === o.id) && (
                <Link to="/admin/lancamentos" className="mt-2 flex items-center gap-2 px-2 text-xs font-semibold text-royal-600">
                  <BookOpen className="h-3.5 w-3.5" /> {db.journal.filter((e) => e.origin.id === o.id).length} lançamento(s) contábil(eis)
                </Link>
              )}
            </Card>}
          </div>

          <Card className="p-4">
            <p className="mb-2 text-sm font-bold">Observações internas</p>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Visível apenas para a equipe…" />
            <Button size="sm" variant="secondary" icon={Save} className="mt-2" onClick={() => { api.addOrderNote(o.id, notes); toast.success('Observação salva'); }}>Salvar observação</Button>
          </Card>

          <Card className="p-4">
            <p className="mb-3 text-sm font-bold">Histórico de alterações</p>
            <HistoryList order={o} />
          </Card>
        </div>
      </Drawer>

      <OpCreateModal open={opModal} onClose={() => setOpModal(false)} orderId={o.id} onCreated={(id) => navigate(`/admin/ops/${id}`)} />
      <Modal
        open={!!disc}
        onClose={() => setDisc(null)}
        size="sm"
        title={`Desconto no pedido #${o.number}`}
        subtitle="Reduz o saldo a receber, registra no histórico e gera lançamento de desconto concedido."
        footer={<><Button variant="outline" onClick={() => setDisc(null)}>Voltar</Button><Button onClick={() => { if (!disc) return; if (disc.reason.trim().length < 5) return toast.error('Informe o motivo do desconto'); if (attempt(() => api.applyDiscount(o.id, Number(disc.amount.replace(',', '.')), disc.reason.trim()), (m) => toast.error('Não foi possível aplicar', m))) { toast.success('Desconto aplicado'); setDisc(null); } }}>Aplicar desconto</Button></>}
      >
        {disc && (
          <div className="space-y-3">
            <Field label="Valor (R$)" required><Input type="number" step="0.01" value={disc.amount} onChange={(e) => setDisc({ ...disc, amount: e.target.value })} autoFocus /></Field>
            <Field label="Motivo" required><Textarea value={disc.reason} onChange={(e) => setDisc({ ...disc, reason: e.target.value })} placeholder="Ex.: atraso na entrega combinado com o cliente" /></Field>
            <p className="text-xs text-ink-muted">Total atual: {money(o.total)}</p>
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={confirm === 'cancel'}
        onClose={() => setConfirm(null)}
        title={`Cancelar pedido #${o.number}?`}
        message={<>O pedido será marcado como <b>Cancelado</b>, as contas a receber pendentes serão canceladas e a venda será <b>estornada</b> na contabilidade. Esta ação fica registrada no histórico.
          {ops.length > 0 && (
            <span className="mt-3 block rounded-xl bg-amber-50 p-3 text-amber-800">
              Há OP vinculada: {ops.map((x) => `${x.number} (${x.status})`).join(', ')}. {ops.some((x) => isReleased(x)) ? 'A produção já começou: exige autorização do Administrador e os custos incorridos serão registrados.' : 'A OP será cancelada junto, com o motivo.'}
              <textarea aria-label="Motivo do cancelamento" value={statusNote} onChange={(e) => setStatusNote(e.target.value)} placeholder="Motivo do cancelamento (obrigatório)" className="mt-2 block w-full rounded-lg border border-amber-200 bg-white p-2 text-sm text-ink" />
            </span>
          )}
        </>}
        confirmLabel="Cancelar pedido"
        onConfirm={() => { if (attempt(() => api.setCommercialStatus(o.id, 'Cancelado', statusNote.trim() || undefined), (m) => toast.error('Cancelamento não concluído', m))) { setStatusNote(''); toast.success('Pedido cancelado', ops.length ? 'OPs vinculadas canceladas com histórico.' : 'Conta a receber cancelada.'); } }}
      />
      <ConfirmDialog
        open={confirm === 'refund'}
        onClose={() => setConfirm(null)}
        title={`Reembolsar pedido #${o.number}?`}
        message={<>Será gerada uma <b>saída de {money(o.total)}</b> no caixa vinculada a este pedido, e o recebimento ficará como Reembolsado.</>}
        confirmLabel="Confirmar reembolso"
        onConfirm={() => { if (attempt(() => api.setCommercialStatus(o.id, 'Reembolsado'), (m) => toast.error('Erro', m))) toast.success('Reembolso registrado', 'Saída lançada no fluxo de caixa.'); }}
      />
    </>
  );
}
