import type { Coupon, ItemConfig, OptionChoice, PriceBreakdown, Product, Settings, Urgency } from '../types';
import { addBusinessDays, isoDate, money, number, onlyDigits, today } from './format';

/**
 * Calculadora de preços.
 *
 * Preço final = preço base
 *             + adicional de quantidade
 *             + adicional de material
 *             + adicional de acabamento
 *             + adicional de tamanho
 *             + adicional de urgência
 *             + entrega
 *             - cupom ou desconto
 *
 * IMPORTANTE (produção): este mesmo cálculo DEVE ser reexecutado no backend ao criar o pedido.
 * O front-end nunca é fonte confiável de preço. Aqui na demo o store recalcula ao finalizar o pedido.
 */

export const URGENCY: Record<Urgency, { label: string; description: string }> = {
  normal: { label: 'Normal', description: 'Prazo padrão de produção' },
  expressa: { label: 'Expressa', description: 'Metade do prazo' },
  super: { label: 'Super expressa', description: 'Pronto em 1 dia útil' },
};

export interface PriceContext {
  settings: Pick<Settings, 'urgencyExpressPct' | 'urgencySuperPct'>;
  delivery?: number;
  coupon?: Coupon | null;
}

const round = (v: number) => Math.round(v * 100) / 100;

export function defaultConfig(p: Product): ItemConfig {
  const selections: Record<string, string[]> = {};
  p.optionGroups.forEach((g) => {
    if (g.required && g.choices[0]) selections[g.id] = [g.choices[0].id];
    else selections[g.id] = [];
  });
  return {
    quantity: p.quantityMode === 'tiers' ? p.quantityTiers[0]?.qty ?? p.minQuantity : Math.max(1, p.minQuantity),
    widthCm: p.quantityMode === 'area' ? 100 : undefined,
    heightCm: p.quantityMode === 'area' ? 60 : undefined,
    pages: p.quantityMode === 'booklet' ? 40 : undefined,
    selections,
    urgency: 'normal',
  };
}

export function selectedChoices(p: Product, cfg: ItemConfig) {
  const out: { groupLabel: string; line: string; choice: OptionChoice }[] = [];
  p.optionGroups.forEach((g) => {
    const ids = cfg.selections[g.id] ?? [];
    ids.forEach((id) => {
      const c = g.choices.find((x) => x.id === id);
      if (c) out.push({ groupLabel: g.label, line: g.line, choice: c });
    });
  });
  return out;
}

export function validateConfig(p: Product, cfg: ItemConfig): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(cfg.quantity) || cfg.quantity < 1) errors.push('Informe a quantidade.');
  if (cfg.quantity < p.minQuantity) errors.push(`Quantidade mínima: ${number(p.minQuantity)} un.`);
  if (p.maxQuantity && cfg.quantity > p.maxQuantity) errors.push(`Quantidade máxima: ${number(p.maxQuantity)} un.`);
  if (p.quantityMode === 'tiers' && !p.quantityTiers.some((t) => t.qty === cfg.quantity))
    errors.push('Escolha uma das quantidades disponíveis.');
  if (p.quantityMode === 'area') {
    const w = cfg.widthCm ?? 0;
    const h = cfg.heightCm ?? 0;
    if (w < 20 || h < 20) errors.push('Largura e altura devem ter no mínimo 20 cm.');
    if (p.maxWidthCm && w > p.maxWidthCm) errors.push(`Largura máxima: ${p.maxWidthCm} cm.`);
    if (p.maxHeightCm && h > p.maxHeightCm) errors.push(`Altura máxima: ${p.maxHeightCm} cm.`);
  }
  if (p.quantityMode === 'booklet') {
    const pg = cfg.pages ?? 0;
    if (pg < 8) errors.push('A apostila precisa de pelo menos 8 páginas.');
    if (pg > 400) errors.push('Máximo de 400 páginas.');
    if (pg % 2 !== 0) errors.push('O número de páginas deve ser par (frente e verso).');
  }
  p.optionGroups.forEach((g) => {
    if (g.required && !(cfg.selections[g.id]?.length)) errors.push(`Selecione: ${g.label}.`);
  });
  return errors;
}

