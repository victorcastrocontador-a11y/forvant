import { Link, useParams } from 'react-router-dom';
import { FileText, PackageX, Upload } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { Breadcrumbs, Card, EmptyState } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { HistoryList, OrderProgress } from '../../components/OrderTimeline';
import { useToast } from '../../components/Toast';
import { fmtDate, fmtDateTime, money, paymentLabel } from '../../lib/format';

export default function MyOrderDetail() {
  const { id } = useParams();
  const { db, api } = useStore();
  const toast = useToast();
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
        <div className="flex gap-2"><StatusBadge status={o.commercialStatus} /><StatusBadge status={o.productionStatus} /></div>
      </div>

      <Card className="mt-6 p-6"><OrderProgress order={o} /></Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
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
            <h2 className="mb-3 font-extrabold">Arquivos</h2>
            {o.files.length ? o.files.map((f) => <p key={f} className="flex items-center gap-2 py-1 text-sm"><FileText className="h-4 w-4 text-royal-600" /> {f}</p>) : <p className="text-sm text-ink-soft">Nenhum arquivo enviado.</p>}
            <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-royal-200 p-3 text-sm font-semibold text-royal-600 hover:bg-royal-50">
              <Upload className="h-4 w-4" /> Enviar arte
              <input type="file" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) { api.uploadArt(o.id, f.name); toast.success('Arte enviada', 'Nossa equipe vai analisar o arquivo.'); } }} />
            </label>
          </Card>
        </div>
      </div>
    </div>
  );
}
