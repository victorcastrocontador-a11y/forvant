import type { DbState, Machine, OpHistory, OpStatus, Order, ProductionOrder, ProductionStatus } from '../types';
import { post, round2 } from './accounting';
import { isoDate, parseDate, today, uid } from './format';

/**
 * Ordem de Produção Offset.
 * TODO(banco de dados): tabelas `production_orders`, `op_pointings`, `op_history`, `op_documents`,
 * `stock_moves`, com transação única por operação e chave de idempotência por requisição.
 */

export const OP_FLOW: OpStatus[] = [
  'Rascunho',
  'Aguardando planejamento',
  'Aguardando arte',
  'Arte recebida',
  'Arte aprovada',
  'Liberada para produção',
  'Pré-impressão',
  'Chapas',
  'Impressão',
  'Acabamento',
  'Conferência',
  'Pronta',
  'Concluída',
];

export const RELEASED_FROM = OP_FLOW.indexOf('Liberada para produção');
export const PRINT_FROM = OP_FLOW.indexOf('Impressão');
export const idx = (s: OpStatus) => OP_FLOW.indexOf(s);
export const isActive = (op: ProductionOrder) => op.status !== 'Cancelada' && op.status !== 'Concluída';
export const effectiveIdx = (op: ProductionOrder) => idx(op.status === 'Bloqueada' ? op.statusBeforeBlock ?? 'Rascunho' : op.status);
export const isReleased = (op: ProductionOrder) => effectiveIdx(op) >= RELEASED_FROM;
export const pv = (n: number) => `PV-${String(n).padStart(6, '0')}`;

export const FIELD_LABEL: Record<string, string> = {
  orderId: 'Pedido',
  customerName: 'Cliente',
  productName: 'Produto',
  quantity: 'Quantidade',
  dueDate: 'Prazo',
  materialId: 'Material',
  grammage: 'Gramatura',
  format: 'Formato',
  sheetW: 'Largura da folha',
  sheetH: 'Altura da folha',
  openW: 'Largura do produto',
  openH: 'Altura do produto',
  colors: 'Cores',
  colorsFront: 'Cores (frente)',
  colorsBack: 'Cores (verso)',
  impositions: 'Montagem',
  sheets: 'Tiragem',
  art: 'Arte ou justificativa de pendência',
  finishing: 'Acabamento',
  dieTool: 'Faca / molde',
  sector: 'Setor responsável',
  machineId: 'Máquina',
  notes: 'Observações',
  techNotes: 'Observações técnicas',
};

/** Campos críticos: bloqueados após a liberação (alteração só controlada, com motivo). */
export const CRITICAL: (keyof ProductionOrder)[] = ['productName', 'customerName', 'quantity', 'materialId', 'sheetW', 'sheetH', 'openW', 'openH', 'colorsFront', 'colorsBack', 'impositions', 'sheets'];

export interface OffsetCalc {
  sheets: number;
  plates: number;
  spoilageSheets: number;
  totalSheets: number;
}

/**
 * Cálculo estimado de folhas e chapas (regra configurada no produto).
 * tiragem = ⌈quantidade ÷ montagem⌉ · chapas = cores frente + cores verso
 * acerto = tiragem × % perda + folhas de acerto por chapa
 */
export function calcOffset(i: { quantity: number; impositions: number; colorsFront: number; colorsBack: number; spoilagePct: number; setupSheetsPerPlate: number }): OffsetCalc {
  const sheets = i.impositions > 0 && i.quantity > 0 ? Math.ceil(i.quantity / i.impositions) : 0;
  const plates = Math.max(0, i.colorsFront) + Math.max(0, i.colorsBack);
  const spoilageSheets = sheets ? Math.ceil((sheets * i.spoilagePct) / 100) + plates * i.setupSheetsPerPlate : 0;
  return { sheets, plates, spoilageSheets, totalSheets: sheets + spoilageSheets };
}

export interface FieldError {
  field: string;
  message: string;
}

const intPos = (v: number) => Number.isInteger(v) && v > 0;

