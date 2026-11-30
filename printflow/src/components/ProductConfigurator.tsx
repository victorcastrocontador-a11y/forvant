import { Check, Clock, Info, Minus, Plus, Zap } from 'lucide-react';
import type { ItemConfig, PriceBreakdown, Product, Urgency } from '../types';
import { cls, fmtDate, isoDate, money, number } from '../lib/format';
import { productionDeadline, URGENCY } from '../lib/pricing';
import { useStore } from '../store/StoreContext';
import { Tooltip } from './ui';

function modeHint(mode: string, price: number) {
  if (price === 0) return 'incluso';
  if (mode === 'perUnit') return `+ ${money(price)}/un`;
  if (mode === 'perM2') return `+ ${money(price)}/m²`;
  if (mode === 'perPage') return `+ ${money(price)}/pág.`;
  if (mode === 'percent') return `+ ${price}% do subtotal`;
  return `+ ${money(price)}`;
}

function NumberStepper({ value, onChange, min = 1, step = 1, suffix, label }: { value: number; onChange: (v: number) => void; min?: number; step?: number; suffix?: string; label: string }) {
  return (
    <div className="flex h-11 items-center rounded-xl border border-slate-200 bg-white">
      <button type="button" aria-label={`Diminuir ${label}`} className="flex h-full w-10 items-center justify-center text-ink-soft hover:text-royal-600" onClick={() => onChange(Math.max(min, value - step))}>
        <Minus className="h-4 w-4" />
      </button>
      <input
        aria-label={label}
        type="number"
        inputMode="numeric"
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-full w-full min-w-0 bg-transparent text-center text-sm font-semibold text-ink focus:outline-none"
      />
      {suffix && <span className="pr-1 text-xs text-ink-muted">{suffix}</span>}
      <button type="button" aria-label={`Aumentar ${label}`} className="flex h-full w-10 items-center justify-center text-ink-soft hover:text-royal-600" onClick={() => onChange(value + step)}>
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

export function ProductConfigurator({ product: p, config, onChange, showErrors, errors = [] }: { product: Product; config: ItemConfig; onChange: (c: ItemConfig) => void; showErrors?: boolean; errors?: string[] }) {
  const { db } = useStore();
  const set = (patch: Partial<ItemConfig>) => onChange({ ...config, ...patch });
  const toggle = (groupId: string, choiceId: string, multi?: boolean, required?: boolean) => {
    const cur = config.selections[groupId] ?? [];
    let next: string[];
    if (multi) next = cur.includes(choiceId) ? cur.filter((x) => x !== choiceId) : [...cur, choiceId];
    else next = cur.includes(choiceId) && !required ? [] : [choiceId];
    set({ selections: { ...config.selections, [groupId]: next } });
  };

  const urgencyPct: Record<Urgency, number> = { normal: 0, expressa: db.settings.urgencyExpressPct, super: db.settings.urgencySuperPct };

  return (
    <div className="space-y-6">
      {/* Quantidade / dimensões */}
      {p.quantityMode === 'tiers' && (
        <div>
          <p className="mb-2 text-sm font-bold text-ink">
            Quantidade <span className="text-magenta-500">*</span>
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {p.quantityTiers.map((t) => (
              <button
                type="button"
                key={t.qty}
                onClick={() => set({ quantity: t.qty })}
                className={cls(
                  'rounded-xl border-2 px-3 py-2.5 text-left transition',
                  config.quantity === t.qty ? 'border-royal-600 bg-royal-50 shadow-sm' : 'border-slate-200 bg-white hover:border-royal-200',
                )}
              >
                <span className="block text-sm font-bold text-ink">{number(t.qty)} un</span>
                <span className="text-[11px] text-ink-soft">{t.price ? `+ ${money(t.price)}` : 'quantidade base'}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {p.quantityMode === 'area' && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <p className="mb-2 text-sm font-bold text-ink">Largura (cm) *</p>
            <NumberStepper label="largura" value={config.widthCm ?? 0} step={10} min={20} onChange={(v) => set({ widthCm: v })} />
          </div>
          <div>
            <p className="mb-2 text-sm font-bold text-ink">Altura (cm) *</p>
            <NumberStepper label="altura" value={config.heightCm ?? 0} step={10} min={20} onChange={(v) => set({ heightCm: v })} />
          </div>
          <div>
            <p className="mb-2 text-sm font-bold text-ink">Quantidade *</p>
            <NumberStepper label="quantidade" value={config.quantity} onChange={(v) => set({ quantity: v })} />
          </div>
          <p className="flex items-center gap-1.5 text-xs text-ink-soft sm:col-span-3">
            <Info className="h-3.5 w-3.5" /> Área: {(((config.widthCm ?? 0) * (config.heightCm ?? 0)) / 10000).toFixed(2)} m² por peça · {money(p.unitPrice)}/m²
            {p.maxWidthCm && ` · máx. ${p.maxWidthCm} x ${p.maxHeightCm} cm`}
          </p>
        </div>
      )}

      {p.quantityMode === 'booklet' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-2 text-sm font-bold text-ink">Número de páginas *</p>
            <NumberStepper label="páginas" value={config.pages ?? 0} step={4} min={8} suffix="pág." onChange={(v) => set({ pages: v })} />
          </div>
          <div>
            <p className="mb-2 text-sm font-bold text-ink">Exemplares *</p>
            <NumberStepper label="exemplares" value={config.quantity} step={10} onChange={(v) => set({ quantity: v })} suffix="un" />
          </div>
          <p className="flex items-center gap-1.5 text-xs text-ink-soft sm:col-span-2">
            <Info className="h-3.5 w-3.5" /> Impressão: {money(p.unitPrice)} por página · total de {number((config.pages ?? 0) * config.quantity)} páginas impressas
          </p>
        </div>
      )}

      {p.quantityMode === 'free' && (
        <div className="max-w-xs">
          <p className="mb-2 text-sm font-bold text-ink">Quantidade *</p>
          <NumberStepper label="quantidade" value={config.quantity} onChange={(v) => set({ quantity: v })} />
        </div>
      )}

      {/* Grupos de opções */}
      {p.optionGroups.map((g) => (
        <div key={g.id}>
          <p className="mb-2 text-sm font-bold text-ink">
            {g.label} {g.required ? <span className="text-magenta-500">*</span> : <span className="text-xs font-medium text-ink-muted">(opcional{g.multi ? ', múltipla escolha' : ''})</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            {g.choices.map((c) => {
              const on = (config.selections[g.id] ?? []).includes(c.id);
              return (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => toggle(g.id, c.id, g.multi, g.required)}
                  aria-pressed={on}
                  className={cls(
                    'group flex items-center gap-2 rounded-xl border-2 px-3 py-2 text-left text-sm transition',
                    on ? 'border-royal-600 bg-royal-50 text-royal-800' : 'border-slate-200 bg-white text-ink hover:border-royal-200',
                  )}
                >
                  <span className={cls('flex h-4 w-4 items-center justify-center rounded-full border', on ? 'border-royal-600 bg-royal-600 text-white' : 'border-slate-300')}>
                    {on && <Check className="h-3 w-3" />}
                  </span>
                  <span>
                    <span className="block font-semibold leading-tight">{c.label}</span>
                    <span className="text-[11px] text-ink-soft">
                      {modeHint(c.mode, c.price)}
                      {c.days ? ` · +${c.days} dia${c.days > 1 ? 's' : ''}` : ''}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {/* Urgência */}
      <div>
        <p className="mb-2 text-sm font-bold text-ink">Urgência</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {(Object.keys(URGENCY) as Urgency[]).map((u) => (
            <button
              type="button"
              key={u}
              onClick={() => set({ urgency: u })}
              className={cls(
                'flex items-start gap-2 rounded-xl border-2 p-3 text-left transition',
                config.urgency === u ? 'border-tangerine-500 bg-tangerine-50' : 'border-slate-200 bg-white hover:border-tangerine-500/40',
              )}
            >
              {u === 'normal' ? <Clock className="mt-0.5 h-4 w-4 text-ink-soft" /> : <Zap className="mt-0.5 h-4 w-4 text-tangerine-500" />}
              <span>
                <span className="block text-sm font-semibold text-ink">{URGENCY[u].label}</span>
                <span className="text-[11px] text-ink-soft">
                  {URGENCY[u].description}
                  {urgencyPct[u] ? ` · +${urgencyPct[u]}%` : ''}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {showErrors && errors.length > 0 && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          <p className="font-semibold">Revise os campos obrigatórios:</p>
          <ul className="mt-1 list-disc pl-5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function PriceSummary({ b, showDelivery = true, compact }: { b: PriceBreakdown; showDelivery?: boolean; compact?: boolean }) {
  const rows: [string, number, string?][] = [
    ['Preço base', b.base],
    ['Adicional de quantidade', b.quantity],
    ['Adicional de material', b.material],
    ['Adicional de acabamento', b.finish],
    ['Adicional de tamanho', b.size],
    ['Adicional de urgência', b.urgency],
  ];
  if (showDelivery) rows.push(['Entrega', b.delivery]);
  const { db } = useStore();
  const deadline = productionDeadline(b.days, db.settings.blockedDates);
  return (
    <div className={cls('space-y-3', compact && 'text-xs')}>
      <dl className="space-y-1.5 text-sm">
        {rows.map(([l, v]) => (
          <div key={l} className={cls('flex justify-between', v === 0 && 'text-ink-muted')}>
            <dt>{l}</dt>
            <dd className="font-medium tabular-nums">{v === 0 ? '—' : `+ ${money(v)}`}</dd>
          </div>
        ))}
        {b.discount > 0 && (
          <div className="flex justify-between text-emerald-600">
            <dt>Cupom / desconto</dt>
            <dd className="font-semibold tabular-nums">− {money(b.discount)}</dd>
          </div>
        )}
      </dl>
      <div className="flex items-end justify-between border-t border-dashed border-slate-200 pt-3">
        <div>
          <p className="text-xs text-ink-soft">Total</p>
          <p className="text-2xl font-extrabold tracking-tight text-ink">{money(b.total)}</p>
          <p className="text-[11px] text-ink-muted">{money(b.unitPrice)} por unidade</p>
        </div>
        <Tooltip label="Dias úteis após aprovação da arte" align="end">
          <div className="rounded-xl bg-sun-100 px-3 py-2 text-right">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">Pronto em</p>
            <p className="text-sm font-extrabold text-ink">
              {b.days} dia{b.days > 1 ? 's' : ''} út.
            </p>
            <p className="text-[10px] text-ink-soft">{fmtDate(isoDate(deadline))}</p>
          </div>
        </Tooltip>
      </div>
    </div>
  );
}
