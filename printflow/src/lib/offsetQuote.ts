import type { DbState, OffsetQuote, OffsetQuoteCalc, OffsetQuoteInput, Product } from '../types';
import { round2 } from './accounting';
import { calcOffset, costFor, validateOp, type FieldError } from './production';
import { fmtDate } from './format';

/**
 * Orçamento Offset restrito ao atendimento via WhatsApp (seção 25).
 * TODO(backend): o cálculo roda no servidor; o cliente recebe apenas o resumo (sem custos e margem).
 */

/** Produto visível na loja pública (home, categorias, busca, carrinho e checkout). */
export const isPublic = (p: Product) => p.active && p.channel !== 'whatsapp_interno';
/** Produto disponível para o atendimento (orçamentos pelo WhatsApp). */
export const isForAttendance = (p: Product) => p.active && p.channel !== 'site_publico';
export const isOffset = (p?: Product) => p?.productionType === 'Offset';

export const CHANNEL_LABEL: Record<Product['channel'], string> = {
  site_publico: 'Site público',
  whatsapp_interno: 'WhatsApp interno',
  ambos: 'Site e WhatsApp',
};

export function defaultQuoteInput(d: DbState, p: Product): OffsetQuoteInput {
  const s = p.offset;
  return {
    productId: p.id,
    quantity: p.quantityTiers[0]?.qty ?? p.minQuantity,
    materialId: s?.materialId ?? '',
    sheetW: s?.sheetW ?? 0,
    sheetH: s?.sheetH ?? 0,
    openW: s?.openW ?? 0,
    openH: s?.openH ?? 0,
    colorsFront: s?.colorsFront ?? 4,
    colorsBack: s?.colorsBack ?? 0,
    impositions: s?.impositions ?? 1,
    machineId: s?.machineId ?? d.machines.find((m) => m.active)?.id ?? '',
    finishing: s?.finishing ?? [],
    productionDays: p.productionDays,
    marginPct: d.opConfig.defaultMarginPct,
    notes: '',
  };
}

/** Memória de cálculo: tiragem, acerto, chapas, custo estimado, margem e preço final. */
export function calcQuote(d: DbState, i: OffsetQuoteInput): OffsetQuoteCalc {
  const spec = d.products.find((p) => p.id === i.productId)?.offset;
  const c = calcOffset({ quantity: i.quantity, impositions: i.impositions, colorsFront: i.colorsFront, colorsBack: i.colorsBack, spoilagePct: spec?.spoilagePct ?? 3, setupSheetsPerPlate: spec?.setupSheetsPerPlate ?? 10 });
  const k = costFor(d, { materialId: i.materialId, machineId: i.machineId, sheets: c.sheets, spoilageSheets: c.spoilageSheets, plates: c.plates, finishing: i.finishing });
  const m = Math.min(Math.max(i.marginPct, 0), 90) / 100;
  const price = k.total > 0 ? round2(k.total / (1 - m)) : 0;
  return {
    sheets: c.sheets,
    spoilageSheets: c.spoilageSheets,
    plates: c.plates,
    hours: k.hours,
    material: k.material,
    platesCost: k.plates,
    machine: k.machine,
    finishing: k.finishing,
    cost: k.total,
    price,
    unitPrice: i.quantity > 0 ? Math.round((price / i.quantity) * 10000) / 10000 : 0,
    marginValue: round2(price - k.total),
  };
}

/** Validação técnica e comercial do orçamento (mesmas regras de formato da OP). */
export function validateQuote(d: DbState, i: OffsetQuoteInput, opts: { canBelowMin: boolean }): FieldError[] {
  const product = d.products.find((p) => p.id === i.productId);
  const e: FieldError[] = [];
  if (!product) return [{ field: 'productId', message: 'Selecione o produto técnico.' }];
  if (!isOffset(product)) e.push({ field: 'productId', message: 'O Orçamento Offset aceita apenas produtos com tipo de produção Offset.' });
  const c = calcOffset({ quantity: i.quantity, impositions: i.impositions, colorsFront: i.colorsFront, colorsBack: i.colorsBack, spoilagePct: 0, setupSheetsPerPlate: 0 });
  const tech = validateOp(d, {
    orderId: 'orc', customerName: 'x', productName: product.name, productId: product.id, quantity: i.quantity, dueDate: 'x', materialId: i.materialId,
    sheetW: i.sheetW, sheetH: i.sheetH, openW: i.openW, openH: i.openH, colorsFront: i.colorsFront, colorsBack: i.colorsBack, impositions: i.impositions,
    sheets: c.sheets || 1, finishing: i.finishing, sector: 'x', machineId: i.machineId, art: { revisions: [], pendingJustification: 'x' },
  });
  e.push(...tech);
  const mach = d.machines.find((m) => m.id === i.machineId);
  if (!mach) e.push({ field: 'machineId', message: 'Máquina é obrigatória no orçamento.' });
  if (!Number.isInteger(i.productionDays) || i.productionDays < 1) e.push({ field: 'productionDays', message: 'Prazo de produção deve ser um inteiro de dias úteis maior que zero.' });
  if (Number.isNaN(i.marginPct) || i.marginPct < 0 || i.marginPct >= 90) e.push({ field: 'marginPct', message: 'Margem deve estar entre 0% e 89%.' });
  else if (i.marginPct < d.opConfig.minMarginPct && !opts.canBelowMin) e.push({ field: 'marginPct', message: `Margem abaixo do mínimo de ${d.opConfig.minMarginPct}%: somente Orçamentista ou Administrador.` });
  return e;
}

export function nextQuoteNumber(d: DbState) {
  const y = new Date().getFullYear();
  const max = d.offsetQuotes.filter((q) => q.number.startsWith(`ORC-OFF-${y}-`)).reduce((m, q) => Math.max(m, Number(q.number.split('-')[3]) || 0), 0);
  return `ORC-OFF-${y}-${String(max + 1).padStart(4, '0')}`;
}

export const currentRev = (q: OffsetQuote) => q.revisions[q.revisions.length - 1];

/** Resumo enviado ao cliente: só dados comerciais (nada de custo, margem, máquina ou chapas). */
export function clientSummary(d: DbState, q: OffsetQuote): string[] {
  const r = currentRev(q);
  const i = r.input;
  const mat = d.materials.find((m) => m.id === i.materialId);
  return [
    `Quantidade: ${i.quantity.toLocaleString('pt-BR')} un`,
    `Material: ${mat?.name ?? '—'}`,
    `Formato: ${String(i.openW).replace('.', ',')} x ${String(i.openH).replace('.', ',')} cm`,
    `Cores: ${i.colorsFront} x ${i.colorsBack}`,
    ...(i.finishing.length ? [`Acabamento: ${i.finishing.join(', ')}`] : []),
    `Valor unitário: R$ ${r.calc.unitPrice.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} · revisão ${r.rev}`,
    `Validade: ${fmtDate(q.validUntil)}`,
  ];
}

export { NOTIFIABLE, DEFAULT_TEMPLATES, fillTemplate } from './production';

/** Categorias com ao menos um produto público (categorias só de Offset não aparecem na loja). */
export const publicCategories = (d: Pick<DbState, 'categories' | 'products'>) => d.categories.filter((c) => d.products.some((p) => p.categoryId === c.id && isPublic(p)));