/** Validação técnica (OP-003 e OP-008). `stage` define o que é exigido. */
export function validateOp(d: DbState, op: Partial<ProductionOrder>, stage: 'criar' | 'liberar' = 'criar'): FieldError[] {
  const e: FieldError[] = [];
  const need = (field: string, ok: boolean, msg?: string) => !ok && e.push({ field, message: msg ?? `${FIELD_LABEL[field]} é obrigatório.` });
  need('orderId', !!op.orderId);
  need('customerName', !!op.customerName?.trim());
  need('productName', !!op.productName?.trim());
  if (op.quantity === undefined || op.quantity === null || Number.isNaN(op.quantity)) need('quantity', false);
  else if (!intPos(op.quantity)) e.push({ field: 'quantity', message: 'Quantidade deve ser um número inteiro maior que zero.' });
  need('dueDate', !!op.dueDate);
  need('materialId', !!op.materialId);
  const mat = d.materials.find((m) => m.id === op.materialId);
  if (op.materialId) need('grammage', !!mat?.grammage || !!op.grammage);
  const dims = [op.sheetW, op.sheetH, op.openW, op.openH];
  if (dims.some((x) => !x || x <= 0)) e.push({ field: 'format', message: 'Formato é obrigatório: informe largura e altura da folha e do produto (cm, maiores que zero).' });
  const product = d.products.find((p) => p.id === op.productId);
  const spec = product?.offset;
  const maxColors = spec?.maxColorsPerSide ?? 4;
  if (op.colorsFront === undefined || Number.isNaN(op.colorsFront)) need('colors', false, 'Cores é obrigatório (frente e verso).');
  else {
    if (!Number.isInteger(op.colorsFront) || op.colorsFront < 1 || op.colorsFront > maxColors) e.push({ field: 'colors', message: `Cores da frente devem estar entre 1 e ${maxColors} para este produto.` });
    if (!Number.isInteger(op.colorsBack ?? 0) || (op.colorsBack ?? 0) < 0 || (op.colorsBack ?? 0) > maxColors) e.push({ field: 'colors', message: `Cores do verso devem estar entre 0 e ${maxColors}.` });
  }
  if (op.impositions !== undefined && !intPos(op.impositions)) e.push({ field: 'impositions', message: 'Montagem deve ser um inteiro maior que zero.' });
  if (op.sheets === undefined || Number.isNaN(op.sheets)) need('sheets', false);
  else if (!intPos(op.sheets)) e.push({ field: 'sheets', message: 'Tiragem deve ser um número inteiro de folhas maior que zero.' });
  const revs = op.art?.revisions ?? [];
  need('art', revs.length > 0 || !!op.art?.pendingJustification?.trim(), 'Anexe a arte ou informe a justificativa da pendência.');
  if (spec?.finishing.length) need('finishing', !!op.finishing?.length, 'Acabamento é obrigatório para este produto.');
  need('sector', !!op.sector?.trim());
  // Regras de formato do produto e da máquina
  const machine = d.machines.find((m) => m.id === op.machineId);
  if (op.sheetW && op.sheetH) {
    if (machine && !fits(machine, op.sheetW, op.sheetH)) e.push({ field: 'format', message: `Folha ${op.sheetW} x ${op.sheetH} cm fora dos limites da ${machine.name} (mín. ${machine.minW} x ${machine.minH}, máx. ${machine.maxW} x ${machine.maxH} cm).` });
    if (mat && !(fitsIn(op.sheetW, op.sheetH, mat.sheetW, mat.sheetH))) e.push({ field: 'format', message: `Folha ${op.sheetW} x ${op.sheetH} cm maior que o formato do material (${mat.sheetW} x ${mat.sheetH} cm).` });
  }
  if (op.sheetW && op.sheetH && op.openW && op.openH && op.impositions) {
    if (op.openW * op.openH * op.impositions > op.sheetW * op.sheetH + 1e-6) e.push({ field: 'format', message: `Montagem de ${op.impositions} peças de ${op.openW} x ${op.openH} cm não cabe na folha de ${op.sheetW} x ${op.sheetH} cm.` });
  }
  if (machine && op.colorsFront && op.colorsFront > machine.maxColors * 2) e.push({ field: 'colors', message: `A ${machine.name} imprime até ${machine.maxColors} cores por passada.` });
  if (stage === 'liberar') {
    if (d.opConfig.requireMachineAt === 'liberacao') need('machineId', !!op.machineId, 'Máquina é obrigatória para liberar.');
    if (op.finishing?.some((f) => /vinco|corte especial/i.test(f)) && !op.dieTool?.trim()) e.push({ field: 'dieTool', message: 'Informe a faca/molde do corte e vinco antes de liberar.' });
  }
  return e;
}

