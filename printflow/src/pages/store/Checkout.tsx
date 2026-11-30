import { useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Banknote, Check, CreditCard, FileCheck2, Lock, QrCode, Store, Truck, Upload } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { Breadcrumbs, Button, Card, Field, Input, Select } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { calculatePrice, checkCoupon, couponDiscount, estimateShipping, findCoupon } from '../../lib/pricing';
import { cls, maskCep, maskPhone, money, onlyDigits } from '../../lib/format';
import type { PaymentMethod } from '../../types';

const steps = ['Seus dados', 'Entrega', 'Pagamento'];

export default function Checkout() {
  const { db, api } = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const me = db.customers.find((c) => c.id === db.sessionCustomerId);

  const placedRef = useRef(false);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    name: me?.name ?? '',
    email: me?.email ?? '',
    phone: me?.phone ?? '',
    document: me?.document ?? '',
    cep: me?.address?.cep ?? '',
    street: me?.address?.street ?? '',
    number: me?.address?.number ?? '',
    district: me?.address?.district ?? '',
    city: me?.address?.city ?? me?.city ?? '',
    complement: '',
    notes: '',
  });
  const [deliveryType, setDeliveryType] = useState<'retirada' | 'entrega'>('retirada');
  const [shipId, setShipId] = useState('');
  const [payment, setPayment] = useState<PaymentMethod>('pix');
  const [installments, setInstallments] = useState(1);
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [arts, setArts] = useState<Record<string, string | undefined>>(() => Object.fromEntries(db.cart.map((c) => [c.id, c.artFileName])));
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const rows = db.cart.map((ci) => {
    const p = db.products.find((x) => x.id === ci.productId)!;
    return { ci, p, b: calculatePrice(p, ci.config, { settings: db.settings }) };
  });
  const subtotal = rows.reduce((a, r) => a + r.b.subtotal, 0);
  const shipOptions = useMemo(() => estimateShipping(form.cep, subtotal, db.settings).filter((o) => o.id !== 'retirada'), [form.cep, subtotal, db.settings]);
  const ship = deliveryType === 'retirada' ? { id: 'retirada', label: 'Retirada na loja', price: 0, days: 0 } : shipOptions.find((o) => o.id === shipId) ?? shipOptions[0];
  const coupon = appliedCoupon ? findCoupon(db.coupons, appliedCoupon) : null;
  const eligible = coupon?.categoryIds?.length ? rows.filter((r) => coupon.categoryIds!.includes(r.p.categoryId)).reduce((a, r) => a + r.b.subtotal, 0) : subtotal;
  const discount = couponDiscount(coupon, subtotal, ship?.price ?? 0, eligible);
  const total = Math.max(0, subtotal + (ship?.price ?? 0) - discount);

  if (!db.cart.length && !placedRef.current) return <Navigate to="/carrinho" replace />;

  const validate = (s: number) => {
    const e: Record<string, string> = {};
    if (s === 0) {
      if (form.name.trim().length < 3) e.name = 'Informe seu nome completo.';
      if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'E-mail inválido.';
      if (onlyDigits(form.phone).length < 10) e.phone = 'Telefone inválido.';
    }
    if (s === 1 && deliveryType === 'entrega') {
      if (onlyDigits(form.cep).length !== 8) e.cep = 'CEP inválido.';
      if (!form.street.trim()) e.street = 'Informe a rua.';
      if (!form.number.trim()) e.number = 'Nº obrigatório.';
      if (!form.district.trim()) e.district = 'Informe o bairro.';
      if (!form.city.trim()) e.city = 'Informe a cidade.';
      if (!ship) e.cep = 'Informe um CEP válido para calcular o frete.';
    }
    if (s === 2 && payment === 'dinheiro' && deliveryType !== 'retirada') e.payment = 'Dinheiro está disponível apenas para retirada na loja.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const next = () => {
    if (!validate(step)) return toast.error('Confira os campos destacados');
    setStep((s) => s + 1);
  };

  const finish = () => {
    if (!validate(2)) return toast.error('Confira a forma de pagamento');
    setSubmitting(true);
    // Simula o tempo de processamento do pagamento/API.
    setTimeout(() => {
      try {
        const order = api.placeOrder({
          customer: { name: form.name.trim(), email: form.email.trim(), phone: form.phone, document: form.document },
          delivery: {
            type: deliveryType,
            label: ship!.label,
            price: ship!.price,
            days: ship!.days,
            address: deliveryType === 'entrega' ? { cep: form.cep, street: form.street, number: form.number, district: form.district, city: form.city, complement: form.complement } : undefined,
          },
          paymentMethod: payment,
          installments: payment === 'cartao' ? installments : 1,
          couponCode: coupon?.code,
          artFiles: arts,
          notes: form.notes,
        });
        placedRef.current = true;
        toast.success(`Pedido #${order.number} criado!`, 'Aguardando pagamento.');
        navigate(`/pedido-confirmado/${order.id}`);
      } catch (err) {
        toast.error('Não foi possível finalizar', (err as Error).message);
        setSubmitting(false);
      }
    }, 900);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <Breadcrumbs items={[{ label: 'Carrinho', to: '/carrinho' }, { label: 'Checkout' }]} />
      <h1 className="text-3xl font-extrabold tracking-tight">Finalizar pedido</h1>

      <ol className="mt-6 flex items-center gap-2">
        {steps.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span className={cls('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold', i < step ? 'bg-emerald-500 text-white' : i === step ? 'bg-royal-600 text-white ring-4 ring-royal-100' : 'bg-slate-200 text-ink-soft')}>
              {i < step ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <span className={cls('hidden text-sm font-semibold sm:block', i === step ? 'text-ink' : 'text-ink-muted')}>{s}</span>
            {i < steps.length - 1 && <span className={cls('h-0.5 flex-1 rounded', i < step ? 'bg-emerald-500' : 'bg-slate-200')} />}
          </li>
        ))}
      </ol>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="p-6">
          {step === 0 && (
            <div className="space-y-6">
              {!me && (
                <p className="rounded-xl bg-royal-50 p-3 text-sm text-royal-800">
                  Já tem conta? <Link to="/login" className="font-bold underline">Entre</Link> para preencher seus dados automaticamente.
                </p>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Nome completo" required error={errors.name} className="sm:col-span-2">
                  <Input value={form.name} onChange={(e) => set('name', e.target.value)} invalid={!!errors.name} autoComplete="name" />
                </Field>
                <Field label="E-mail" required error={errors.email}>
                  <Input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} invalid={!!errors.email} autoComplete="email" />
                </Field>
                <Field label="WhatsApp / telefone" required error={errors.phone}>
                  <Input value={form.phone} onChange={(e) => set('phone', maskPhone(e.target.value))} invalid={!!errors.phone} autoComplete="tel" />
                </Field>
                <Field label="CPF ou CNPJ" hint="Opcional — para nota fiscal">
                  <Input value={form.document} onChange={(e) => set('document', e.target.value)} />
                </Field>
              </div>
              <div>
                <p className="mb-2 text-sm font-bold">Arquivos da arte</p>
                <div className="space-y-2">
                  {rows.map(({ ci, p }) => (
                    <label key={ci.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-3 hover:border-royal-300">
                      {arts[ci.id] ? <FileCheck2 className="h-5 w-5 text-emerald-600" /> : <Upload className="h-5 w-5 text-royal-600" />}
                      <span className="flex-1 text-sm">
                        <b>{p.name}</b>
                        <span className="block text-xs text-ink-soft">{arts[ci.id] ?? 'Nenhum arquivo — você pode enviar depois (upload simulado)'}</span>
                      </span>
                      <span className="text-xs font-semibold text-royal-600">{arts[ci.id] ? 'Trocar' : 'Selecionar'}</span>
                      <input type="file" className="sr-only" onChange={(e) => setArts((a) => ({ ...a, [ci.id]: e.target.files?.[0]?.name }))} />
                    </label>
                  ))}
                </div>
              </div>
              <Field label="Observações para a gráfica">
                <textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} className="min-h-[70px] w-full rounded-xl border border-slate-200 p-3 text-sm focus:border-royal-500 focus:outline-none" />
              </Field>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { id: 'retirada' as const, icon: Store, t: 'Retirada na loja', d: db.settings.address },
                  { id: 'entrega' as const, icon: Truck, t: 'Entrega no endereço', d: 'Motoboy ou Correios' },
                ].map((o) => (
                  <button key={o.id} type="button" onClick={() => setDeliveryType(o.id)} className={cls('flex items-start gap-3 rounded-2xl border-2 p-4 text-left', deliveryType === o.id ? 'border-royal-600 bg-royal-50' : 'border-slate-200')}>
                    <o.icon className="mt-0.5 h-5 w-5 text-royal-600" />
                    <span>
                      <span className="block font-bold">{o.t}</span>
                      <span className="text-xs text-ink-soft">{o.d}</span>
                    </span>
                  </button>
                ))}
              </div>
              {deliveryType === 'entrega' && (
                <>
                  <div className="grid gap-4 sm:grid-cols-6">
                    <Field label="CEP" required error={errors.cep} className="sm:col-span-2" hint="Ex.: 01010-000 (local)">
                      <Input value={form.cep} onChange={(e) => set('cep', maskCep(e.target.value))} invalid={!!errors.cep} />
                    </Field>
                    <Field label="Rua" required error={errors.street} className="sm:col-span-4">
                      <Input value={form.street} onChange={(e) => set('street', e.target.value)} invalid={!!errors.street} />
                    </Field>
                    <Field label="Número" required error={errors.number} className="sm:col-span-2">
                      <Input value={form.number} onChange={(e) => set('number', e.target.value)} invalid={!!errors.number} />
                    </Field>
                    <Field label="Complemento" className="sm:col-span-4">
                      <Input value={form.complement} onChange={(e) => set('complement', e.target.value)} />
                    </Field>
                    <Field label="Bairro" required error={errors.district} className="sm:col-span-3">
                      <Input value={form.district} onChange={(e) => set('district', e.target.value)} invalid={!!errors.district} />
                    </Field>
                    <Field label="Cidade" required error={errors.city} className="sm:col-span-3">
                      <Input value={form.city} onChange={(e) => set('city', e.target.value)} invalid={!!errors.city} />
                    </Field>
                  </div>
                  {shipOptions.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-sm font-bold">Frete (simulado)</p>
                      {shipOptions.map((o) => (
                        <label key={o.id} className={cls('flex cursor-pointer items-center justify-between rounded-xl border-2 p-3', ship?.id === o.id ? 'border-royal-600 bg-royal-50' : 'border-slate-200')}>
                          <span className="flex items-center gap-3">
                            <input type="radio" checked={ship?.id === o.id} onChange={() => setShipId(o.id)} className="accent-royal-600" />
                            <span>
                              <b className="text-sm">{o.label}</b>
                              <span className="block text-xs text-ink-soft">{o.description} · {o.days} dia(s) úteis</span>
                            </span>
                          </span>
                          <b>{o.price ? money(o.price) : 'Grátis'}</b>
                        </label>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  { id: 'pix' as const, icon: QrCode, t: 'Pix', d: 'Aprovação imediata' },
                  { id: 'cartao' as const, icon: CreditCard, t: 'Cartão', d: 'Até 6x sem juros' },
                  { id: 'dinheiro' as const, icon: Banknote, t: 'Dinheiro', d: 'Na retirada' },
                ].map((o) => (
                  <button key={o.id} type="button" onClick={() => setPayment(o.id)} className={cls('flex flex-col items-start gap-2 rounded-2xl border-2 p-4 text-left', payment === o.id ? 'border-royal-600 bg-royal-50' : 'border-slate-200')}>
                    <o.icon className="h-6 w-6 text-royal-600" />
                    <span className="font-bold">{o.t}</span>
                    <span className="text-xs text-ink-soft">{o.d}</span>
                  </button>
                ))}
              </div>
              {errors.payment && <p className="text-sm text-rose-600">{errors.payment}</p>}
              {/* TODO(gateway de pagamento): renderizar QR Code Pix real / formulário tokenizado do gateway (ex.: Mercado Pago, Pagar.me, Stripe). */}
              {payment === 'pix' && <p className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">Após finalizar, mostraremos um QR Code Pix simulado. O pedido ficará como <b>Aguardando pagamento</b> até a confirmação.</p>}
              {payment === 'cartao' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Número do cartão" className="sm:col-span-2"><Input placeholder="0000 0000 0000 0000 (simulado)" /></Field>
                  <Field label="Validade"><Input placeholder="MM/AA" /></Field>
                  <Field label="CVV"><Input placeholder="123" /></Field>
                  <Field label="Parcelas" className="sm:col-span-2" hint="Cada parcela vira uma conta a receber com vencimento próprio.">
                    <Select value={installments} onChange={(e) => setInstallments(Number(e.target.value))}>
                      {Array.from({ length: db.settings.maxInstallments }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}x de {money(total / n)} sem juros</option>)}
                    </Select>
                  </Field>
                </div>
              )}
              {payment === 'dinheiro' && <p className="rounded-xl bg-sun-50 p-4 text-sm text-amber-800">Pagamento em dinheiro no balcão, no momento da retirada.</p>}
              <div>
                <p className="mb-2 text-sm font-bold">Cupom de desconto</p>
                <div className="flex gap-2">
                  <Input value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} placeholder="PRINT10, BEMVINDO, FRETEGRATIS" />
                  <Button
                    variant="secondary"
                    onClick={() => {
                      const chk = checkCoupon(db.coupons, couponCode, { customerId: me?.id, categoryIds: rows.map((r) => r.p.categoryId) });
                      const c = chk.coupon;
                      if (!c) return toast.error('Cupom não aplicado', chk.error);
                      if (subtotal < c.minSubtotal) return toast.error('Cupom não aplicável', `Pedido mínimo de ${money(c.minSubtotal)}.`);
                      setAppliedCoupon(c.code);
                      toast.success('Cupom aplicado', c.description);
                    }}
                  >
                    Aplicar
                  </Button>
                </div>
                {coupon && <p className="mt-1 text-xs text-emerald-600">Cupom {coupon.code} aplicado: {coupon.description}</p>}
              </div>
            </div>
          )}

          <div className="mt-8 flex justify-between gap-3 border-t border-slate-100 pt-5">
            {step > 0 ? <Button variant="ghost" icon={ArrowLeft} onClick={() => setStep((s) => s - 1)}>Voltar</Button> : <Link to="/carrinho"><Button variant="ghost" icon={ArrowLeft}>Carrinho</Button></Link>}
            {step < 2 ? (
              <Button onClick={next} icon={ArrowRight}>Continuar</Button>
            ) : (
              <Button variant="gradient" size="lg" icon={Lock} loading={submitting} onClick={finish}>Finalizar pedido</Button>
            )}
          </div>
        </Card>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <Card className="p-6">
            <h2 className="font-extrabold">Resumo do pedido</h2>
            <ul className="mt-4 space-y-3">
              {rows.map(({ ci, p, b }) => (
                <li key={ci.id} className="flex justify-between gap-3 text-sm">
                  <span>
                    <b>{p.name}</b>
                    <span className="block text-xs text-ink-soft">{b.summary.slice(0, 3).join(' · ')}</span>
                  </span>
                  <span className="font-semibold">{money(b.subtotal)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-1.5 border-t border-dashed pt-4 text-sm">
              <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div>
              <div className="flex justify-between"><dt>Entrega</dt><dd>{ship ? (ship.price ? money(ship.price) : 'Grátis') : '—'}</dd></div>
              {discount > 0 && <div className="flex justify-between text-emerald-600"><dt>Desconto ({coupon?.code})</dt><dd>− {money(discount)}</dd></div>}
            </dl>
            <div className="mt-4 flex items-end justify-between border-t pt-4">
              <span className="text-sm text-ink-soft">Total</span>
              <span className="text-2xl font-extrabold">{money(total)}</span>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