export function calculatePrice(p: Product, cfg: ItemConfig, ctx: PriceContext): PriceBreakdown {
  const errors = validateConfig(p, cfg);
  const qty = Math.max(0, cfg.quantity || 0);
  // Regra de arredondamento por medida: área arredondada para cima em 0,01 m², cobrança mínima de 0,25 m² por peça.
  const rawArea = p.quantityMode === 'area' ? ((cfg.widthCm ?? 0) * (cfg.heightCm ?? 0)) / 10000 : 0;
  const areaM2 = p.quantityMode === 'area' ? Math.max(MIN_AREA_M2, Math.ceil(rawArea * 100 - 1e-9) / 100) : 0;
  const pages = p.quantityMode === 'booklet' ? cfg.pages ?? 0 : 0;

  const base = p.basePrice;

  // Adicional de quantidade
  let quantity = 0;
  if (p.quantityMode === 'tiers') quantity = p.quantityTiers.find((t) => t.qty === qty)?.price ?? 0;
  else if (p.quantityMode === 'booklet') quantity = p.unitPrice * pages * qty;
  else if (p.quantityMode === 'free') quantity = p.unitPrice * qty;

  // Adicional de tamanho (área)
  let size = p.quantityMode === 'area' ? p.unitPrice * areaM2 * qty : 0;
  let material = 0;
  let finish = 0;
  let extraDays = 0;

  const mult = (c: OptionChoice) => {
    switch (c.mode) {
      case 'perUnit':
        return qty;
      case 'perM2':
        return areaM2 * qty;
      case 'perPage':
        return pages * qty;
      case 'percent':
        return 0; // calculado na segunda passada
      default:
        return 1;
    }
  };

  const summary: string[] = [];
  if (p.quantityMode === 'area') summary.push(`${cfg.widthCm} x ${cfg.heightCm} cm (${areaM2.toFixed(2)} m² cobrados)`);
  if (p.quantityMode === 'booklet') summary.push(`${pages} páginas`);
  summary.push(`${number(qty)} ${p.quantityMode === 'booklet' ? (qty === 1 ? 'exemplar' : 'exemplares') : qty === 1 ? 'unidade' : 'unidades'}`);

  const chosen = selectedChoices(p, cfg);
  const add = (line: string, v: number) => {
    if (line === 'material') material += v;
    else if (line === 'finish') finish += v;
    else size += v;
  };
  for (const s of chosen) {
    if (s.choice.mode === 'percent') continue;
    add(s.line, s.choice.price * mult(s.choice));
    extraDays += s.choice.days ?? 0;
    summary.push(`${s.groupLabel}: ${s.choice.label}`);
  }
  // Segunda passada: adicionais percentuais sobre o subtotal (antes da urgência)
  const basis = base + quantity + material + finish + size;
  for (const s of chosen) {
    if (s.choice.mode !== 'percent') continue;
    add(s.line, (basis * s.choice.price) / 100);
    extraDays += s.choice.days ?? 0;
    summary.push(`${s.groupLabel}: ${s.choice.label}`);
  }

  const beforeUrgency = base + quantity + material + finish + size;
  const pct =
    cfg.urgency === 'expressa'
      ? ctx.settings.urgencyExpressPct
      : cfg.urgency === 'super'
        ? ctx.settings.urgencySuperPct
        : 0;
  const urgency = (beforeUrgency * pct) / 100;
  if (cfg.urgency !== 'normal') summary.push(`Urgência: ${URGENCY[cfg.urgency].label}`);

  const subtotal = round(beforeUrgency + urgency);
  const delivery = round(ctx.delivery ?? 0);

  let discount = 0;
  const c = ctx.coupon;
  if (c && c.active && subtotal >= c.minSubtotal) {
    if (c.type === 'percent') discount = (subtotal * c.value) / 100;
    else if (c.type === 'fixed') discount = Math.min(c.value, subtotal);
    else if (c.type === 'shipping') discount = delivery;
  }

  const total = round(Math.max(0, subtotal + delivery - discount));
  const normalDays = p.productionDays + extraDays;
  const days = cfg.urgency === 'super' ? 1 : cfg.urgency === 'expressa' ? Math.max(1, Math.ceil(normalDays / 2)) : normalDays;

  return {
    base: round(base),
    quantity: round(quantity),
    material: round(material),
    finish: round(finish),
    size: round(size),
    urgency: round(urgency),
    delivery,
    discount: round(discount),
    subtotal,
    total,
    days,
    unitPrice: qty > 0 ? round(subtotal / qty) : 0,
    errors,
    summary,
  };
}