const fitsIn = (w: number, h: number, W: number, H: number) => (w <= W && h <= H) || (w <= H && h <= W);
export const fits = (m: Machine, w: number, h: number) => fitsIn(w, h, m.maxW, m.maxH) && !(Math.max(w, h) < Math.max(m.minW, m.minH) && Math.min(w, h) < Math.min(m.minW, m.minH));

export const currentRevision = (op: ProductionOrder) => op.art.revisions.at(-1);
export const artApproved = (op: ProductionOrder) => currentRevision(op)?.status === 'Aprovada' || !!op.art.exception;

export function pointing(op: ProductionOrder, stage: 'Impressão' | 'Acabamento' | 'Conferência') {
  return op.pointings.filter((p) => p.stage === stage && p.status !== 'Estornado').at(-1);
}

/** Pré-requisito para entrar no status `to` (null = permitido). */
export function prerequisite(d: DbState, op: ProductionOrder, to: OpStatus): string | null {
  const from = op.status;
  if (from === 'Cancelada' || from === 'Concluída') return `A OP está ${from.toLowerCase()}.`;
  if (from === 'Bloqueada' && to !== op.statusBeforeBlock) return `OP bloqueada: ${op.blockedReason}. Desbloqueie antes.`;
  const fi = effectiveIdx(op);
  const ti = idx(to);
  if (ti < 0) return 'Status inválido.';
  if (ti <= fi) return null; // retorno a etapa anterior é tratado por quem chama
  if (ti > fi + 1) {
    // Pula etapas de arte apenas se já cumpridas
    const skipping = OP_FLOW.slice(fi + 1, ti);
    // Pode pular: etapas de arte já cumpridas; Acabamento quando a OP não tem acabamento no roteiro.
    const okSkip = skipping.every((s) => (['Aguardando arte', 'Arte recebida'].includes(s) && artApproved(op)) || (s === 'Acabamento' && op.finishing.length === 0));
    if (!okSkip) return `Transição inválida: "${from}" → "${to}". Etapas obrigatórias pendentes: ${skipping.join(', ')}.`;
  }
  switch (to) {
    case 'Aguardando planejamento': {
      const errs = validateOp(d, op);
      return errs.length ? `Campos pendentes: ${errs.map((x) => x.message).join(' ')}` : null;
    }
    case 'Arte recebida':
      return op.art.revisions.length ? null : 'Anexe a arte antes.';
    case 'Arte aprovada':
      return artApproved(op) ? null : 'A revisão atual da arte ainda não foi aprovada.';
    case 'Liberada para produção': {
      if (!artApproved(op)) return 'Liberação bloqueada: arte não aprovada. Use liberação excepcional com motivo (Administrador).';
      const errs = validateOp(d, op, 'liberar');
      if (errs.length) return errs.map((x) => x.message).join(' ');
      const mat = d.materials.find((m) => m.id === op.materialId);
      const need = op.sheets + op.spoilageSheets;
      if (mat && mat.stock < need) return `Estoque insuficiente de ${mat.name}: ${mat.stock} folhas disponíveis, ${need} necessárias (tiragem + acerto).`;
      return null;
    }
    case 'Impressão':
      if (!artApproved(op)) return 'Não é possível iniciar a impressão sem arte aprovada.';
      if (!op.machineId) return 'Informe a máquina para iniciar a impressão.';
      return pointing(op, 'Impressão') ? null : 'Registre o apontamento de início da impressão (máquina, operador, data/hora e quantidade planejada).';
    case 'Acabamento':
      return pointing(op, 'Impressão')?.status === 'Concluído' ? null : 'Finalize o apontamento da impressão (produzido e perda).';
    case 'Conferência':
      if (!op.finishing.length) return pointing(op, 'Impressão')?.status === 'Concluído' ? null : 'Finalize a impressão.';
      return pointing(op, 'Acabamento')?.status === 'Concluído' ? null : 'Conclua a etapa de acabamento antes da conferência.';
    case 'Pronta': {
      const c = pointing(op, 'Conferência');
      if (!c) return 'Registre a conferência final (quantidade aprovada) antes de marcar como pronta/expedida.';
      if (op.divergence?.kind === 'falta' && !op.divergence.approvedBy) return 'Quantidade final menor que a do pedido: aguardando aprovação da divergência.';
      return null;
    }
    case 'Concluída':
      return op.delivery?.destination ? null : 'Informe retirada ou entrega e o destino para concluir.';
    default:
      return null;
  }
}

