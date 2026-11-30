import { useEffect, useState } from 'react';
import { BadgePercent, Calculator, History, Pencil, Plus, Save, Truck, Zap } from 'lucide-react';
import type { Coupon, ItemConfig, Product } from '../../types';
import { useStore } from '../../store/StoreContext';
import { Button, Card, CardHeader, Field, IconButton, Input, Modal, PageHeader, Select, Toggle } from '../../components/ui';
import { GroupsEditor, TiersEditor } from '../../components/admin/ProductForm';
import { PriceSummary, ProductConfigurator } from '../../components/ProductConfigurator';
import { useToast } from '../../components/Toast';
import { calculatePrice, defaultConfig } from '../../lib/pricing';
import { cls, fmtDate, fmtDateTime, money } from '../../lib/format';

export default function PriceRules() {
  const { db, api } = useStore();
  const toast = useToast();
  const [pid, setPid] = useState(db.products[0]?.id);
  const [draft, setDraft] = useState<Product | null>(null);
  const [sim, setSim] = useState<ItemConfig | null>(null);
  const [s, setS] = useState(db.settings);
  const [coupon, setCoupon] = useState<{ c: Coupon; isNew: boolean } | null>(null);
  const history = db.priceHistory.filter((h) => !pid || h.productId === pid);
  const saveCoupon = () => {
    if (!coupon) return;
    const c = coupon.c;
    if (!/^[A-Z0-9]{3,20}$/.test(c.code)) return toast.error('Código inválido', 'Use 3 a 20 letras maiúsculas ou números.');
    if (coupon.isNew && db.coupons.some((x) => x.code === c.code)) return toast.error('Já existe um cupom com este código');
    if (c.type !== 'shipping' && !(c.value > 0)) return toast.error('Informe o valor do desconto');
    if (c.validFrom && c.validTo && c.validTo < c.validFrom) return toast.error('A data final é anterior à inicial');
    api.saveCoupon({ ...c, description: c.description || (c.type === 'percent' ? `${c.value}% de desconto` : c.type === 'fixed' ? `${money(c.value)} de desconto` : 'Frete grátis') });
    toast.success(coupon.isNew ? 'Cupom criado' : 'Cupom atualizado', c.code);
    setCoupon(null);
  };

  useEffect(() => {
    const p = db.products.find((x) => x.id === pid);
    setDraft(p ? structuredClone(p) : null);
    setSim(p ? defaultConfig(p) : null);
  }, [pid]); // eslint-disable-line react-hooks/exhaustive-deps

  const b = draft && sim ? calculatePrice(draft, sim, { settings: s }) : null;

  return (
    <div>
      <PageHeader title="Regras de preço" subtitle="Ajuste preço base, faixas, adicionais e urgência. O simulador mostra o efeito em tempo real." crumbs={[{ label: 'Regras de preço' }]} />

      <Card className="mb-6 bg-gradient-to-r from-royal-50 via-grape-50 to-magenta-50">
        <p className="text-xs font-bold uppercase tracking-wide text-grape-700">Fórmula da calculadora</p>
        <p className="mt-2 font-mono text-xs leading-relaxed text-ink sm:text-sm">
          Preço final = <b>base</b> + <b>quantidade</b> + <b>material</b> + <b>acabamento</b> + <b>tamanho</b> + <b>urgência</b> + <b>entrega</b> − <b>cupom/desconto</b>
        </p>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Card>
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <Field label="Produto" className="min-w-[220px] flex-1">
                <Select value={pid} onChange={(e) => setPid(e.target.value)}>
                  {db.products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active ? '' : ' (inativo)'}</option>)}
                </Select>
              </Field>
              {draft && (
                <>
                  <Field label="Preço base (R$)" className="w-36"><Input type="number" step="0.01" value={draft.basePrice} onChange={(e) => setDraft({ ...draft, basePrice: Number(e.target.value) })} /></Field>
                  <Field label="Prazo (dias)" className="w-28"><Input type="number" value={draft.productionDays} onChange={(e) => setDraft({ ...draft, productionDays: Number(e.target.value) })} /></Field>
                  <Button icon={Save} onClick={() => { api.saveProduct(draft); toast.success('Regras salvas', draft.name); }}>Salvar produto</Button>
                </>
              )}
            </div>
            {draft && (
              <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
                <div>
                  <p className="mb-2 text-sm font-bold">{draft.quantityMode === 'tiers' ? 'Adicional por quantidade' : 'Preço variável'}</p>
                  <TiersEditor p={draft} onChange={setDraft} />
                </div>
                <div>
                  <p className="mb-2 text-sm font-bold">Adicionais de material, acabamento e tamanho</p>
                  <GroupsEditor p={draft} onChange={setDraft} />
                </div>
              </div>
            )}
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Urgência e entrega" icon={Zap} iconClass="bg-tangerine-50 text-tangerine-500" />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Expressa (+%)"><Input type="number" value={s.urgencyExpressPct} onChange={(e) => setS({ ...s, urgencyExpressPct: Number(e.target.value) })} /></Field>
                <Field label="Super expressa (+%)"><Input type="number" value={s.urgencySuperPct} onChange={(e) => setS({ ...s, urgencySuperPct: Number(e.target.value) })} /></Field>
                <Field label="Motoboy local (R$)"><Input type="number" value={s.localDeliveryPrice} onChange={(e) => setS({ ...s, localDeliveryPrice: Number(e.target.value) })} /></Field>
                <Field label="Frete grátis a partir de"><Input type="number" value={s.freeShippingFrom} onChange={(e) => setS({ ...s, freeShippingFrom: Number(e.target.value) })} /></Field>
              </div>
              <Button className="mt-4" variant="secondary" icon={Save} onClick={() => { api.updateSettings(s); toast.success('Regras gerais salvas'); }}>Salvar regras gerais</Button>
              <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-muted"><Truck className="h-3.5 w-3.5" /> Frete dos Correios é simulado pelo CEP.</p>
            </Card>
            <Card>
              <CardHeader title="Cupons de desconto" icon={BadgePercent} iconClass="bg-magenta-50 text-magenta-500" action={<Button size="sm" icon={Plus} onClick={() => setCoupon({ isNew: true, c: { code: '', type: 'percent', value: 10, minSubtotal: 0, description: '', active: true, used: 0 } })}>Novo</Button>} />
              <ul className="space-y-2">
                {db.coupons.map((c) => (
                  <li key={c.code} className={cls('flex items-center justify-between gap-3 rounded-xl border p-3', c.active ? 'border-slate-100' : 'border-dashed border-slate-200 opacity-60')}>
                    <div>
                      <p className="font-mono text-sm font-bold">{c.code}</p>
                      <p className="text-xs text-ink-soft">{c.description}{c.minSubtotal ? ` · mín. ${money(c.minSubtotal)}` : ''}</p>
                      <p className="text-[11px] text-ink-muted">
                        Usado {c.used}{c.usageLimit ? `/${c.usageLimit}` : ''}
                        {(c.validFrom || c.validTo) && ` · ${c.validFrom ? fmtDate(c.validFrom) : '…'} a ${c.validTo ? fmtDate(c.validTo) : '…'}`}
                        {c.categoryIds?.length ? ` · ${c.categoryIds.map((id) => db.categories.find((x) => x.id === id)?.name).join(', ')}` : ''}
                        {c.customerId && ` · cliente: ${db.customers.find((x) => x.id === c.customerId)?.name}`}
                      </p>
                    </div>
                    <IconButton icon={Pencil} label="Editar cupom" onClick={() => setCoupon({ isNew: false, c: { ...c } })} />
                    <Toggle checked={c.active} onChange={() => { api.toggleCoupon(c.code); toast.success(`Cupom ${c.code} ${c.active ? 'desativado' : 'ativado'}`); }} />
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <Card>
            <CardHeader title="Histórico de alterações de preço" subtitle="Pedidos antigos preservam o preço e a versão da tabela usada" icon={History} iconClass="bg-sun-100 text-amber-600" />
            {history.length ? (
              <ol className="space-y-3">
                {history.map((h) => (
                  <li key={h.id} className="rounded-xl border border-slate-100 p-3 text-sm">
                    <p className="flex flex-wrap items-center gap-2"><b>{h.productName}</b><span className="rounded bg-royal-50 px-1.5 text-[11px] font-semibold text-royal-700">v{h.version}</span><span className="text-xs text-ink-muted">{fmtDateTime(h.at)} · {h.user}</span></p>
                    <ul className="mt-1 list-disc pl-5 text-xs text-ink-soft">{h.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
                  </li>
                ))}
              </ol>
            ) : <p className="text-sm text-ink-soft">Nenhuma alteração registrada para este produto. Versão atual: v{draft?.priceVersion ?? 1}.</p>}
          </Card>
        </div>

        <aside className="xl:sticky xl:top-0 xl:self-start">
          <Card>
            <CardHeader title="Simulador" subtitle="Usa as regras ainda não salvas" icon={Calculator} />
            {draft && sim && b && (
              <div className="space-y-5">
                <div className="max-h-[420px] overflow-y-auto pr-1">
                  <ProductConfigurator product={draft} config={sim} onChange={setSim} />
                </div>
                <div className="rounded-2xl bg-slate-50 p-4"><PriceSummary b={b} showDelivery={false} /></div>
              </div>
            )}
          </Card>
        </aside>
      </div>

      <Modal open={!!coupon} onClose={() => setCoupon(null)} title={coupon?.isNew ? 'Novo cupom' : `Editar ${coupon?.c.code}`} footer={<><Button variant="outline" onClick={() => setCoupon(null)}>Cancelar</Button><Button onClick={saveCoupon}>Salvar</Button></>}>
        {coupon && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Código" required><Input value={coupon.c.code} disabled={!coupon.isNew} onChange={(e) => setCoupon({ ...coupon, c: { ...coupon.c, code: e.target.value.toUpperCase().replace(/\s/g, '') } })} /></Field>
            <Field label="Tipo"><Select value={coupon.c.type} onChange={(e) => setCoupon({ ...coupon, c: { ...coupon.c, type: e.target.value as Coupon['type'] } })}><option value="percent">Percentual</option><option value="fixed">Valor fixo</option><option value="shipping">Frete grátis</option></Select></Field>
            {coupon.c.type !== 'shipping' && <Field label={coupon.c.type === 'percent' ? 'Desconto (%)' : 'Desconto (R$)'}><Input type="number" value={coupon.c.value} onChange={(e) => setCoupon({ ...coupon, c: { ...coupon.c, value: Number(e.target.value) } })} /></Field>}
            <Field label="Pedido mínimo (R$)"><Input type="number" value={coupon.c.minSubtotal} onChange={(e) => setCoupon({ ...coupon, c: { ...coupon.c, minSubtotal: Number(e.target.value) } })} /></Field>
            <Field label="Válido de"><Input type="date" value={coupon.c.validFrom ?? ''} onChange={(e) => setCoupon({ ...coupon, c: { ...coupon.c, validFrom: e.target.value || undefined } })} /></Field>
            <Field label="Válido até"><Input type="date" value={coupon.c.validTo ?? ''} onChange={(e) => setCoupon({ ...coupon, c: { ...coupon.c, validTo: e.target.value || undefined } })} /></Field>
            <Field label="Limite de usos" hint="Vazio = ilimitado"><Input type="number" value={coupon.c.usageLimit ?? ''} onChange={(e) => setCoupon({ ...coupon, c: { ...coupon.c, usageLimit: e.target.value ? Number(e.target.value) : undefined } })} /></Field>
            <Field label="Uso por cliente"><Select value={coupon.c.customerId ?? ''} onChange={(e) => setCoupon({ ...coupon, c: { ...coupon.c, customerId: e.target.value || undefined } })}><option value="">Geral (qualquer cliente)</option>{db.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field group label="Restringir a categorias" className="sm:col-span-2" hint="Nenhuma marcada = vale para todo o catálogo">
              <div className="flex flex-wrap gap-2">
                {db.categories.map((cat) => {
                  const on = coupon.c.categoryIds?.includes(cat.id);
                  return <button type="button" key={cat.id} onClick={() => setCoupon({ ...coupon, c: { ...coupon.c, categoryIds: on ? coupon.c.categoryIds!.filter((x) => x !== cat.id) : [...(coupon.c.categoryIds ?? []), cat.id] } })} className={cls('rounded-full px-3 py-1 text-xs font-semibold ring-1', on ? 'bg-royal-600 text-white ring-royal-600' : 'text-ink-soft ring-slate-200')}>{cat.name}</button>;
                })}
              </div>
            </Field>
            <Field label="Descrição" className="sm:col-span-2"><Input value={coupon.c.description} onChange={(e) => setCoupon({ ...coupon, c: { ...coupon.c, description: e.target.value } })} /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