export const MIN_AREA_M2 = 0.25;

/** Data estimada pulando fins de semana e datas bloqueadas (feriados, recesso). */
export function productionDeadline(days: number, blocked: string[] = []) {
  return addBusinessDays(today(), days, blocked);
}

/** Menor preço possível para vitrines ("a partir de"). */
export function startingPrice(p: Product, settings: PriceContext['settings']) {
  return calculatePrice(p, defaultConfig(p), { settings }).subtotal;
}

export interface ShippingOption {
  id: 'retirada' | 'motoboy' | 'pac' | 'sedex';
  label: string;
  price: number;
  days: number;
  description: string;
}

/**
 * Frete simulado a partir do CEP.
 * TODO(produção): integrar API de frete (Correios, Melhor Envio, Frenet...) no backend.
 */
export function estimateShipping(cep: string, subtotal: number, s: Pick<Settings, 'localDeliveryPrice' | 'freeShippingFrom'>): ShippingOption[] {
  const d = onlyDigits(cep);
  const opts: ShippingOption[] = [
    { id: 'retirada', label: 'Retirada na loja', price: 0, days: 0, description: 'Rua das Gráficas, 120 — Centro' },
  ];
  if (d.length !== 8) return opts;
  const region = Number(d[0]);
  const local = d.startsWith('01') || d.startsWith('02') || d.startsWith('03') || d.startsWith('04') || d.startsWith('05');
  if (local) {
    opts.push({
      id: 'motoboy',
      label: 'Motoboy (entrega local)',
      price: subtotal >= s.freeShippingFrom ? 0 : s.localDeliveryPrice,
      days: 1,
      description: subtotal >= s.freeShippingFrom ? `Grátis acima de ${money(s.freeShippingFrom)}` : 'Entrega no mesmo dia útil',
    });
  }
  const dist = region + 1; // quanto maior o 1º dígito do CEP, mais distante (simulação)
  opts.push({ id: 'pac', label: 'Correios PAC', price: round(18 + dist * 4.5 + subtotal * 0.01), days: 3 + dist, description: 'Entrega econômica' });
  opts.push({ id: 'sedex', label: 'Correios SEDEX', price: round(29 + dist * 7.2 + subtotal * 0.015), days: 1 + Math.ceil(dist / 2), description: 'Entrega rápida' });
  return opts;
}

export function findCoupon(coupons: Coupon[], code: string) {
  return checkCoupon(coupons, code).coupon;
}

/** Valida cupom: ativo, vigência, limite de uso, cliente e categorias. */
export function checkCoupon(coupons: Coupon[], code: string, ctx: { customerId?: string; categoryIds?: string[] } = {}): { coupon: Coupon | null; error?: string } {
  const c = coupons.find((x) => x.code.toUpperCase() === code.trim().toUpperCase());
  if (!c || !c.active) return { coupon: null, error: 'Cupom inválido ou inativo.' };
  const t = isoDate(today());
  if (c.validFrom && t < c.validFrom) return { coupon: null, error: `Cupom válido a partir de ${c.validFrom.split('-').reverse().join('/')}.` };
  if (c.validTo && t > c.validTo) return { coupon: null, error: 'Cupom expirado.' };
  if (c.usageLimit && c.used >= c.usageLimit) return { coupon: null, error: 'Limite de uso do cupom atingido.' };
  if (c.customerId && ctx.customerId && c.customerId !== ctx.customerId) return { coupon: null, error: 'Cupom exclusivo de outro cliente.' };
  if (c.categoryIds?.length && ctx.categoryIds && !ctx.categoryIds.some((x) => c.categoryIds!.includes(x)))
    return { coupon: null, error: 'Cupom não vale para os produtos do carrinho.' };
  return { coupon: c };
}

/** `eligible`: parte do subtotal das categorias aceitas pelo cupom (padrão = subtotal inteiro). */
export function couponDiscount(c: Coupon | null, subtotal: number, shipping: number, eligible = subtotal) {
  if (!c || subtotal < c.minSubtotal) return 0;
  if (c.type === 'percent') return round((eligible * c.value) / 100);
  if (c.type === 'fixed') return Math.min(c.value, eligible);
  return shipping;
}