export function addHistory(op: ProductionOrder, h: Omit<OpHistory, 'at'> & { at?: string }) {
  op.history.push({ at: h.at ?? new Date().toISOString(), ...h });
}

/** Mapeia o status da OP para o status de produção do pedido (OP-018 e OP-022). */
export function syncOrder(d: DbState, op: ProductionOrder, by: string) {
  const o = d.orders.find((x) => x.id === op.orderId);
  if (!o) return;
  let ps: ProductionStatus | null = null;
  const i = idx(op.status);
  if (op.status === 'Concluída') ps = op.delivery?.type === 'entrega' ? 'Enviado' : 'Pronto para retirada';
  else if (op.status === 'Pronta') ps = 'Pronto para retirada';
  else if (i >= idx('Acabamento')) ps = 'Em acabamento';
  else if (i >= idx('Pré-impressão')) ps = 'Em produção';
  else if (i >= RELEASED_FROM) ps = 'Aprovado para produção';
  else if (op.status === 'Arte recebida') ps = 'Arte recebida';
  else if (op.status === 'Arte aprovada') ps = 'Aguardando aprovação';
  if (ps && o.productionStatus !== ps) {
    o.history.push({ at: new Date().toISOString(), by, text: `Produção: "${o.productionStatus}" → "${ps}" (OP ${op.number}: ${op.status})` });
    o.productionStatus = ps;
  }
  notifyOp(d, op, by);
}

/* ---------------- Mensagens por status (seção 25.4) ---------------- */

/** Status da OP que podem ser comunicados ao cliente (templates configuráveis). */
export const NOTIFIABLE: OpStatus[] = ['Liberada para produção', 'Impressão', 'Acabamento', 'Pronta', 'Concluída'];

export const DEFAULT_TEMPLATES: Partial<Record<OpStatus, string>> = {
  'Liberada para produção': 'Olá, {cliente}! Seu pedido {pedido} foi liberado para produção. Previsão: {prazo}.',
  Impressão: '{cliente}, seu pedido {pedido} entrou em impressão. 🖨️',
  Acabamento: 'Seu pedido {pedido} está no acabamento. Falta pouco!',
  Pronta: '✅ {cliente}, seu pedido {pedido} está pronto!',
  Concluída: 'Pedido {pedido} finalizado ({entrega}). Obrigado pela preferência!',
};

export function fillTemplate(t: string, op: Pick<ProductionOrder, 'customerName' | 'orderNumber' | 'dueDate' | 'delivery'>) {
  const first = op.customerName.split(' ')[0];
  const due = op.dueDate ? parseDate(op.dueDate).toLocaleDateString('pt-BR') : '—';
  return t
    .replaceAll('{cliente}', first)
    .replaceAll('{pedido}', pv(op.orderNumber))
    .replaceAll('{prazo}', due)
    .replaceAll('{entrega}', op.delivery ? `${op.delivery.type === 'entrega' ? 'entrega' : 'retirada'}: ${op.delivery.destination}` : 'retirada na loja');
}

