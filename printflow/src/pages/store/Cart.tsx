import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, FileCheck2, ShoppingCart, Trash2, Upload } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { ProductArt } from '../../components/ProductArt';
import { Breadcrumbs, Button, Card, EmptyState, Tooltip } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { calculatePrice } from '../../lib/pricing';
import { isPublic } from '../../lib/offsetQuote';
import { money, number } from '../../lib/format';

export default function Cart() {
  const { db, api } = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const rows = db.cart
    .map((ci) => {
      const p = db.products.find((x) => x.id === ci.productId);
      return p && isPublic(p) ? { ci, p, b: calculatePrice(p, ci.config, { settings: db.settings }) } : null;
    })
    .filter(Boolean) as { ci: (typeof db.cart)[number]; p: (typeof db.products)[number]; b: ReturnType<typeof calculatePrice> }[];
  const subtotal = rows.reduce((a, r) => a + r.b.subtotal, 0);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <Breadcrumbs items={[{ label: 'Carrinho' }]} />
      <h1 className="text-3xl font-extrabold tracking-tight">Carrinho</h1>
      {db.cart.length > rows.length && (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-sun-50 p-4 text-sm text-amber-800">
          {db.cart.length - rows.length} item(ns) do carrinho não está(ão) mais disponível(is) para compra online e foi(ram) ocultado(s). Produtos técnicos são atendidos pelo WhatsApp.
          <button className="font-semibold underline" onClick={() => db.cart.filter((ci) => !rows.some((r) => r.ci.id === ci.id)).forEach((ci) => api.removeFromCart(ci.id))}>Remover</button>
        </div>
      )}

      {!rows.length ? (
        <Card className="mt-6">
          <EmptyState icon={ShoppingCart} title="Seu carrinho está vazio" description="Configure um produto e ele aparecerá aqui com todas as opções escolhidas." action={<Link to="/produtos"><Button>Explorar produtos</Button></Link>} />
        </Card>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-4">
            {rows.map(({ ci, p, b }, i) => {
              const tiers = p.quantityMode === 'tiers';
              return (
                <Card key={ci.id} className="flex flex-col gap-4 sm:flex-row">
                  <div className="h-28 w-full shrink-0 overflow-hidden rounded-xl sm:w-36">
                    <ProductArt kind={p.art} variant={i} image={p.image} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link to={`/produto/${p.id}`} className="font-bold hover:text-royal-600">{p.name}</Link>
                        <p className="text-xs text-ink-muted">Prazo: {b.days} dias úteis</p>
                      </div>
                      <Tooltip label="Remover">
                        <button onClick={() => { api.removeFromCart(ci.id); toast.info('Item removido do carrinho'); }} className="rounded-lg p-2 text-ink-muted hover:bg-rose-50 hover:text-rose-600" aria-label="Remover item">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </Tooltip>
                    </div>
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                      {b.summary.map((s) => <li key={s} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-ink-soft">{s}</li>)}
                    </ul>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="text-ink-soft">Quantidade:</span>
                        {tiers ? (
                          <select
                            value={ci.config.quantity}
                            onChange={(e) => api.updateCartItem(ci.id, { config: { ...ci.config, quantity: Number(e.target.value) } })}
                            className="h-8 rounded-lg border border-slate-200 px-2 text-sm"
                            aria-label="Quantidade"
                          >
                            {p.quantityTiers.map((t) => <option key={t.qty} value={t.qty}>{number(t.qty)}</option>)}
                          </select>
                        ) : (
                          <input
                            type="number"
                            min={1}
                            value={ci.config.quantity}
                            onChange={(e) => api.updateCartItem(ci.id, { config: { ...ci.config, quantity: Math.max(1, Number(e.target.value)) } })}
                            className="h-8 w-20 rounded-lg border border-slate-200 px-2 text-sm"
                            aria-label="Quantidade"
                          />
                        )}
                      </div>
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-royal-600">
                        {ci.artFileName ? <FileCheck2 className="h-4 w-4 text-emerald-600" /> : <Upload className="h-4 w-4" />}
                        {ci.artFileName ?? 'Enviar arte'}
                        <input type="file" className="sr-only" onChange={(e) => e.target.files?.[0] && api.updateCartItem(ci.id, { artFileName: e.target.files[0].name })} />
                      </label>
                      <p className="text-lg font-extrabold">{money(b.subtotal)}</p>
                    </div>
                    {b.errors.length > 0 && <p className="mt-2 text-xs text-rose-600">{b.errors[0]}</p>}
                  </div>
                </Card>
              );
            })}
          </div>
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <Card className="p-6">
              <h2 className="font-extrabold">Resumo</h2>
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between"><dt>Itens</dt><dd>{rows.length}</dd></div>
                <div className="flex justify-between"><dt>Subtotal</dt><dd className="font-semibold">{money(subtotal)}</dd></div>
                <div className="flex justify-between text-ink-muted"><dt>Frete e cupom</dt><dd>no checkout</dd></div>
              </dl>
              <div className="mt-4 border-t border-dashed pt-4">
                <p className="text-xs text-ink-soft">Total parcial</p>
                <p className="text-2xl font-extrabold">{money(subtotal)}</p>
              </div>
              <Button
                size="lg"
                variant="gradient"
                className="mt-5 w-full"
                icon={ArrowRight}
                onClick={() => {
                  const bad = rows.find((r) => r.b.errors.length);
                  if (bad) return toast.error('Há itens com configuração inválida', `${bad.p.name}: ${bad.b.errors[0]}`);
                  navigate('/checkout');
                }}
              >
                Ir para o checkout
              </Button>
              <Link to="/produtos" className="mt-3 block text-center text-sm font-semibold text-royal-600 hover:underline">Continuar comprando</Link>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}
