import { useEffect, useState } from 'react';
import { BadgePercent, Calculator, Save, Truck, Zap } from 'lucide-react';
import type { ItemConfig, Product } from '../../types';
import { useStore } from '../../store/StoreContext';
import { Button, Card, CardHeader, Field, Input, PageHeader, Select, Toggle } from '../../components/ui';
import { GroupsEditor, TiersEditor } from '../../components/admin/ProductForm';
import { PriceSummary, ProductConfigurator } from '../../components/ProductConfigurator';
import { useToast } from '../../components/Toast';
import { calculatePrice, defaultConfig } from '../../lib/pricing';
import { cls, money } from '../../lib/format';

export default function PriceRules() {
  const { db, api } = useStore();
  const toast = useToast();
  const [pid, setPid] = useState(db.products[0]?.id);
  const [draft, setDraft] = useState<Product | null>(null);
  const [sim, setSim] = useState<ItemConfig | null>(null);
  const [s, setS] = useState(db.settings);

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

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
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
              <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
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
              <CardHeader title="Cupons de desconto" icon={BadgePercent} iconClass="bg-magenta-50 text-magenta-500" />
              <ul className="space-y-2">
                {db.coupons.map((c) => (
                  <li key={c.code} className={cls('flex items-center justify-between gap-3 rounded-xl border p-3', c.active ? 'border-slate-100' : 'border-dashed border-slate-200 opacity-60')}>
                    <div>
                      <p className="font-mono text-sm font-bold">{c.code}</p>
                      <p className="text-xs text-ink-soft">{c.description}{c.minSubtotal ? ` · mín. ${money(c.minSubtotal)}` : ''}</p>
                    </div>
                    <Toggle checked={c.active} onChange={() => { api.toggleCoupon(c.code); toast.success(`Cupom ${c.code} ${c.active ? 'desativado' : 'ativado'}`); }} />
                  </li>
                ))}
              </ul>
            </Card>
          </div>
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
    </div>
  );
}