/**
 * Avanço da OP vinculada a uma conversa: nota interna sempre; mensagem ao cliente só para status
 * com template ativo. O cliente nunca vê o número da OP, custos ou dados técnicos.
 * TODO(API do WhatsApp): enviar o template aprovado pela Meta (mensagem fora da janela de 24 h).
 */
export function notifyOp(d: DbState, op: ProductionOrder, by: string) {
  if (op.simulated || !op.conversationId || op.notifiedStatus === op.status) return;
  const conv = d.conversations.find((c) => c.id === op.conversationId);
  if (!conv) return;
  op.notifiedStatus = op.status;
  const at = new Date().toISOString();
  conv.messages.push({ id: uid('m'), from: 'sistema', text: `${op.number}: ${op.status === 'Impressão' ? 'Em impressão' : op.status} (interno)`, at, auto: { opId: op.id, status: op.status } });
  const tpl = d.opConfig.clientTemplates[op.status]?.trim();
  if (d.opConfig.notifyClient && tpl && NOTIFIABLE.includes(op.status)) {
    conv.messages.push({ id: uid('m'), from: 'atendente', text: fillTemplate(tpl, op), at, auto: { opId: op.id, status: op.status } });
    if (conv.status === 'Resolvida') conv.status = 'Aguardando cliente';
    op.history.push({ at, by, text: `Cliente avisado pelo WhatsApp (${op.status})` });
  }
}

/* ---------------- Custos ---------------- */

/** Custo estimado de uma tiragem (usado pela OP e pelo orçamento Offset). */
export function costFor(d: DbState, x: { materialId: string; machineId?: string; sheets: number; spoilageSheets: number; plates: number; finishing: string[] }) {
  const mat = d.materials.find((m) => m.id === x.materialId);
  const mach = d.machines.find((m) => m.id === x.machineId);
  const sheets = x.sheets + x.spoilageSheets;
  const material = round2(sheets * (mat?.costPerSheet ?? 0));
  const plates = round2(x.plates * d.opConfig.platePrice);
  const hours = mach ? round2(sheets / mach.sheetsPerHour + x.plates * 0.15) : 0;
  const machine = round2(hours * (mach?.hourCost ?? 0));
  const finishing = x.finishing.length ? round2((x.sheets / 1000) * d.opConfig.dieCutPerThousand * x.finishing.length) : 0;
  return { sheets, material, plates, hours, machine, finishing, total: round2(material + plates + machine + finishing) };
}

export function plannedCost(d: DbState, op: ProductionOrder) {
  return costFor(d, op);
}

export function actualCost(d: DbState, op: ProductionOrder) {
  const mat = d.materials.find((m) => m.id === op.materialId);
  const mach = d.machines.find((m) => m.id === op.machineId);
  const moves = d.stockMoves.filter((m) => m.opId === op.id);
  const sheetsUsed = -moves.reduce((a, m) => a + m.qty, 0);
  const material = round2(-moves.reduce((a, m) => a + m.qty * m.unitCost, 0));
  const lossSheets = op.pointings.filter((p) => p.stage === 'Impressão' && p.status === 'Concluído').reduce((a, p) => a + (p.lossQty ?? 0), 0);
  const platesMade = effectiveIdx(op) >= idx('Chapas') || op.history.some((h) => h.to === 'Chapas');
  const plates = platesMade ? round2(op.plates * d.opConfig.platePrice) : 0;
  const printP = op.pointings.filter((p) => p.stage === 'Impressão' && p.status !== 'Estornado');
  const hours = round2(printP.reduce((a, p) => a + (p.finishedAt ? Math.max(0.1, (new Date(p.finishedAt).getTime() - new Date(p.startedAt).getTime()) / 3.6e6) : 0), 0));
  const machine = round2(hours * (mach?.hourCost ?? 0));
  const fin = pointing(op, 'Acabamento');
  const finishing = fin?.status === 'Concluído' ? round2(((fin.sentQty ?? op.sheets) / 1000) * d.opConfig.dieCutPerThousand * Math.max(1, op.finishing.length)) : 0;
  // Ocorrências: o material extra já está nas movimentações de estoque; aqui entram chapas refeitas etc.
  const occurrences = round2(op.occurrences.reduce((a, o) => a + o.extraCost, 0));
  return { sheetsUsed, lossSheets, lossCost: round2(lossSheets * (mat?.costPerSheet ?? 0)), material, plates, hours, machine, finishing, occurrences, total: round2(material + plates + machine + finishing + occurrences) };
}

