import { useState } from 'react';
import { ImagePlus, Plus, Trash2 } from 'lucide-react';
import type { OptionGroup, PriceLine, PriceMode, Product, QuantityMode } from '../../types';
import { OFFSET_PERM, useCurrentUser, useStore } from '../../store/StoreContext';
import { CHANNEL_LABEL } from '../../lib/offsetQuote';
import { Button, Field, IconButton, Input, Select, Tabs, Textarea, Toggle } from '../ui';
import { ProductArt } from '../ProductArt';
import { useToast } from '../Toast';
import { uid } from '../../lib/format';

const modeLabel: Record<PriceMode, string> = { fixed: 'Valor fixo', perUnit: 'Por unidade', perM2: 'Por m²', perPage: 'Por página', percent: '% do subtotal' };
const lineLabel: Record<PriceLine, string> = { material: 'Material', finish: 'Acabamento', size: 'Tamanho' };
const qtyModeLabel: Record<QuantityMode, string> = { tiers: 'Faixas de quantidade', area: 'Área (largura x altura)', booklet: 'Páginas x exemplares', free: 'Quantidade livre' };

export function TiersEditor({ p, onChange }: { p: Product; onChange: (p: Product) => void }) {
  if (p.quantityMode !== 'tiers')
    return (
      <Field label={p.quantityMode === 'area' ? 'Preço por m² (R$)' : p.quantityMode === 'booklet' ? 'Preço por página impressa (R$)' : 'Preço por unidade (R$)'}>
        <Input type="number" step="0.01" value={p.unitPrice} onChange={(e) => onChange({ ...p, unitPrice: Number(e.target.value) })} />
      </Field>
    );
  const set = (i: number, k: 'qty' | 'price', v: number) => onChange({ ...p, quantityTiers: p.quantityTiers.map((t, j) => (j === i ? { ...t, [k]: v } : t)) });
  return (
    <div>
      <div className="mb-2 grid grid-cols-[minmax(0,1fr)_1fr_36px] gap-2 text-[11px] font-semibold uppercase text-ink-muted">
        <span>Quantidade</span>
        <span>Adicional (R$)</span>
        <span />
      </div>
      <div className="space-y-2">
        {p.quantityTiers.map((t, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_1fr_36px] gap-2">
            <Input type="number" value={t.qty} onChange={(e) => set(i, 'qty', Number(e.target.value))} aria-label="Quantidade da faixa" />
            <Input type="number" step="0.01" value={t.price} onChange={(e) => set(i, 'price', Number(e.target.value))} aria-label="Adicional da faixa" />
            <IconButton icon={Trash2} label="Remover faixa" onClick={() => onChange({ ...p, quantityTiers: p.quantityTiers.filter((_, j) => j !== i) })} />
          </div>
        ))}
      </div>
      <Button size="sm" variant="ghost" icon={Plus} className="mt-2" onClick={() => onChange({ ...p, quantityTiers: [...p.quantityTiers, { qty: (p.quantityTiers.at(-1)?.qty ?? 0) * 2 || 100, price: 0 }] })}>
        Adicionar faixa
      </Button>
    </div>
  );
}

export function GroupsEditor({ p, onChange }: { p: Product; onChange: (p: Product) => void }) {
  const setGroup = (gi: number, g: OptionGroup) => onChange({ ...p, optionGroups: p.optionGroups.map((x, j) => (j === gi ? g : x)) });
  return (
    <div className="space-y-4">
      {p.optionGroups.map((g, gi) => (
        <div key={g.id} className="rounded-2xl border border-slate-200 p-4">
          <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_150px_auto_auto_36px] sm:items-center">
            <Input value={g.label} onChange={(e) => setGroup(gi, { ...g, label: e.target.value })} aria-label="Nome do grupo" className="font-semibold" />
            <Select value={g.line} onChange={(e) => setGroup(gi, { ...g, line: e.target.value as PriceLine })} aria-label="Linha de cálculo">
              {Object.entries(lineLabel).map(([k, v]) => <option key={k} value={k}>Adicional de {v.toLowerCase()}</option>)}
            </Select>
            <Toggle checked={g.required} onChange={(v) => setGroup(gi, { ...g, required: v })} label="Obrigatório" />
            <Toggle checked={!!g.multi} onChange={(v) => setGroup(gi, { ...g, multi: v })} label="Múltiplo" />
            <IconButton icon={Trash2} label="Remover grupo" onClick={() => onChange({ ...p, optionGroups: p.optionGroups.filter((_, j) => j !== gi) })} />
          </div>
          <div className="space-y-2">
            {g.choices.map((c, ci) => {
              const setC = (patch: Partial<typeof c>) => setGroup(gi, { ...g, choices: g.choices.map((x, j) => (j === ci ? { ...x, ...patch } : x)) });
              return (
                <div key={c.id} className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_110px_130px_80px_36px]">
                  <Input value={c.label} onChange={(e) => setC({ label: e.target.value })} aria-label="Opção" className="col-span-2 sm:col-span-1" />
                  <Input type="number" step="0.01" value={c.price} onChange={(e) => setC({ price: Number(e.target.value) })} aria-label="Preço" />
                  <Select value={c.mode} onChange={(e) => setC({ mode: e.target.value as PriceMode })} aria-label="Cobrança">
                    {Object.entries(modeLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                  <Input type="number" value={c.days ?? 0} onChange={(e) => setC({ days: Number(e.target.value) })} aria-label="Dias extras" title="Dias extras" />
                  <IconButton icon={Trash2} label="Remover opção" onClick={() => setGroup(gi, { ...g, choices: g.choices.filter((_, j) => j !== ci) })} />
                </div>
              );
            })}
            <p className="text-[11px] text-ink-muted">Colunas: opção · preço · forma de cobrança · dias extras de produção</p>
          </div>
          <Button size="sm" variant="ghost" icon={Plus} className="mt-2" onClick={() => setGroup(gi, { ...g, choices: [...g.choices, { id: uid('op'), label: 'Nova opção', price: 0, mode: 'fixed' }] })}>
            Adicionar opção
          </Button>
        </div>
      ))}
      <Button variant="secondary" icon={Plus} onClick={() => onChange({ ...p, optionGroups: [...p.optionGroups, { id: uid('g'), label: 'Novo grupo', line: 'finish', required: false, choices: [{ id: uid('op'), label: 'Opção', price: 0, mode: 'fixed' }] }] })}>
        Adicionar grupo de opções
      </Button>
    </div>
  );
}

