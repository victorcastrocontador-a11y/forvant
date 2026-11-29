import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, CheckCircle2, Download, FileText, MessageCircle, Phone, Receipt, RotateCcw, Save, Wand2 } from 'lucide-react';
import type { CommercialStatus, ProductionStatus } from '../../types';
import { effectiveStatus, useStore } from '../../store/StoreContext';
import { Button, Card, ConfirmDialog, Drawer, Select, Textarea } from '../ui';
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

  useEffect(() => setNotes(o?.notes ?? ''), [o?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!o) return null;
  const recs = db.receivables.filter((r) => r.orderId === o.id);
  const isQuote = o.commercialStatus === 'Orçamento' || o.commercialStatus === 'Aguardando aprovação';

  const changeCommercial = (s: CommercialStatus) => {
    if (s === 'Cancelado') return setConfirm('cancel');
    if (s === 'Reembolsado') return setConfirm('refund');
    api.setCommercialStatus(o.id, s);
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
              <Select value={o.productionStatus} onChange={(e) => { api.setProductionStatus(o.id, e.target.value as ProductionStatus); toast.success('Produção atualizada', e.target.value); }} aria-label="Status de produção">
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
              {o.conversationId && <div><p className="text-xs text-ink-muted">Conversa</p><Link to={`/admin/whatsapp?c=${o.conversationId}`} className="flex items-center gap-1 font-semibold text-emerald-600"><MessageCircle className="h-3.5 w-3.5" /> Abrir chat</Link></div>}
            </div>
          </Card>

          <Card className="p-4">
            <p className="mb-2 text-sm font-bold">Produtos</p>
            <ul className="divide-y divide-slate-100">
              {o.items.map((it) => (
                <li key={it.id} className="flex justify-between gap-3 py-2 text-sm">
                  <span><b>{it.productName}</b><span className="block text-xs text-ink-soft">{it.summary.join(' · ')}</span></span>
                  <b className="whitespace-nowrap">{money(it.price)}</b>
                </li>
              ))}
            </ul>
            <dl className="mt-2 space-y-1 border-t border-dashed pt-2 text-sm">
              <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(o.subtotal)}</dd></div>
              <div className="flex justify-between"><dt>Entrega</dt><dd>{money(o.shipping)}</dd></div>
              {o.discount > 0 && <div className="flex justify-between text-emerald-600"><dt>Desconto {o.couponCode}</dt><dd>− {money(o.discount)}</dd></div>}
              <div className="flex justify-between font-extrabold"><dt>Total</dt><dd>{money(o.total)}</dd></div>
            </dl>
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
            <Card className="p-4">
              <p className="mb-2 text-sm font-bold">Financeiro vinculado</p>
              {recs.length ? recs.map((r) => (
                <Link key={r.id} to="/admin/contas-a-receber" className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                  <span className="flex items-center gap-2"><Receipt className="h-4 w-4 text-grape-600" /> {r.code}</span>
                  <span className="flex items-center gap-2">{money(r.amount)} <StatusBadge status={effectiveStatus(r)} /></span>
                </Link>
              )) : <p className="text-sm text-ink-soft">{isQuote ? 'Orçamentos não geram conta a receber.' : 'Sem lançamentos.'}</p>}
            </Card>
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

      <ConfirmDialog
        open={confirm === 'cancel'}
        onClose={() => setConfirm(null)}
        title={`Cancelar pedido #${o.number}?`}
        message={<>O pedido será marcado como <b>Cancelado</b> e as contas a receber pendentes serão canceladas. Esta ação fica registrada no histórico.</>}
        confirmLabel="Cancelar pedido"
        onConfirm={() => { api.setCommercialStatus(o.id, 'Cancelado'); toast.success('Pedido cancelado', 'Conta a receber cancelada.'); }}
      />
      <ConfirmDialog
        open={confirm === 'refund'}
        onClose={() => setConfirm(null)}
        title={`Reembolsar pedido #${o.number}?`}
        message={<>Será gerada uma <b>saída de {money(o.total)}</b> no caixa vinculada a este pedido, e o recebimento ficará como Reembolsado.</>}
        confirmLabel="Confirmar reembolso"
        onConfirm={() => { api.setCommercialStatus(o.id, 'Reembolsado'); toast.success('Reembolso registrado', 'Saída lançada no fluxo de caixa.'); }}
      />
    </>
  );
}