/* ---------------- Estoque (com contabilização) ---------------- */

export function moveStock(d: DbState, p: { materialId: string; qty: number; type: 'Entrada' | 'Consumo' | 'Perda' | 'Estorno' | 'Ajuste'; op?: ProductionOrder; user: string; note: string; unitCost?: number; competence?: string }) {
  const mat = d.materials.find((m) => m.id === p.materialId);
  if (!mat) throw new Error('Material não encontrado.');
  if (p.qty < 0 && mat.stock + p.qty < 0) throw new Error(`Estoque insuficiente de ${mat.name}: ${mat.stock} folhas disponíveis.`);
  const unitCost = p.unitCost ?? mat.costPerSheet;
  if (p.type === 'Entrada' && p.qty > 0) {
    // custo médio ponderado
    const value = mat.stock * mat.costPerSheet + p.qty * unitCost;
    mat.costPerSheet = round2(value / (mat.stock + p.qty) * 10000) / 10000;
  }
  mat.stock += p.qty;
  const move = { id: uid('sm'), at: new Date().toISOString(), materialId: mat.id, qty: p.qty, type: p.type, opId: p.op?.id, opNumber: p.op?.number, unitCost, user: p.user, note: p.note };
  d.stockMoves.unshift(move);
  const value = round2(Math.abs(p.qty) * unitCost);
  if (value > 0) {
    const competence = p.competence ?? isoDate(today());
    if (p.type === 'Entrada') {
      post(d, { competence, history: `Entrada de estoque — ${mat.name} — ${p.qty} folhas — ${p.note}`, lines: [{ account: '1.1.3.01', debit: value, credit: 0 }, { account: d.accountingMap.suppliers, debit: 0, credit: value }], origin: { type: 'stock', id: move.id, label: mat.name, kind: 'entry' }, user: p.user });
    } else {
      const consume = p.qty < 0;
      const lines = [
        { account: d.accountingMap.expense['Papel e materiais'], debit: consume ? value : 0, credit: consume ? 0 : value, costCenter: 'Produção' },
        { account: '1.1.3.01', debit: consume ? 0 : value, credit: consume ? value : 0, costCenter: 'Produção' },
      ];
      post(d, { competence, history: `${p.type} de material — ${mat.name} — ${Math.abs(p.qty)} folhas${p.op ? ` — OP ${p.op.number}` : ''} — ${p.note}`, lines, origin: { type: 'production', id: p.op?.id ?? move.id, label: p.op?.number ?? mat.name, kind: move.id }, user: p.user });
    }
  }
  return move;
}

export function nextOpNumber(d: DbState) {
  const y = new Date().getFullYear();
  const max = d.productionOrders.filter((o) => o.number.startsWith(`OP-${y}-`)).reduce((m, o) => Math.max(m, Number(o.number.split('-')[2]) || 0), 0);
  return `OP-${y}-${String(max + 1).padStart(4, '0')}`;
}

export interface NewOpInput {
  orderId: string;
  itemId: string;
  number?: string;
  quantity: number;
  dueDate: string;
  materialId: string;
  sheetW: number;
  sheetH: number;
  openW: number;
  openH: number;
  colorsFront: number;
  colorsBack: number;
  impositions: number;
  sheets: number;
  finishing: string[];
  dieTool?: string;
  machineId?: string;
  sector: string;
  notes: string;
  artFile?: string;
  artRev?: string;
  pendingJustification?: string;
}