export function ProductForm({ value, onChange, errors }: { value: Product; onChange: (p: Product) => void; errors: Record<string, string> }) {
  const { db } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const [tab, setTab] = useState<'info' | 'preco' | 'opcoes'>('info');
  const p = value;
  const set = <K extends keyof Product>(k: K, v: Product[K]) => onChange({ ...p, [k]: v });

  const onImage = (f?: File) => {
    if (!f) return;
    // TODO(armazenamento de arquivos): subir a imagem para o storage/CDN e salvar apenas a URL.
    if (f.size > 400 * 1024) return toast.error('Imagem muito grande', 'Na demo, use imagens de até 400 KB (ficam no LocalStorage).');
    const r = new FileReader();
    r.onload = () => set('image', r.result as string);
    r.readAsDataURL(f);
  };

  return (
    <div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'info', label: 'Informações básicas' }, { id: 'preco', label: 'Preço e quantidades' }, { id: 'opcoes', label: `Opções (${p.optionGroups.length})` }]} />
      <div className="mt-5">
        {tab === 'info' && (
          <div className="grid gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
            <div>
              <div className="aspect-[13/10] overflow-hidden rounded-2xl border border-slate-100"><ProductArt kind={p.art} image={p.image} /></div>
              <label className="mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-royal-50 py-2 text-xs font-semibold text-royal-700 hover:bg-royal-100">
                <ImagePlus className="h-4 w-4" /> Alterar imagem
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => onImage(e.target.files?.[0])} />
              </label>
              {p.image && <button className="mt-1 w-full text-center text-[11px] text-rose-600" onClick={() => set('image', undefined)}>Remover imagem</button>}
              <Field label="Ilustração padrão" className="mt-3">
                <Select value={p.art} onChange={(e) => set('art', e.target.value as Product['art'])}>
                  {['card', 'flyer', 'sticker', 'banner', 'booklet', 'invite', 'menu', 'sign'].map((a) => <option key={a}>{a}</option>)}
                </Select>
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nome do produto" required error={errors.name} className="sm:col-span-2"><Input value={p.name} onChange={(e) => set('name', e.target.value)} invalid={!!errors.name} /></Field>
              <Field label="Categoria" required>
                <Select value={p.categoryId} onChange={(e) => set('categoryId', e.target.value)}>
                  {db.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
              <Field label="Canal de venda" hint={OFFSET_PERM.channels(user.role) ? (p.productionType === 'Offset' && p.channel !== 'whatsapp_interno' ? 'Atenção: Offset é orçado no atendimento; o padrão é WhatsApp interno.' : p.channel === 'whatsapp_interno' ? 'Não aparece na loja, busca, carrinho nem checkout.' : undefined) : 'Somente o Administrador altera o canal.'}>
                <Select aria-label="Canal de venda" value={p.channel} disabled={!OFFSET_PERM.channels(user.role)} onChange={(e) => set('channel', e.target.value as Product['channel'])}>
                  {(Object.keys(CHANNEL_LABEL) as Product['channel'][]).map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}
                </Select>
              </Field>
              <Field label="Tipo de produção">
                <Select aria-label="Tipo de produção" value={p.productionType} disabled={!OFFSET_PERM.channels(user.role)} onChange={(e) => { const t = e.target.value as Product['productionType']; onChange({ ...p, productionType: t, channel: t === 'Offset' && !p.id ? 'whatsapp_interno' : p.channel }); }}>
                  {(['Digital', 'Offset', 'Grande formato', 'Acabamento', 'Personalizado'] as const).map((t) => <option key={t}>{t}</option>)}
                </Select>
              </Field>
              <Field label="Prazo de produção (dias úteis)" required error={errors.productionDays}><Input type="number" value={p.productionDays} onChange={(e) => set('productionDays', Number(e.target.value))} /></Field>
              <Field label="Slug (URL pública)" hint={`/produto/${p.slug || p.id || '…'}`}><Input value={p.slug} onChange={(e) => set('slug', e.target.value.toLowerCase().normalize('NFD').replace(/[^a-z0-9-]+/g, '-'))} /></Field>
              <Field label="Ordem de exibição"><Input type="number" value={p.displayOrder} onChange={(e) => set('displayOrder', Number(e.target.value))} /></Field>
              <Field label="Gabarito para download" hint="Arquivo com área de corte e sangria (simulado)" className="sm:col-span-2">
                <label className="flex h-10 cursor-pointer items-center gap-2 truncate rounded-xl border border-dashed border-slate-300 px-3 text-sm text-ink-soft hover:border-royal-300">
                  {p.template ?? 'Selecionar arquivo PDF'}
                  <input type="file" accept=".pdf,.ai,.cdr" className="sr-only" onChange={(e) => set('template', e.target.files?.[0]?.name)} />
                </label>
              </Field>
              <Field label="Resumo curto" className="sm:col-span-2"><Input value={p.shortDescription} onChange={(e) => set('shortDescription', e.target.value)} /></Field>
              <Field label="Descrição" className="sm:col-span-2" hint={`${p.description.length}/500`}><Textarea value={p.description} maxLength={500} onChange={(e) => set('description', e.target.value)} /></Field>
              <Field label="Observações internas" className="sm:col-span-2" hint="Visível só para a equipe"><Textarea className="min-h-[60px]" value={p.internalNotes} onChange={(e) => set('internalNotes', e.target.value)} /></Field>
              <div className="flex flex-wrap gap-6 sm:col-span-2">
                <Toggle checked={p.active} onChange={(v) => set('active', v)} label={p.active ? 'Ativo na loja' : 'Inativo'} />
                <Toggle checked={p.featured} onChange={(v) => set('featured', v)} label="Destaque na home" />
              </div>
            </div>
          </div>
        )}
        {tab === 'preco' && (
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-4">
              <Field label="Preço base (R$)" required error={errors.basePrice}><Input type="number" step="0.01" value={p.basePrice} onChange={(e) => set('basePrice', Number(e.target.value))} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Quantidade mínima" required><Input type="number" value={p.minQuantity} onChange={(e) => set('minQuantity', Number(e.target.value))} /></Field>
                <Field label="Quantidade máxima" hint="Vazio = sem limite"><Input type="number" value={p.maxQuantity ?? ''} onChange={(e) => set('maxQuantity', e.target.value ? Number(e.target.value) : undefined)} /></Field>
              </div>
              <p className="rounded-xl bg-slate-50 p-3 text-xs text-ink-soft">Versão atual da tabela de preço: <b>v{p.priceVersion}</b>. Ao salvar mudanças de preço, uma nova versão é criada e registrada no histórico; pedidos antigos mantêm o valor original.</p>
              <Field label="Modo de quantidade">
                <Select value={p.quantityMode} onChange={(e) => set('quantityMode', e.target.value as QuantityMode)}>
                  {Object.entries(qtyModeLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
              {p.quantityMode === 'area' && (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Largura máx. (cm)"><Input type="number" value={p.maxWidthCm ?? 0} onChange={(e) => set('maxWidthCm', Number(e.target.value))} /></Field>
                  <Field label="Altura máx. (cm)"><Input type="number" value={p.maxHeightCm ?? 0} onChange={(e) => set('maxHeightCm', Number(e.target.value))} /></Field>
                </div>
              )}
            </div>
            <div>
              <p className="mb-2 text-sm font-bold">{p.quantityMode === 'tiers' ? 'Faixas de quantidade' : 'Preço variável'}</p>
              <TiersEditor p={p} onChange={onChange} />
              {errors.tiers && <p className="mt-2 text-xs text-rose-600">{errors.tiers}</p>}
            </div>
          </div>
        )}
        {tab === 'opcoes' && <GroupsEditor p={p} onChange={onChange} />}
      </div>
    </div>
  );
}

export function validateProduct(p: Product) {
  const e: Record<string, string> = {};
  if (p.name.trim().length < 3) e.name = 'Informe o nome do produto.';
  if (!(p.basePrice >= 0)) e.basePrice = 'Preço base inválido.';
  if (!(p.productionDays >= 1)) e.productionDays = 'Mínimo de 1 dia.';
  if (p.quantityMode === 'tiers' && !p.quantityTiers.length) e.tiers = 'Cadastre pelo menos uma faixa de quantidade.';
  return e;
}
