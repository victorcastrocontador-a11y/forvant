import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, FileText, PackageX, Repeat, ThumbsUp, Upload } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { Breadcrumbs, Button, Card, EmptyState } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { HistoryList, OrderProgress } from '../../components/OrderTimeline';
import { useToast } from '../../components/Toast';
import { fmtDate, fmtDateTime, money, paymentLabel } from '../../lib/format';

export default function MyOrderDetail() {
  const { id } = useParams();
  const { db, api } = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const o = db.orders.find((x) => x.id === id);
  if (!o) return <div className="mx-auto max-w-5xl px-4 py-10"><EmptyState icon={PackageX} title="Pedido não encontrado" action={<Link to="/meus-pedidos" className="font-semibold text-royal-600">Voltar</Link>} /></div>;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <Breadcrumbs items={[{ label: 'Meus pedidos', to: '/meus-pedidos' }, { label: `#${o.number}` }]} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Pedido #{o.number}</h1>
          <p className="text-sm text-ink-soft">Realizado em {fmtDateTime(o.createdAt)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={o.commercialStatus} />
          <StatusBadge status={o.productionStatus} />
          <Button size="sm" variant="secondary" icon={Repeat} onClick={() => { const n = api.repeatOrder(o.id); if (!n) return toast.error('Produtos indisponíveis', 'Os itens deste pedido não estão mais à venda.'); toast.success('Itens adicionados ao carrinho', 'O preço foi recalculado com a tabela atual.'); navigate('/carrinho'); }}>Repetir pedido</Button>
        </div>
      </div>

      <Card className="mt-6 p-6"><OrderProgress order={o} /></Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Card>
            <h2 className="mb-3 font-extrabold">Itens</h2>
            <ul className="divide-y divide-slate-100">
              {o.items.map((it) => (
                <li key={it.id} className="flex justify-between gap-3 py-3 text-sm">
                  <span><b>{it.productName}</b><span className="block text-xs text-ink-soft">{it.summary.join(' · ')}</span></span>
                  <b>{money(it.price)}</b>
                </li>
              ))}
            </ul>
            <dl className="mt-2 space-y-1 border-t border-dashed pt-3 text-sm">
              <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(o.subtotal)}</dd></div>
              <div className="flex justify-between"><dt>Entrega</dt><dd>{money(o.shipping)}</dd></div>
              {o.discount > 0 && <div className="flex justify-between text-emerald-600"><dt>Desconto</dt><dd>− {money(o.discount)}</dd></div>}
              <div className="flex justify-between text-base font-extrabold"><dt>Total</dt><dd>{money(o.total)}</dd></div>
            </dl>
          </Card>
          <Card>
            <h2 className="mb-4 font-extrabold">Histórico</h2>
            <HistoryList order={o} />
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <h2 className="mb-3 font-extrabold">Informações</h2>
            <dl className="space-y-2 text-sm">
              <div><dt className="text-xs text-ink-muted">Pagamento</dt><dd className="font-semibold">{paymentLabel[o.paymentMethod]}</dd></div>
              <div><dt className="text-xs text-ink-muted">Entrega</dt><dd className="font-semibold">{o.delivery.label}</dd>{o.delivery.address && <dd className="text-xs text-ink-soft">{o.delivery.address.street}, {o.delivery.address.number} — {o.delivery.address.city}</dd>}</div>
              <div><dt className="text-xs text-ink-muted">Previsão</dt><dd className="font-semibold">{fmtDate(o.dueDate)}</dd></div>
            </dl>
          </Card>
          <Card>
            <h2 className="mb-3 font-extrabold">Artes por item</h2>
            <ul className="space-y-4">
              {o.items.map((it) => {
                const art = db.arts.find((x) => x.orderId === o.id && (x.itemId ?? o.items[0].id) === it.id);
                const canReplace = !['Em produção', 'Em acabamento', 'Pronto para retirada', 'Enviado', 'Concluído'].includes(o.productionStatus) && o.commercialStatus !== 'Cancelado';
                return (
                  <li key={it.id} className="rounded-xl border border-slate-100 p-3">
                    <p className="text-sm font-bold">{it.productName}</p>
                    {art ? (
                      <>
                        <p className="mt-1 flex items-center gap-2 text-sm"><FileText className="h-4 w-4 text-royal-600" /> <span className="truncate">{art.fileName}</span></p>
                        <p className="mt-1 text-xs"><StatusBadge status={art.status} /></p>
                        {art.notes && <p className="mt-1 text-xs text-ink-soft">Equipe: {art.notes}</p>}
                        {(art.versions?.length ?? 0) > 1 && <p className="mt-1 text-[11px] text-ink-muted">Versões: {art.versions!.map((v) => v.fileName).join(' → ')}</p>}
                        {art.status === 'Aprovada' && (art.customerApprovedAt ? <p className="mt-2 flex items-center gap-1 text-xs text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" /> Você aprovou a prova em {fmtDate(art.customerApprovedAt)}</p> : <Button size="sm" variant="success" icon={ThumbsUp} className="mt-2" onClick={() => { api.customerApproveArt(art.id); toast.success('Prova aprovada', 'Registramos sua aprovação.'); }}>Aprovar prova</Button>)}
                      </>
                    ) : <p className="mt-1 text-xs text-ink-soft">Nenhum arquivo enviado.</p>}
                    {canReplace && (
                      <label className="mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-royal-200 p-2 text-xs font-semibold text-royal-600 hover:bg-royal-50">
                        <Upload className="h-3.5 w-3.5" /> {art ? 'Substituir arquivo' : 'Enviar arte'}
                        <input type="file" accept=".pdf,.ai,.cdr,.jpg,.jpeg,.png" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 50 * 1024 * 1024) return toast.error('Arquivo muito grande', 'Limite de 50 MB.'); api.uploadArt(o.id, f.name, it.id); toast.success(art ? 'Arquivo substituído' : 'Arte enviada', 'A versão anterior fica no histórico.'); }} />
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-[11px] text-ink-muted">PDF, AI, CDR, JPG ou PNG até 50 MB. Upload simulado.</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