/** Valores sugeridos a partir do pedido e da especificação técnica do produto. */
export function defaultsFor(d: DbState, o: Order, itemId?: string): NewOpInput {
  const it = o.items.find((x) => x.id === itemId) ?? o.items[0];
  const p = d.products.find((x) => x.id === it?.productId);
  // Pedido vindo de orçamento Offset: a OP herda os dados técnicos da revisão aprovada.
  const q = o.offsetQuoteId ? d.offsetQuotes.find((x) => x.id === o.offsetQuoteId) : undefined;
  const qi = q ? (q.revisions.find((r) => r.rev === q.approval?.rev) ?? q.revisions[q.revisions.length - 1]).input : undefined;
  const s = qi ? { ...p?.offset, ...qi, spoilagePct: p?.offset?.spoilagePct ?? 3, setupSheetsPerPlate: p?.offset?.setupSheetsPerPlate ?? 10 } : p?.offset;
  const quantity = it?.config.quantity ?? 0;
  const c = s ? calcOffset({ quantity, impositions: s.impositions, colorsFront: s.colorsFront, colorsBack: s.colorsBack, spoilagePct: s.spoilagePct, setupSheetsPerPlate: s.setupSheetsPerPlate }) : null;
  return {
    orderId: o.id,
    itemId: it?.id ?? '',
    quantity,
    dueDate: o.dueDate,
    materialId: s?.materialId ?? '',
    sheetW: s?.sheetW ?? 0,
    sheetH: s?.sheetH ?? 0,
    openW: s?.openW ?? 0,
    openH: s?.openH ?? 0,
    colorsFront: s?.colorsFront ?? 4,
    colorsBack: s?.colorsBack ?? 0,
    impositions: s?.impositions ?? 1,
    sheets: c?.sheets ?? 0,
    finishing: s?.finishing ?? [],
    machineId: s?.machineId,
    sector: 'Impressão offset',
    notes: qi?.notes ?? '',
    artFile: it?.artFileName,
    artRev: it?.artFileName ? 'A' : undefined,
  };
}

export function buildOp(d: DbState, input: NewOpInput, user: string, origin: string): ProductionOrder {
  const o = d.orders.find((x) => x.id === input.orderId);
  const it = o?.items.find((x) => x.id === input.itemId) ?? o?.items[0];
  const product = d.products.find((p) => p.id === it?.productId);
  const mat = d.materials.find((m) => m.id === input.materialId);
  const spec = product?.offset;
  const c = calcOffset({ quantity: input.quantity, impositions: input.impositions, colorsFront: input.colorsFront, colorsBack: input.colorsBack, spoilagePct: spec?.spoilagePct ?? 3, setupSheetsPerPlate: spec?.setupSheetsPerPlate ?? 10 });
  const now = new Date().toISOString();
  const op: ProductionOrder = {
    id: uid('op'),
    number: input.number?.trim() || nextOpNumber(d),
    orderId: input.orderId,
    orderNumber: o?.number ?? 0,
    itemId: it?.id ?? '',
    customerId: o?.customerId ?? '',
    customerName: o?.customerName ?? '',
    productId: it?.productId ?? '',
    productName: it?.productName ?? '',
    quantity: input.quantity,
    dueDate: input.dueDate,
    materialId: input.materialId,
    materialName: mat?.name ?? '',
    grammage: mat?.grammage ?? 0,
    sheetW: input.sheetW,
    sheetH: input.sheetH,
    openW: input.openW,
    openH: input.openH,
    colorsFront: input.colorsFront,
    colorsBack: input.colorsBack,
    impositions: input.impositions,
    sheets: input.sheets,
    spoilageSheets: input.sheets ? Math.ceil((input.sheets * (spec?.spoilagePct ?? 3)) / 100) + c.plates * (spec?.setupSheetsPerPlate ?? 10) : 0,
    plates: c.plates,
    finishing: input.finishing,
    dieTool: input.dieTool,
    machineId: input.machineId || undefined,
    sector: input.sector,
    costCenter: 'Produção',
    notes: input.notes,
    techNotes: '',
    status: 'Rascunho',
    art: { revisions: input.artFile ? [{ rev: input.artRev || 'A', fileName: input.artFile, uploadedAt: now, uploadedBy: user, status: 'Pendente' }] : [], pendingJustification: input.artFile ? undefined : input.pendingJustification },
    pointings: [],
    history: [{ at: now, by: user, text: `OP criada a partir do ${origin.toLowerCase()} ${pv(o?.number ?? 0)}` }],
    docVersions: [],
    occurrences: [],
    createdAt: now,
    createdBy: user,
    origin,
  };
  if (!input.artFile && input.pendingJustification) op.history.push({ at: now, by: user, text: 'Arte pendente', reason: input.pendingJustification });
  return op;
}

