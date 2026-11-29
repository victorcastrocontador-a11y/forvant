import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Copy, PackageX, QrCode } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { Button, Card, EmptyState } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toast';
import { fmtDate, money, paymentLabel } from '../../lib/format';

export default function OrderConfirmation() {
  const { id } = useParams();
  const { db } = useStore();
  const toast = useToast();
  const o = db.orders.find((x) => x.id === id);
  if (!o) return <div className="mx-auto max-w-3xl px-4 py-10"><EmptyState icon={PackageX} title="Pedido não encontrado" /></div>;
  const pixCode = `00020126PRINTFLOW-DEMO-${o.number}-${o.total.toFixed(2)}5204000053039865802BR`;

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <Card className="overflow-hidden p-0">
        <div className="relative bg-gradient-to-br from-emerald-500 to-teal-500 px-6 py-10 text-center text-white">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white/20"><CheckCircle2 className="h-9 w-9" /></span>
          <h1 className="mt-4 text-2xl font-extrabold">Pedido #{o.number} recebido!</h1>
          <p className="mt-1 text-white/85">Enviamos a confirmação para o seu e-mail (simulado).</p>
        </div>
        <div className="space-y-6 p-6">
          <div className="grid gap-4 text-sm sm:grid-cols-3">
            <div><p className="text-xs text-ink-muted">Status</p><StatusBadge status={o.commercialStatus} /></div>
            <div><p className="text-xs text-ink-muted">Pagamento</p><p className="font-semibold">{paymentLabel[o.paymentMethod]}</p></div>
            <div><p className="text-xs text-ink-muted">Previsão</p><p className="font-semibold">{fmtDate(o.dueDate)}</p></div>
          </div>

          {o.paymentMethod === 'pix' && (
            <div className="flex flex-col items-center gap-4 rounded-2xl bg-slate-50 p-5 sm:flex-row">
              <div className="grid h-32 w-32 shrink-0 grid-cols-8 gap-0.5 rounded-xl bg-white p-2 shadow-sm" aria-label="QR Code Pix simulado">
                {Array.from({ length: 64 }).map((_, i) => <span key={i} className={(i * 7 + o.number) % 3 === 0 || i % 9 === 0 ? 'bg-ink' : 'bg-white'} />)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-bold"><QrCode className="h-4 w-4" /> Pague {money(o.total)} via Pix</p>
                <p className="mt-1 break-all rounded-lg bg-white p-2 font-mono text-[11px] text-ink-soft">{pixCode}</p>
                <Button size="sm" variant="secondary" className="mt-2" icon={Copy} onClick={() => { Promise.resolve(navigator.clipboard?.writeText(pixCode)).then(() => toast.success('Código Pix copiado')).catch(() => toast.error('Não foi possível copiar', 'Selecione o código e copie manualmente.')); }}>Copiar código</Button>
              </div>
            </div>
          )}

          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-100">
            {o.items.map((it) => (
              <li key={it.id} className="flex justify-between gap-3 p-4 text-sm">
                <span><b>{it.productName}</b><span className="block text-xs text-ink-soft">{it.summary.join(' · ')}</span></span>
                <b>{money(it.price)}</b>
              </li>
            ))}
            <li className="flex justify-between p-4 text-sm"><span>Entrega ({o.delivery.label})</span><span>{money(o.shipping)}</span></li>
            {o.discount > 0 && <li className="flex justify-between p-4 text-sm text-emerald-600"><span>Desconto {o.couponCode}</span><span>− {money(o.discount)}</span></li>}
            <li className="flex justify-between p-4 font-extrabold"><span>Total</span><span>{money(o.total)}</span></li>
          </ul>

          <div className="flex flex-wrap gap-3">
            <Link to={`/meus-pedidos/${o.id}`}><Button>Acompanhar pedido</Button></Link>
            <Link to="/produtos"><Button variant="outline">Continuar comprando</Button></Link>
            <Link to="/admin/pedidos"><Button variant="ghost">Ver no backoffice →</Button></Link>
          </div>
        </div>
      </Card>
    </div>
  );
}
