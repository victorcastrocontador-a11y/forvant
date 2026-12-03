import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BadgePercent, CheckCircle2, FileCheck2, PackageX, ShoppingCart, Star, Truck, Upload, Zap } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { ProductArt } from '../../components/ProductArt';
import { PriceSummary, ProductConfigurator } from '../../components/ProductConfigurator';
import { Breadcrumbs, Button, Card, EmptyState, Input } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { calculatePrice, defaultConfig, estimateShipping, findCoupon } from '../../lib/pricing';
import { cls, maskCep, money, number } from '../../lib/format';
import { isPublic } from '../../lib/offsetQuote';
import type { ItemConfig } from '../../types';

export default function ProductDetail() {
  const { id } = useParams();
  const { db, api } = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const p = db.products.find((x) => (x.id === id || x.slug === id) && isPublic(x));
  const [config, setConfig] = useState<ItemConfig | null>(() => (p ? defaultConfig(p) : null));
  const [showErrors, setShowErrors] = useState(false);
  const [view, setView] = useState(0);
  const [cep, setCep] = useState('');
  const [shipId, setShipId] = useState<string>('retirada');
  const [couponCode, setCouponCode] = useState('');
  const [art, setArt] = useState<string | undefined>();

  const coupon = useMemo(() => (couponCode ? findCoupon(db.coupons, couponCode) : null), [couponCode, db.coupons]);

  const preliminary = p && config ? calculatePrice(p, config, { settings: db.settings }) : null;
  const shipping = useMemo(() => (preliminary ? estimateShipping(cep, preliminary.subtotal, db.settings) : []), [cep, preliminary?.subtotal, db.settings]);
  const ship = shipping.find((s) => s.id === shipId) ?? shipping[0];
  const b = p && config ? calculatePrice(p, config, { settings: db.settings, delivery: ship?.price ?? 0, coupon }) : null;

  if (!p || !config || !b)
    return (
      <div className="mx-auto max-w-7xl px-4 py-8">
        <EmptyState icon={PackageX} title="Produto não encontrado" description="Ele pode ter sido desativado ou removido do catálogo." action={<Link to="/produtos" className="font-semibold text-royal-600">Ver todos os produtos</Link>} />
      </div>
    );

  const cat = db.categories.find((c) => c.id === p.categoryId);

  const add = (goCheckout: boolean) => {
    if (b.errors.length) {
      setShowErrors(true);
      toast.error('Verifique a configuração', b.errors[0]);
      return;
    }
    api.addToCart(p.id, config, art);
    toast.success('Produto adicionado ao carrinho', `${p.name} · ${number(config.quantity)} un`);
    if (goCheckout) navigate('/carrinho');
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <Breadcrumbs items={[{ label: 'Produtos', to: '/produtos' }, { label: cat?.name ?? '', to: `/produtos?categoria=${p.categoryId}` }, { label: p.name }]} />

      <div className="mt-2 grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-8">
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <div className="aspect-[13/10] overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-soft">
                <ProductArt kind={p.art} variant={view} image={view === 0 ? p.image : undefined} />
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2">
                {[0, 1, 2, 3].map((v) => (
                  <button key={v} onClick={() => setView(v)} aria-label={`Variação ${v + 1}`} className={cls('aspect-square overflow-hidden rounded-xl border-2 bg-white', view === v ? 'border-royal-600' : 'border-transparent opacity-70 hover:opacity-100')}>
                    <ProductArt kind={p.art} variant={v} image={v === 0 ? p.image : undefined} />
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-grape-600">{cat?.name}</p>
              <h1 className="mt-1 text-3xl font-extrabold tracking-tight">{p.name}</h1>
              <div className="mt-2 flex items-center gap-3 text-sm text-ink-soft">
                <span className="flex items-center gap-1">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <Star key={i} className={cls('h-4 w-4', i < Math.round(p.rating) ? 'fill-sun-400 text-sun-400' : 'text-slate-300')} />
                  ))}
                  <b className="ml-1 text-ink">{p.rating.toFixed(1)}</b>
                </span>
                <span>· {number(p.sold)} vendidos</span>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-ink-soft">{p.description}</p>
              {p.template && (
                <button onClick={() => toast.info('Download do gabarito (simulado)', p.template)} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-royal-50 px-3 py-2 text-xs font-semibold text-royal-700 hover:bg-royal-100">
                  <FileCheck2 className="h-4 w-4" /> Baixar gabarito ({p.template})
                </button>
              )}
              <ul className="mt-5 space-y-2 text-sm">
                {[`Produção em ${p.productionDays} dias úteis`, 'Conferência gratuita do arquivo', 'Prova digital por e-mail ou WhatsApp', `Quantidade mínima: ${number(p.minQuantity)} un`].map((t) => (
                  <li key={t} className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" /> {t}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <Card className="p-6">
            <h2 className="mb-5 text-lg font-extrabold">Configure seu produto</h2>
            <ProductConfigurator product={p} config={config} onChange={setConfig} showErrors={showErrors} errors={b.errors} />

            <div className="mt-6 rounded-2xl border-2 border-dashed border-slate-200 p-5">
              <p className="text-sm font-bold">Arquivo da arte</p>
              <p className="text-xs text-ink-soft">PDF, AI, CDR, JPG ou PNG · até 50 MB. Você também pode enviar depois, na área do cliente.</p>
              {/* TODO(armazenamento de arquivos): enviar para storage (S3/GCS) via URL assinada. Aqui só guardamos o nome. */}
              <label className="mt-3 flex cursor-pointer items-center gap-3 rounded-xl bg-slate-50 p-3 hover:bg-royal-50">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-royal-600 shadow-sm">{art ? <FileCheck2 className="h-5 w-5 text-emerald-600" /> : <Upload className="h-5 w-5" />}</span>
                <span className="text-sm">{art ? <b>{art}</b> : 'Clique para selecionar o arquivo (upload simulado)'}</span>
                <input type="file" className="sr-only" accept=".pdf,.ai,.cdr,.jpg,.jpeg,.png" onChange={(e) => setArt(e.target.files?.[0]?.name)} />
              </label>
            </div>
          </Card>
        </div>

        {/* Resumo sticky */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <Card className="p-6">
            <h2 className="mb-1 font-extrabold">Resumo do orçamento</h2>
            <ul className="mb-4 flex flex-wrap gap-1.5">
              {b.summary.map((s) => (
                <li key={s} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-ink-soft">
                  {s}
                </li>
              ))}
            </ul>

            <div className="mb-4 space-y-2">
              <label className="flex items-center gap-2">
                <Truck className="h-4 w-4 shrink-0 text-ink-muted" />
                <Input placeholder="CEP para simular frete" value={cep} onChange={(e) => setCep(maskCep(e.target.value))} className="h-9" />
              </label>
              <div className="space-y-1">
                {shipping.map((s) => (
                  <label key={s.id} className={cls('flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-xs', shipId === s.id ? 'bg-royal-50' : 'hover:bg-slate-50')}>
                    <span className="flex items-center gap-2">
                      <input type="radio" name="ship" checked={ship?.id === s.id} onChange={() => setShipId(s.id)} className="accent-royal-600" />
                      {s.label} {s.days ? <span className="text-ink-muted">· {s.days}d</span> : null}
                    </span>
                    <b>{s.price ? money(s.price) : 'Grátis'}</b>
                  </label>
                ))}
              </div>
              <label className="flex items-center gap-2">
                <BadgePercent className="h-4 w-4 shrink-0 text-ink-muted" />
                <Input placeholder="Cupom (ex.: PRINT10)" value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} className="h-9" />
              </label>
              {couponCode && <p className={cls('pl-6 text-[11px]', coupon ? 'text-emerald-600' : 'text-rose-600')}>{coupon ? coupon.description : 'Cupom inválido'}</p>}
            </div>

            <PriceSummary b={b} />

            <div className="mt-5 grid gap-2">
              <Button size="lg" variant="gradient" icon={Zap} onClick={() => add(true)}>
                Comprar agora
              </Button>
              <Button size="lg" variant="outline" icon={ShoppingCart} onClick={() => add(false)}>
                Adicionar ao carrinho
              </Button>
            </div>
            <p className="mt-3 text-center text-[11px] text-ink-muted">O preço é recalculado ao finalizar o pedido.</p>
          </Card>
        </aside>
      </div>
    </div>
  );
}