export const isLate = (op: ProductionOrder) => isActive(op) && parseDate(op.dueDate) < today();

export function opSnapshot(d: DbState, op: ProductionOrder): Record<string, string> {
  const mach = d.machines.find((m) => m.id === op.machineId);
  const rev = currentRevision(op);
  return {
    'Número da OP': op.number,
    Pedido: pv(op.orderNumber),
    Cliente: op.customerName,
    Produto: op.productName,
    Quantidade: `${op.quantity.toLocaleString('pt-BR')} un`,
    Prazo: op.dueDate.split('-').reverse().join('/'),
    Material: op.materialName,
    Gramatura: `${op.grammage} g/m²`,
    'Formato da folha': `${op.sheetW.toLocaleString('pt-BR')} x ${op.sheetH.toLocaleString('pt-BR')} cm`,
    'Formato do produto': `${op.openW.toLocaleString('pt-BR')} x ${op.openH.toLocaleString('pt-BR')} cm`,
    Cores: `${op.colorsFront} x ${op.colorsBack}`,
    Montagem: String(op.impositions),
    Tiragem: `${op.sheets.toLocaleString('pt-BR')} folhas (+${op.spoilageSheets} acerto)`,
    Chapas: String(op.plates),
    Máquina: mach?.name ?? '—',
    Setor: op.sector,
    Acabamentos: op.finishing.join(', ') || '—',
    'Faca / molde': op.dieTool ?? '—',
    Arte: rev ? `${rev.fileName} — revisão ${rev.rev} (${rev.status})` : `Pendente: ${op.art.pendingJustification ?? '—'}`,
    Status: op.status,
    Observações: [op.notes, op.techNotes].filter(Boolean).join(' · ') || '—',
    Responsável: op.createdBy,
  };
}

export const OP_STATUS_STYLE: Record<OpStatus, string> = {
  Rascunho: 'bg-slate-100 text-slate-600',
  'Aguardando planejamento': 'bg-sky-50 text-sky-700',
  'Aguardando arte': 'bg-amber-50 text-amber-700',
  'Arte recebida': 'bg-cyan-50 text-cyan-700',
  'Arte aprovada': 'bg-teal-50 text-teal-700',
  'Liberada para produção': 'bg-royal-50 text-royal-700',
  'Pré-impressão': 'bg-indigo-50 text-indigo-700',
  Chapas: 'bg-grape-50 text-grape-700',
  Impressão: 'bg-tangerine-50 text-tangerine-600',
  Acabamento: 'bg-magenta-50 text-magenta-600',
  Conferência: 'bg-sun-100 text-amber-800',
  Pronta: 'bg-emerald-50 text-emerald-700',
  Concluída: 'bg-emerald-600 text-white',
  Bloqueada: 'bg-rose-600 text-white',
  Cancelada: 'bg-slate-200 text-slate-500 line-through',
};

export const STATUS_LABEL = (s: OpStatus) => (s === 'Impressão' ? 'Em impressão' : s);

