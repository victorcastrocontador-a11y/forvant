import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  Account,
  AccountingMap,
  Activity,
  Address,
  ArtStatus,
  Asset,
  Channel,
  ChatMessage,
  CommercialStatus,
  ConversationStatus,
  Coupon,
  Customer,
  DbState,
  Employee,
  PayrollConfig,
  PayrollField,
  PayrollImport,
  FinanceStatus,
  ItemConfig,
  JournalLine,
  OffsetQuote,
  OffsetQuoteInput,
  OpStatus,
  Order,
  OrderItem,
  ProductionOrder,
  Payable,
  PaymentMethod,
  Product,
  ProductionStatus,
  Receivable,
  Role,
  Settings,
  User,
} from '../types';
import { createSeed, SEED_VERSION } from '../data/seed';
import { addBusinessDays, addDays, isoDate, money, parseDate, today, uid } from '../lib/format';
import { calculatePrice, checkCoupon, couponDiscount } from '../lib/pricing';
import { accumulatedOf, closingChecks, closingSimulation, findEntry, monthChecks, post, reverse, round2, runDepreciation } from '../lib/accounting';
import { buildRows, fileHash, headerSignature, parseCsv } from '../lib/payroll';
import { actualCost, addHistory, artApproved as opArtApproved, buildOp, calcOffset, CRITICAL, currentRevision, effectiveIdx, FIELD_LABEL, idx, isReleased, moveStock, nextOpNumber, OP_FLOW, opSnapshot, pointing, prerequisite, pv, syncOrder, validateOp, type NewOpInput } from '../lib/production';
import { calcQuote, currentRev, clientSummary, isOffset, isPublic, nextQuoteNumber, validateQuote } from '../lib/offsetQuote';
import { payrollPayables, postPayroll, postDiscount, postPayableAccrual, postPayablePayment, postReceipt, postReceivableAccrual, postRefund, postSale, reversePayableAccrual, reverseSale } from '../lib/postings';

/**
 * Store global da demo, persistido em LocalStorage.
 *
 * TODO(banco de dados): cada ação abaixo corresponde a um endpoint de API
 * (ex.: POST /orders, PATCH /orders/:id/status, POST /receivables/:id/pay, POST /journal-entries).
 * As regras de integração (pedido → conta a receber → lançamento contábil, pagamento → status do pedido,
 * cancelamento → estorno, reembolso → saída de caixa) devem rodar no backend dentro de uma
 * transação do banco, nunca no navegador. O preço também é recalculado no servidor.
 */

const STORAGE_KEY = 'printflow:db';

function load(): DbState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DbState;
      if (parsed.version === SEED_VERSION) return parsed;
    }
  } catch {
    /* dados corrompidos ou storage bloqueado → recria seed */
  }
  return createSeed();
}

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Administrador',
  atendimento: 'Atendimento',
  producao: 'Produção',
  financeiro: 'Financeiro',
  contador: 'Contabilidade',
  rh: 'Recursos Humanos',
  orcamentista: 'Orçamentista',
};

const ACCOUNTING_REPORTS = ['lancamentos', 'razao', 'balancete', 'balanco', 'dre', 'patrimonio'];

/** Menus visíveis por perfil. Em produção, as permissões também são validadas no backend (RBAC). */
export const ROLE_ACCESS: Record<Role, string[] | 'all'> = {
  admin: 'all',
  atendimento: ['dashboard', 'pedidos', 'orcamentos', 'whatsapp', 'orcamentos-offset', 'clientes', 'produtos', 'artes', 'producao', 'ops'],
  producao: ['dashboard', 'pedidos', 'artes', 'producao', 'ops', 'estoque'],
  financeiro: ['dashboard', 'pedidos', 'orcamentos-offset', 'clientes', 'financeiro', 'contas-a-pagar', 'contas-a-receber', 'fluxo-de-caixa', 'relatorios', ...ACCOUNTING_REPORTS, 'folha', 'relatorios-rh', 'ops', 'estoque'],
  contador: ['dashboard', 'financeiro', 'contas-a-pagar', 'contas-a-receber', 'fluxo-de-caixa', 'relatorios', 'plano-de-contas', 'fechamento', 'auditoria', ...ACCOUNTING_REPORTS, 'folha', 'relatorios-rh', 'ops'],
  rh: ['dashboard', 'colaboradores', 'folha', 'holerites', 'relatorios-rh'],
  orcamentista: ['dashboard', 'orcamentos-offset', 'parametros-offset', 'produtos', 'ops', 'estoque'],
};

export function canAccess(role: Role, key: string) {
  const a = ROLE_ACCESS[role];
  return a === 'all' || a.includes(key);
}

/** Ações contábeis críticas (fechar/reabrir período, encerrar exercício, editar plano de contas). */
export const canCloseBooks = (role: Role) => role === 'admin' || role === 'contador';
/** RH e folha (seção 24.10). */
export const canSeePersonal = (role: Role) => role === 'admin' || role === 'rh';
export const canSeePayslips = (role: Role) => role === 'admin' || role === 'rh';
export const canImportPayroll = (role: Role) => role === 'admin' || role === 'rh' || role === 'contador';
export const canApprovePayroll = (role: Role) => role === 'admin' || role === 'contador';
/** OP offset (roteiro OP-027). */
export const OP_PERM = {
  create: (r: Role) => ['admin', 'atendimento', 'producao'].includes(r),
  planning: (r: Role) => ['admin', 'atendimento', 'producao'].includes(r),
  artUpload: (r: Role) => ['admin', 'atendimento', 'producao'].includes(r),
  artDecide: (r: Role) => ['admin', 'producao'].includes(r),
  stages: (r: Role) => ['admin', 'producao'].includes(r),
  exception: (r: Role) => r === 'admin',
  costs: (r: Role) => ['admin', 'financeiro', 'contador'].includes(r),
  stock: (r: Role) => ['admin', 'financeiro'].includes(r),
};
/** Orçamento Offset (seção 25.6). Cliente nunca acessa o módulo interno. */
export const OFFSET_PERM = {
  quote: (r: Role) => ['admin', 'atendimento', 'orcamentista'].includes(r),
  params: (r: Role) => ['admin', 'orcamentista'].includes(r),
  belowMinMargin: (r: Role) => ['admin', 'orcamentista'].includes(r),
  seeCosts: (r: Role) => ['admin', 'orcamentista', 'financeiro', 'contador'].includes(r),
  channels: (r: Role) => r === 'admin',
};
/** Produção não vê valores financeiros sensíveis. */
export const canSeeMoney = (role: Role) => role !== 'producao';

export interface PayrollReceiveInput {
  competence: string;
  fileName: string;
  content: string;
  office: string;
  mapping: Partial<Record<PayrollField, string>>;
  layoutName?: string;
  saveLayoutName?: string;
  informedTotal?: number;
  justification?: string;
}

/** Status financeiro efetivo: pendente com vencimento passado vira "Atrasado". */
export function effectiveStatus(s: { status: FinanceStatus; dueDate: string }): FinanceStatus {
  if (s.status === 'Pendente' && parseDate(s.dueDate) < today()) return 'Atrasado';
  return s.status;
}

export interface CheckoutInput {
  customer: { name: string; email: string; phone: string; document?: string };
  delivery: { type: 'retirada' | 'entrega'; label: string; price: number; days: number; address?: Address };
  paymentMethod: PaymentMethod;
  installments?: number;
  couponCode?: string;
  artFiles: Record<string, string | undefined>; // cartItemId → nome do arquivo
  notes?: string;
}

export interface QuoteInput {
  customerId?: string;
  name: string;
  phone: string;
  productId: string;
  config: ItemConfig;
  channel: Channel;
  conversationId?: string;
}

export interface ManualEntryInput {
  competence: string;
  history: string;
  document?: string;
  attachment?: string;
  lines: JournalLine[];
}

const PRE_PRESS: ProductionStatus[] = ['Aguardando arte', 'Arte recebida', 'Arte em análise', 'Aguardando aprovação'];

function makeApi(commit: (fn: (d: DbState) => void) => void, get: () => DbState) {
  const me = () => {
    const s = get();
    return s.users.find((x) => x.id === s.adminUserId) ?? s.users[0];
  };
  const actor = () => {
    const u = me();
    return u ? `${u.name} (${ROLE_LABEL[u.role]})` : 'Sistema';
  };
  const nowIso = () => new Date().toISOString();
  const log = (d: DbState, text: string, kind: Activity['kind']) => {
    d.activities.unshift({ id: uid('ac'), at: nowIso(), text, kind });
    d.activities = d.activities.slice(0, 60);
  };
  /** Trilha de auditoria: quem, quando, módulo, ação e detalhe. */
  const audit = (d: DbState, module: string, action: string, detail: string, user = actor()) => {
    d.audit.unshift({ id: uid('au'), at: nowIso(), user, module, action, detail });
    d.audit = d.audit.slice(0, 800);
  };
  const requireBooks = () => {
    if (!canCloseBooks(me().role)) throw new Error('Somente Administrador ou Contabilidade podem executar esta ação.');
  };
  const nextCode = (list: { code: string }[], prefix: string) => {
    const max = list.reduce((m, x) => Math.max(m, Number(x.code.split('-')[1]) || 0), 0);
    return `${prefix}-${String(max + 1).padStart(4, '0')}`;
  };
  const priceItem = (d: DbState, productId: string, config: ItemConfig, artFileName?: string): OrderItem => {
    const p = d.products.find((x) => x.id === productId);
    if (!p) throw new Error('Produto não encontrado.');
    const b = calculatePrice(p, config, { settings: d.settings });
    if (b.errors.length) throw new Error(`${p.name}: ${b.errors[0]}`);
    return { id: uid('it'), productId, productName: p.name, config, summary: b.summary, price: b.subtotal, days: b.days, artFileName, priceVersion: p.priceVersion };
  };

  /** Cria as contas a receber do pedido (uma por parcela) e contabiliza a venda. */
  const createReceivables = (d: DbState, o: Order, installments = 1) => {
    const n = Math.max(1, installments);
    const base = round2(Math.floor((o.total / n) * 100) / 100);
    for (let i = 0; i < n; i++) {
      const amount = i === n - 1 ? round2(o.total - base * (n - 1)) : base;
      const due = n > 1 ? addDays(today(), 30 * (i + 1)) : addDays(today(), o.paymentMethod === 'dinheiro' ? 5 : 2);
      d.receivables.unshift({
        id: uid('r'),
        code: nextCode(d.receivables, 'CR'),
        orderId: o.id,
        customerId: o.customerId,
        customerName: o.customerName,
        description: n > 1 ? `Pedido #${o.number} — parcela ${i + 1}/${n}` : `Pedido #${o.number}`,
        amount,
        gross: o.subtotal,
        discount: o.discount,
        freight: o.shipping,
        installment: { n: i + 1, of: n },
        dueDate: isoDate(due),
        paymentMethod: o.paymentMethod,
        status: 'Pendente',
        createdAt: nowIso(),
      });
    }
    postSale(d, o, actor());
  };

  const upsertCustomer = (d: DbState, c: { name: string; phone: string; email?: string; document?: string; city?: string; address?: Address }, origin: Channel) => {
    const norm = (s: string) => s.replace(/\D/g, '');
    let found = d.customers.find((x) => (c.email && x.email.toLowerCase() === c.email.toLowerCase()) || (norm(x.phone) && norm(x.phone) === norm(c.phone)));
    if (!found) {
      found = { id: uid('c'), name: c.name, phone: c.phone, email: c.email ?? '', city: c.city ?? c.address?.city ?? 'São Paulo', origin, notes: '', createdAt: nowIso(), document: c.document, address: c.address };
      d.customers.unshift(found);
      log(d, `Novo cliente cadastrado: ${c.name}`, 'system');
    } else {
      if (c.address) found.address = c.address;
      if (c.document) found.document = c.document;
    }
    return found;
  };

  /** Baixa do recebimento: caixa, taxa da operadora (separada) e contabilização. */
  const payReceivable = (d: DbState, r: Receivable, method?: PaymentMethod, transactionId?: string) => {
    if (r.status === 'Pago') return;
    r.status = 'Pago';
    r.paidAt = nowIso();
    if (method) r.paymentMethod = method;
    r.transactionId = transactionId || r.transactionId || (r.paymentMethod === 'dinheiro' ? undefined : `TX-${Date.now().toString(36).toUpperCase()}`);
    r.fee = r.paymentMethod === 'cartao' ? round2((r.amount * d.settings.cardFeePct) / 100) : 0;
    d.ledger.push({ id: uid('l'), date: r.paidAt, type: 'entrada', description: `${r.description} — ${r.customerName}`, category: 'Vendas', amount: r.amount, refType: 'receivable', refId: r.id });
    if (r.fee) d.ledger.push({ id: uid('l'), date: r.paidAt, type: 'saida', description: `Taxa da operadora — ${r.code}`, category: 'Taxas de pagamento', amount: r.fee, refType: 'receivable', refId: r.id });
    postReceipt(d, r, actor());
    log(d, `Recebimento ${r.code} confirmado (${r.customerName})`, 'payment');
    audit(d, 'Financeiro', 'Baixa de recebimento', `${r.code} — ${money(r.amount)} via ${r.paymentMethod}${r.fee ? ` (taxa ${money(r.fee)})` : ''}`);
  };

  const pushHistory = (o: Order, text: string, note?: string) => o.history.push({ at: nowIso(), by: actor(), text: note ? `${text} — Obs.: ${note}` : text });

  const artApproved = (d: DbState, o: Order) => {
    const arts = d.arts.filter((a) => a.orderId === o.id);
    return arts.length > 0 && arts.every((a) => a.status === 'Aprovada');
  };
  /** Regra configurável para iniciar a produção: pagamento, aprovação da arte ou ambos. */
  const maybeRelease = (d: DbState, o: Order) => {
    if (!PRE_PRESS.includes(o.productionStatus) || o.commercialStatus === 'Cancelado' || o.commercialStatus === 'Reembolsado') return;
    const paid = o.commercialStatus === 'Pago';
    const art = artApproved(d, o);
    const rule = d.settings.productionRule;
    const ok = rule === 'pagamento' ? paid && o.productionStatus !== 'Aguardando arte' : rule === 'aprovacao' ? art : paid && art;
    if (ok) {
      o.productionStatus = 'Aprovado para produção';
      o.history.push({ at: nowIso(), by: 'Sistema', text: `Liberado para produção (regra: ${{ pagamento: 'pagamento confirmado', aprovacao: 'arte aprovada', ambos: 'pagamento + arte aprovada' }[rule]})` });
    }
  };

  const applyCommercial = (d: DbState, o: Order, status: CommercialStatus, note?: string) => {
    if (o.commercialStatus === status) return;
    const prev = o.commercialStatus;
    o.commercialStatus = status;
    pushHistory(o, `Status comercial: "${prev}" → "${status}"`, note);
    audit(d, 'Pedidos', 'Status comercial', `Pedido #${o.number}: "${prev}" → "${status}"${note ? ` — ${note}` : ''}`);
    const recs = d.receivables.filter((r) => r.orderId === o.id);
    if (status === 'Pago') {
      if (!recs.length) createReceivables(d, o);
      d.receivables.filter((r) => r.orderId === o.id && ['Pendente', 'Atrasado'].includes(r.status)).forEach((r) => payReceivable(d, r));
      maybeRelease(d, o);
    }
    if (status === 'Cancelado') {
      const ops = d.productionOrders.filter((x) => x.orderId === o.id && x.status !== 'Cancelada' && x.status !== 'Concluída');
      if (ops.length) {
        if (!note || note.trim().length < 5) throw new Error(`O pedido tem OP vinculada (${ops.map((x) => x.number).join(', ')}). Informe o motivo do cancelamento.`);
        const inProd = ops.filter((x) => isReleased(x));
        if (inProd.length && me().role !== 'admin') throw new Error(`Produção já iniciada (${inProd.map((x) => `${x.number}: ${x.status}`).join(', ')}). O cancelamento exige autorização do Administrador.`);
        ops.forEach((x) => {
          const incurred = actualCost(d, x).total;
          x.cancellation = { at: nowIso(), by: actor(), reason: note, incurredCost: incurred };
          addHistory(x, { by: actor(), text: `OP cancelada pelo cancelamento do pedido ${pv(o.number)}${isReleased(x) ? ` — produção iniciada, custos incorridos ${money(incurred)}` : ''}`, field: 'status', from: x.status, to: 'Cancelada', reason: note });
          x.status = 'Cancelada';
          audit(d, 'OP', 'OP cancelada', `${x.number} — ${note}${isReleased(x) ? ` — custo incorrido ${money(incurred)}` : ''}`);
        });
      }
      const anyPaid = recs.some((r) => r.status === 'Pago');
      recs.forEach((r) => {
        if (r.status === 'Pendente' || r.status === 'Atrasado') r.status = 'Cancelado';
      });
      // Regra: cancelado sem recebimento → estorna a venda; com recebimento → usar reembolso
      if (!anyPaid) reverseSale(d, o, `pedido #${o.number} cancelado`, actor());
      log(d, `Pedido #${o.number} cancelado`, 'order');
    }
    if (status === 'Reembolsado') {
      const paid = recs.filter((r) => r.status === 'Pago');
      const amount = round2(paid.reduce((a, r) => a + r.amount, 0) || o.total);
      paid.forEach((r) => (r.status = 'Reembolsado'));
      d.payables.unshift({
        id: uid('p'),
        code: nextCode(d.payables, 'CP'),
        supplier: o.customerName,
        category: 'Outros',
        description: `Reembolso do pedido #${o.number}`,
        amount,
        dueDate: isoDate(today()),
        recurrence: 'Única',
        status: 'Pago',
        paidAt: nowIso(),
        orderId: o.id,
        createdAt: nowIso(),
        accounting: 'none',
        costCenter: 'Comercial',
      });
      d.ledger.push({ id: uid('l'), date: nowIso(), type: 'saida', description: `Reembolso pedido #${o.number}`, category: 'Reembolso', amount, refType: 'refund', refId: o.id });
      postRefund(d, o, amount, actor());
      log(d, `Reembolso do pedido #${o.number} registrado`, 'finance');
    }
    if (['Aguardando pagamento', 'Pagamento em análise'].includes(status) && !recs.length) createReceivables(d, o);
  };

  const priceDiff = (a: Product, b: Product) => {
    const out: string[] = [];
    if (a.basePrice !== b.basePrice) out.push(`Preço base: ${money(a.basePrice)} → ${money(b.basePrice)}`);
    if (a.unitPrice !== b.unitPrice) out.push(`Preço variável: ${money(a.unitPrice)} → ${money(b.unitPrice)}`);
    if (a.productionDays !== b.productionDays) out.push(`Prazo: ${a.productionDays} → ${b.productionDays} dias`);
    const tiers = (p: Product) => p.quantityTiers.map((t) => `${t.qty}:${t.price}`).join('|');
    if (tiers(a) !== tiers(b)) out.push(`Faixas de quantidade: ${b.quantityTiers.map((t) => `${t.qty} un ${money(t.price)}`).join(', ')}`);
    const choices = (p: Product) => new Map(p.optionGroups.flatMap((g) => g.choices.map((c) => [`${g.label} › ${c.label}`, `${c.price}|${c.mode}|${c.days ?? 0}`] as const)));
    const ca = choices(a);
    const cb = choices(b);
    cb.forEach((v, k) => {
      if (!ca.has(k)) out.push(`Nova opção: ${k}`);
      else if (ca.get(k) !== v) out.push(`${k}: ${ca.get(k)!.split('|')[0]} → ${v.split('|')[0]} (${v.split('|')[1]})`);
    });
    ca.forEach((_, k) => !cb.has(k) && out.push(`Opção removida: ${k}`));
    return out;
  };

  return {
    resetDemo: () => commit((d) => Object.assign(d, createSeed())),

    // ---------- Carrinho ----------
    addToCart: (productId: string, config: ItemConfig, artFileName?: string) =>
      commit((d) => {
        const p = d.products.find((x) => x.id === productId);
        if (!p || !isPublic(p)) throw new Error('Produto indisponível na loja online.');
        d.cart.push({ id: uid('ci'), productId, config, artFileName, addedAt: nowIso() });
      }),
    updateCartItem: (id: string, patch: { config?: ItemConfig; artFileName?: string }) =>
      commit((d) => {
        const it = d.cart.find((x) => x.id === id);
        if (it) Object.assign(it, patch);
      }),
    removeFromCart: (id: string) => commit((d) => void (d.cart = d.cart.filter((x) => x.id !== id))),
    /** Repetir pedido: copia as configurações; o preço é o da regra ATUAL (recalculado). */
    repeatOrder: (orderId: string) => {
      let added = 0;
      commit((d) => {
        const o = d.orders.find((x) => x.id === orderId);
        if (!o) return;
        o.items.forEach((it) => {
          if (d.products.some((p) => p.id === it.productId && isPublic(p))) {
            d.cart.push({ id: uid('ci'), productId: it.productId, config: structuredClone(it.config), addedAt: nowIso() });
            added++;
          }
        });
      });
      return added;
    },

    // ---------- Sessão do cliente (simulada) ----------
    // TODO(autenticação real): provedor de identidade (JWT/OAuth), senha com hash (bcrypt/argon2) no backend.
    loginCustomer: (email: string) => {
      const c = get().customers.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
      if (!c) return null;
      commit((d) => void (d.sessionCustomerId = c.id));
      return c;
    },
    registerCustomer: (data: { name: string; email: string; phone: string; city: string }) => {
      let created: Customer | null = null;
      commit((d) => {
        created = upsertCustomer(d, data, 'site');
        d.sessionCustomerId = created.id;
      });
      return created as Customer | null;
    },
    /** Recuperação de acesso simulada. TODO(serviço de e-mail): enviar link com token de uso único e expiração. */
    requestPasswordReset: (email: string) => {
      const exists = get().customers.some((c) => c.email.toLowerCase() === email.trim().toLowerCase());
      commit((d) => audit(d, 'Clientes', 'Recuperação de acesso', `Solicitada para ${email}${exists ? '' : ' (e-mail não cadastrado)'}`, 'Cliente (site)'));
      return exists;
    },
    updateProfile: (patch: Partial<Customer>) =>
      commit((d) => {
        const c = d.customers.find((x) => x.id === d.sessionCustomerId);
        if (!c) return;
        Object.assign(c, patch);
        d.orders.forEach((o) => {
          if (o.customerId === c.id) {
            o.customerName = c.name;
            o.customerPhone = c.phone;
          }
        });
        audit(d, 'Clientes', 'Dados cadastrais', `${c.name} atualizou o próprio cadastro`, 'Cliente (site)');
      }),
    logoutCustomer: () => commit((d) => void (d.sessionCustomerId = null)),

    // ---------- Checkout ----------
    placeOrder: (input: CheckoutInput): Order => {
      let created: Order | null = null;
      commit((d) => {
        if (!d.cart.length) throw new Error('Carrinho vazio.');
        // Canal: produtos de atendimento interno (ex.: Offset) não passam pelo checkout público.
        const blockedItem = d.cart.find((ci) => !d.products.some((p) => p.id === ci.productId && isPublic(p)));
        const blocked = blockedItem && d.products.find((p) => p.id === blockedItem.productId);
        if (blockedItem) throw new Error(`${blocked?.name ?? 'Produto'} não está disponível para compra no site. Fale com o atendimento pelo WhatsApp.`);
        // Recalcula todos os itens com os dados atuais do produto (nunca confiar no preço do carrinho).
        const items = d.cart.map((ci) => priceItem(d, ci.productId, ci.config, input.artFiles[ci.id] ?? ci.artFileName));
        const subtotal = round2(items.reduce((a, b) => a + b.price, 0));
        const cust = upsertCustomer(d, { ...input.customer, address: input.delivery.address, city: input.delivery.address?.city }, 'site');
        const cats = items.map((i) => d.products.find((p) => p.id === i.productId)?.categoryId ?? '');
        let coupon: Coupon | null = null;
        if (input.couponCode) {
          const chk = checkCoupon(d.coupons, input.couponCode, { customerId: cust.id, categoryIds: cats });
          if (!chk.coupon) throw new Error(chk.error);
          coupon = chk.coupon;
        }
        const eligible = coupon?.categoryIds?.length ? items.filter((_, i) => coupon!.categoryIds!.includes(cats[i])).reduce((a, b) => a + b.price, 0) : subtotal;
        const discount = couponDiscount(coupon, subtotal, input.delivery.price, eligible);
        if (coupon) coupon.used += 1;
        const number = Math.max(1000, ...d.orders.map((o) => o.number)) + 1;
        const maxDays = Math.max(...items.map((i) => i.days)) + input.delivery.days;
        const o: Order = {
          id: uid('o'),
          number,
          customerId: cust.id,
          customerName: cust.name,
          customerPhone: cust.phone,
          items,
          subtotal,
          shipping: input.delivery.price,
          discount,
          total: Math.max(0, round2(subtotal + input.delivery.price - discount)),
          couponCode: coupon?.code,
          paymentMethod: input.paymentMethod,
          channel: 'site',
          commercialStatus: 'Aguardando pagamento',
          productionStatus: items.every((i) => i.artFileName) ? 'Arte recebida' : 'Aguardando arte',
          createdAt: nowIso(),
          dueDate: isoDate(addBusinessDays(today(), maxDays, d.settings.blockedDates)),
          delivery: { type: input.delivery.type, label: input.delivery.label, address: input.delivery.address },
          files: items.map((i) => i.artFileName).filter(Boolean) as string[],
          history: [{ at: nowIso(), by: 'Cliente (site)', text: `Pedido criado pelo site${input.installments && input.installments > 1 ? ` — ${input.installments}x no cartão` : ''}` }],
          notes: input.notes ?? '',
        };
        d.orders.unshift(o);
        createReceivables(d, o, input.paymentMethod === 'cartao' ? input.installments ?? 1 : 1);
        items.forEach((it) => {
          if (it.artFileName)
            d.arts.unshift({ id: uid('a'), itemId: it.id, fileName: it.artFileName, fileType: it.artFileName.split('.').pop()?.toUpperCase(), customerId: cust.id, customerName: cust.name, orderId: o.id, productName: it.productName, uploadedAt: nowIso(), status: 'Aguardando análise', notes: '', sizeKb: 300 + Math.round(Math.random() * 5000), versions: [{ fileName: it.artFileName, at: nowIso(), by: 'Cliente' }] });
        });
        d.cart = [];
        d.sessionCustomerId = cust.id;
        log(d, `Pedido #${number} criado pelo site (${cust.name})`, 'order');
        audit(d, 'Pedidos', 'Pedido criado', `#${number} pelo site — ${money(o.total)} — preço recalculado no servidor`, 'Cliente (site)');
        created = o;
      });
      // TODO(gateway de pagamento): criar cobrança Pix/cartão no gateway e salvar o id da transação.
      // TODO(serviço de e-mail): enviar confirmação do pedido ao cliente.
      return created as unknown as Order;
    },

    // ---------- Orçamentos / WhatsApp ----------
    createQuote: (q: QuoteInput): Order => {
      let created: Order | null = null;
      commit((d) => {
        if (isOffset(d.products.find((p) => p.id === q.productId))) throw new Error('Produtos Offset são orçados pelo "Orçamento Offset" dentro da conversa do WhatsApp.');
        const it = priceItem(d, q.productId, q.config);
        const cust = q.customerId ? d.customers.find((c) => c.id === q.customerId)! : upsertCustomer(d, { name: q.name, phone: q.phone }, q.channel);
        const number = Math.max(1000, ...d.orders.map((o) => o.number)) + 1;
        const o: Order = {
          id: uid('o'),
          number,
          customerId: cust.id,
          customerName: cust.name,
          customerPhone: cust.phone,
          items: [it],
          subtotal: it.price,
          shipping: 0,
          discount: 0,
          total: it.price,
          paymentMethod: 'pix',
          channel: q.channel,
          commercialStatus: 'Orçamento',
          productionStatus: 'Aguardando arte',
          createdAt: nowIso(),
          dueDate: isoDate(addBusinessDays(today(), it.days, d.settings.blockedDates)),
          delivery: { type: 'retirada', label: 'Retirada na loja' },
          files: [],
          history: [{ at: nowIso(), by: actor(), text: 'Orçamento criado' }],
          notes: '',
          conversationId: q.conversationId,
        };
        d.orders.unshift(o);
        if (q.conversationId) {
          const conv = d.conversations.find((c) => c.id === q.conversationId);
          if (conv) {
            conv.customerId = cust.id;
            conv.orderId = o.id;
          }
        }
        log(d, `Orçamento #${number} criado para ${cust.name}`, 'order');
        audit(d, 'Orçamentos', 'Orçamento criado', `#${number} — ${cust.name} — ${money(o.total)}`);
        created = o;
      });
      return created as unknown as Order;
    },
    convertQuote: (orderId: string, paymentMethod: PaymentMethod = 'pix') =>
      commit((d) => {
        const o = d.orders.find((x) => x.id === orderId);
        if (!o) return;
        o.paymentMethod = paymentMethod;
        applyCommercial(d, o, 'Aguardando pagamento');
        if (!d.receivables.some((r) => r.orderId === o.id)) createReceivables(d, o);
        log(d, `Orçamento #${o.number} transformado em pedido`, 'order');
      }),

    // ---------- Pedidos ----------
    setCommercialStatus: (orderId: string, status: CommercialStatus, note?: string) =>
      commit((d) => {
        const o = d.orders.find((x) => x.id === orderId);
        if (o) applyCommercial(d, o, status, note);
      }),
    setProductionStatus: (orderId: string, status: ProductionStatus, note?: string) =>
      commit((d) => {
        const o = d.orders.find((x) => x.id === orderId);
        if (!o || o.productionStatus === status) return;
        const prev = o.productionStatus;
        o.productionStatus = status;
        pushHistory(o, `Produção: "${prev}" → "${status}"`, note);
        log(d, `Pedido #${o.number} movido para "${status}"`, 'order');
        audit(d, 'Produção', 'Status de produção', `Pedido #${o.number}: "${prev}" → "${status}"${note ? ` — ${note}` : ''}`);
        // TODO(API do WhatsApp / e-mail): notificar o cliente quando o pedido ficar pronto ou for enviado.
      }),
    addOrderNote: (orderId: string, text: string) =>
      commit((d) => {
        const o = d.orders.find((x) => x.id === orderId);
        if (!o) return;
        o.notes = text;
        pushHistory(o, 'Observações internas atualizadas');
      }),
    /** Desconto concedido após a criação: mantém histórico, ajusta o recebível e contabiliza. */
    applyDiscount: (orderId: string, amount: number, reason: string) =>
      commit((d) => {
        const o = d.orders.find((x) => x.id === orderId);
        if (!o) throw new Error('Pedido não encontrado.');
        const v = round2(amount);
        if (!(v > 0)) throw new Error('Informe um valor de desconto maior que zero.');
        const pending = d.receivables.filter((r) => r.orderId === o.id && ['Pendente', 'Atrasado'].includes(r.status)).sort((a, b) => b.dueDate.localeCompare(a.dueDate));
        const open = round2(pending.reduce((a, r) => a + r.amount, 0));
        if (v > open) throw new Error(`O desconto não pode passar do saldo em aberto (${money(open)}).`);
        let left = v;
        for (const r of pending) {
          const cut = Math.min(left, r.amount);
          r.amount = round2(r.amount - cut);
          r.discount = round2((r.discount ?? 0) + cut);
          left = round2(left - cut);
          if (r.amount === 0) r.status = 'Cancelado';
          if (!left) break;
        }
        const before = o.total;
        o.discount = round2(o.discount + v);
        o.total = round2(o.total - v);
        pushHistory(o, `Desconto de ${money(v)} concedido (total ${money(before)} → ${money(o.total)})`, reason);
        postDiscount(d, o, v, actor());
        audit(d, 'Pedidos', 'Desconto após criação', `Pedido #${o.number}: −${money(v)} — ${reason}`);
      }),

    // ---------- Contas a receber ----------
    markReceivablePaid: (id: string, method?: PaymentMethod, transactionId?: string) =>
      commit((d) => {
        const r = d.receivables.find((x) => x.id === id);
        if (!r) return;
        payReceivable(d, r, method, transactionId);
        // Regra: pagamento confirmado altera o status do pedido (quando todas as parcelas pagas)
        const o = r.orderId ? d.orders.find((x) => x.id === r.orderId) : undefined;
        if (o && o.commercialStatus !== 'Pago') {
          const open = d.receivables.some((x) => x.orderId === o.id && ['Pendente', 'Atrasado'].includes(x.status));
          if (!open) {
            o.commercialStatus = 'Pago';
            pushHistory(o, `Pagamento confirmado no financeiro (${r.code})`);
            maybeRelease(d, o);
          } else pushHistory(o, `Parcela recebida (${r.code})`);
        }
      }),
    saveReceivable: (r: Partial<Receivable> & { customerName: string; amount: number; dueDate: string; description: string; paymentMethod: PaymentMethod }) =>
      commit((d) => {
        if (r.id) {
          const ex = d.receivables.find((x) => x.id === r.id);
          if (!ex) return;
          const amountChanged = ex.amount !== r.amount;
          const before = ex.amount;
          Object.assign(ex, r);
          if (amountChanged && !ex.orderId) {
            const e = findEntry(d, 'receivable', ex.id, 'accrual');
            if (e) reverse(d, e.id, 'valor alterado', actor());
            postReceivableAccrual(d, ex, actor());
          }
          audit(d, 'Financeiro', 'Conta a receber editada', `${ex.code}${amountChanged ? `: ${money(before)} → ${money(ex.amount)}` : ''}`);
        } else {
          const nr = { status: 'Pendente', ...r, id: uid('r'), code: nextCode(d.receivables, 'CR'), createdAt: nowIso() } as Receivable;
          d.receivables.unshift(nr);
          postReceivableAccrual(d, nr, actor());
          log(d, `Conta a receber lançada: ${r.description}`, 'finance');
          audit(d, 'Financeiro', 'Conta a receber criada', `${nr.code} — ${nr.customerName} — ${money(nr.amount)}`);
        }
      }),
    setReceivableStatus: (id: string, status: FinanceStatus) =>
      commit((d) => {
        const r = d.receivables.find((x) => x.id === id);
        if (!r) return;
        if (status === 'Pago') return payReceivable(d, r);
        const prev = r.status;
        r.status = status;
        if (status === 'Cancelado' && !r.orderId) {
          const e = findEntry(d, 'receivable', r.id, 'accrual');
          if (e) reverse(d, e.id, `${r.code} cancelada`, actor());
        }
        audit(d, 'Financeiro', 'Status de recebimento', `${r.code}: ${prev} → ${status}`);
      }),

    // ---------- Contas a pagar ----------
    savePayable: (p: Partial<Payable> & Pick<Payable, 'supplier' | 'category' | 'description' | 'amount' | 'dueDate' | 'recurrence'>) =>
      commit((d) => {
        if (p.id) {
          const ex = d.payables.find((x) => x.id === p.id);
          if (!ex) return;
          const changed = ex.amount !== p.amount || ex.category !== p.category;
          const before = `${ex.category} ${money(ex.amount)}`;
          Object.assign(ex, p);
          if (changed && ex.status !== 'Pago') {
            reversePayableAccrual(d, ex, 'valor ou categoria alterados', actor());
            postPayableAccrual(d, ex, actor());
          }
          audit(d, 'Financeiro', 'Conta a pagar editada', `${ex.code}${changed ? `: ${before} → ${ex.category} ${money(ex.amount)}` : ''}`);
        } else {
          const np = { status: 'Pendente', ...p, id: uid('p'), code: nextCode(d.payables, 'CP'), createdAt: nowIso() } as Payable;
          d.payables.unshift(np);
          postPayableAccrual(d, np, actor());
          log(d, `Conta a pagar lançada: ${p.supplier}`, 'finance');
          audit(d, 'Financeiro', 'Conta a pagar criada', `${np.code} — ${np.supplier} — ${money(np.amount)}${np.orderId ? ' (vinculada a pedido)' : ''}`);
        }
      }),
    markPayablePaid: (id: string, receipt?: string, account?: string) =>
      commit((d) => {
        const p = d.payables.find((x) => x.id === id);
        if (!p || p.status === 'Pago') return;
        p.status = 'Pago';
        p.paidAt = nowIso();
        if (receipt) p.receipt = receipt;
        if (account) p.paymentAccount = account;
        d.ledger.push({ id: uid('l'), date: p.paidAt, type: 'saida', description: `${p.supplier} — ${p.description}`, category: p.category, amount: p.amount, refType: 'payable', refId: p.id });
        postPayablePayment(d, p, actor());
        log(d, `Pagamento de ${p.supplier} registrado`, 'finance');
        audit(d, 'Financeiro', 'Baixa de pagamento', `${p.code} — ${p.supplier} — ${money(p.amount)}${receipt ? ` — comprovante ${receipt}` : ''}`);
        // Recorrência: gera a próxima parcela automaticamente
        if (p.recurrence !== 'Única') {
          const next = parseDate(p.dueDate);
          if (p.recurrence === 'Semanal') next.setDate(next.getDate() + 7);
          else if (p.recurrence === 'Mensal') next.setMonth(next.getMonth() + 1);
          else next.setFullYear(next.getFullYear() + 1);
          const np: Payable = { ...p, id: uid('p'), code: nextCode(d.payables, 'CP'), status: 'Pendente', paidAt: undefined, receipt: undefined, dueDate: isoDate(next), createdAt: nowIso() };
          d.payables.unshift(np);
          postPayableAccrual(d, np, actor());
        }
      }),
    setPayableStatus: (id: string, status: FinanceStatus) =>
      commit((d) => {
        const p = d.payables.find((x) => x.id === id);
        if (!p) return;
        p.status = status;
        if (status === 'Cancelado') reversePayableAccrual(d, p, `${p.code} cancelada`, actor());
        audit(d, 'Financeiro', 'Status de pagamento', `${p.code} → ${status}`);
      }),
    /** Exclusão lógica: lançamentos contábeis são estornados, nunca apagados. */
    deletePayable: (id: string) =>
      commit((d) => {
        const p = d.payables.find((x) => x.id === id);
        if (!p) return;
        if (p.status === 'Pago') throw new Error('Conta já paga não pode ser excluída. Estorne o pagamento na contabilidade.');
        reversePayableAccrual(d, p, `${p.code} excluída`, actor());
        d.payables = d.payables.filter((x) => x.id !== id);
        audit(d, 'Financeiro', 'Conta a pagar excluída', `${p.code} — ${p.supplier} — ${money(p.amount)} (provisão estornada)`);
      }),

    // ---------- Produtos ----------
    saveProduct: (p: Product) =>
      commit((d) => {
        const i = d.products.findIndex((x) => x.id === p.id);
        const prevChannel = i >= 0 ? d.products[i].channel : 'site_publico';
        if (p.channel !== prevChannel || (i >= 0 && d.products[i].productionType !== p.productionType)) {
          if (!OFFSET_PERM.channels(me().role)) throw new Error('Somente o Administrador altera canal e tipo de produção.');
          if (i >= 0) audit(d, 'Produtos', 'Canal de venda', `${p.name}: ${d.products[i].channel} → ${p.channel} · ${d.products[i].productionType} → ${p.productionType}`);
        }
        // Itens que deixaram de ser públicos saem dos carrinhos.
        if (p.channel === 'whatsapp_interno') d.cart = d.cart.filter((c) => c.productId !== p.id);
        if (i >= 0) {
          const changes = priceDiff(d.products[i], p);
          const next = { ...p, priceVersion: d.products[i].priceVersion };
          if (changes.length) {
            // Versionamento: pedidos antigos guardam priceVersion e o preço calculado na época.
            next.priceVersion = d.products[i].priceVersion + 1;
            d.priceHistory.unshift({ id: uid('ph'), at: nowIso(), user: actor(), productId: p.id, productName: p.name, version: next.priceVersion, changes });
            audit(d, 'Regras de preço', 'Preço alterado', `${p.name} v${next.priceVersion}: ${changes.join('; ')}`);
          }
          d.products[i] = next;
        } else d.products.unshift(p);
        log(d, `Produto "${p.name}" ${i >= 0 ? 'atualizado' : 'cadastrado'}`, 'product');
        audit(d, 'Produtos', i >= 0 ? 'Produto editado' : 'Produto cadastrado', p.name);
      }),
    deleteProduct: (id: string) =>
      commit((d) => {
        const p = d.products.find((x) => x.id === id);
        d.products = d.products.filter((x) => x.id !== id);
        d.cart = d.cart.filter((x) => x.productId !== id);
        if (p) {
          log(d, `Produto "${p.name}" excluído`, 'product');
          audit(d, 'Produtos', 'Produto excluído', p.name);
        }
      }),

    // ---------- Clientes ----------
    saveCustomer: (c: Customer) =>
      commit((d) => {
        const i = d.customers.findIndex((x) => x.id === c.id);
        if (i >= 0) d.customers[i] = c;
        else d.customers.unshift(c);
        d.orders.forEach((o) => {
          if (o.customerId === c.id) {
            o.customerName = c.name;
            o.customerPhone = c.phone;
          }
        });
        audit(d, 'Clientes', i >= 0 ? 'Cliente editado' : 'Cliente cadastrado', c.name);
      }),

    // ---------- Artes ----------
    // TODO(armazenamento de arquivos): upload real para storage privado (S3/GCS) com URL assinada, antivírus e preflight.
    setArtStatus: (id: string, status: ArtStatus, notes: string) =>
      commit((d) => {
        const a = d.arts.find((x) => x.id === id);
        if (!a) return;
        a.status = status;
        a.notes = notes;
        const o = a.orderId ? d.orders.find((x) => x.id === a.orderId) : undefined;
        if (o) {
          const prev = o.productionStatus;
          if (status === 'Reprovada') o.productionStatus = 'Aguardando arte';
          else if (status === 'Aguardando análise') o.productionStatus = 'Arte em análise';
          else o.productionStatus = 'Aguardando aprovação';
          pushHistory(o, `Arte "${a.fileName}" ${status.toLowerCase()}${notes ? `: ${notes}` : ''}`);
          if (status === 'Aprovada') maybeRelease(d, o);
          if (prev !== o.productionStatus) o.history.push({ at: nowIso(), by: 'Sistema', text: `Produção: "${prev}" → "${o.productionStatus}"` });
        }
        log(d, `Arte "${a.fileName}" ${status.toLowerCase()}`, 'art');
        audit(d, 'Artes', `Arte ${status.toLowerCase()}`, `${a.fileName}${o ? ` — pedido #${o.number}` : ''}${notes ? ` — ${notes}` : ''}`);
      }),
    /** Envio ou substituição de arte (mantém versões anteriores). */
    uploadArt: (orderId: string, fileName: string, itemId?: string) =>
      commit((d) => {
        const o = d.orders.find((x) => x.id === orderId);
        if (!o) return;
        const item = o.items.find((i) => i.id === itemId) ?? o.items[0];
        const existing = d.arts.find((a) => a.orderId === o.id && (a.itemId ?? o.items[0]?.id) === item?.id);
        if (existing) {
          existing.versions = [...(existing.versions ?? [{ fileName: existing.fileName, at: existing.uploadedAt, by: 'Cliente' }]), { fileName, at: nowIso(), by: 'Cliente' }];
          existing.fileName = fileName;
          existing.uploadedAt = nowIso();
          existing.status = 'Aguardando análise';
          existing.customerApprovedAt = undefined;
          existing.notes = '';
        } else {
          d.arts.unshift({ id: uid('a'), itemId: item?.id, fileName, fileType: fileName.split('.').pop()?.toUpperCase(), customerId: o.customerId, customerName: o.customerName, orderId: o.id, productName: item?.productName ?? '', uploadedAt: nowIso(), status: 'Aguardando análise', notes: '', sizeKb: 500 + Math.round(Math.random() * 4000), versions: [{ fileName, at: nowIso(), by: 'Cliente' }] });
        }
        if (item) item.artFileName = fileName;
        o.files.push(fileName);
        o.productionStatus = 'Arte recebida';
        o.history.push({ at: nowIso(), by: 'Cliente', text: `${existing ? 'Arte substituída' : 'Arte enviada'}: ${fileName}${item ? ` (${item.productName})` : ''}` });
        log(d, `Arte "${fileName}" enviada para o pedido #${o.number}`, 'art');
        audit(d, 'Artes', existing ? 'Arte substituída' : 'Arte enviada', `${fileName} — pedido #${o.number}`, 'Cliente (site)');
      }),
    /** Registro da aprovação do cliente sobre a prova da arte. */
    customerApproveArt: (artId: string) =>
      commit((d) => {
        const a = d.arts.find((x) => x.id === artId);
        if (!a) return;
        a.customerApprovedAt = nowIso();
        const o = d.orders.find((x) => x.id === a.orderId);
        o?.history.push({ at: nowIso(), by: 'Cliente', text: `Cliente aprovou a prova da arte "${a.fileName}"` });
        audit(d, 'Artes', 'Aprovação do cliente', `${a.fileName}${o ? ` — pedido #${o.number}` : ''}`, 'Cliente (site)');
      }),

    // ---------- WhatsApp (simulado) ----------
    // TODO(API do WhatsApp): WhatsApp Business Cloud API — webhook de mensagens recebidas, envio, templates e mídia.
    sendMessage: (convId: string, text: string, quote?: ChatMessage['quote'], from: ChatMessage['from'] = 'atendente') =>
      commit((d) => {
        const c = d.conversations.find((x) => x.id === convId);
        if (!c) return;
        c.messages.push({ id: uid('m'), from, text, at: nowIso(), quote });
        if (from === 'atendente' && c.status === 'Resolvida') c.status = 'Aberta';
        if (from === 'cliente' && c.status === 'Aguardando cliente') c.status = 'Aberta';
      }),
    markRead: (convId: string) =>
      commit((d) => {
        const c = d.conversations.find((x) => x.id === convId);
        if (c) c.unread = 0;
      }),
    setConversationStatus: (convId: string, status: ConversationStatus) =>
      commit((d) => {
        const c = d.conversations.find((x) => x.id === convId);
        if (c) c.status = status;
      }),
    linkConversationOrder: (convId: string, orderId: string) =>
      commit((d) => {
        const c = d.conversations.find((x) => x.id === convId);
        if (c) c.orderId = orderId;
      }),

    // ---------- Orçamento Offset no atendimento (seção 25) ----------
    saveOffsetQuote: (convId: string, input: OffsetQuoteInput, opts: { quoteId?: string; reason?: string } = {}): OffsetQuote => {
      let saved: OffsetQuote | null = null;
      commit((d) => {
        const role = me().role;
        if (!OFFSET_PERM.quote(role)) throw new Error('Seu perfil não cria orçamento Offset.');
        const conv = d.conversations.find((c) => c.id === convId);
        if (!conv) throw new Error('O orçamento Offset é criado dentro de uma conversa do WhatsApp.');
        const errs = validateQuote(d, input, { canBelowMin: OFFSET_PERM.belowMinMargin(role) });
        if (errs.length) throw new Error([...new Set(errs.map((e) => e.message))].join(' '));
        const product = d.products.find((p) => p.id === input.productId)!;
        const calc = calcQuote(d, input);
        const cust = conv.customerId ? d.customers.find((c) => c.id === conv.customerId)! : upsertCustomer(d, { name: conv.name, phone: conv.phone }, 'whatsapp');
        conv.customerId = cust.id;
        const now = nowIso();
        let q = opts.quoteId ? d.offsetQuotes.find((x) => x.id === opts.quoteId) : undefined;
        if (opts.quoteId && !q) throw new Error('Orçamento não encontrado.');
        if (q) {
          if (['Convertido', 'Cancelado'].includes(q.status)) throw new Error(`Orçamento ${q.status.toLowerCase()} não pode ser revisado.`);
          if (!opts.reason?.trim()) throw new Error('Informe o motivo da revisão.');
          const rev = currentRev(q).rev + 1;
          q.revisions.push({ rev, at: now, by: actor(), input: structuredClone(input), calc, reason: opts.reason.trim() });
          q.productId = product.id;
          q.productName = product.name;
          q.status = 'Rascunho';
          q.approval = undefined;
          q.refusal = undefined;
          q.validUntil = isoDate(addDays(today(), d.opConfig.quoteValidityDays));
          q.history.push({ at: now, by: actor(), text: `Revisão ${rev} — ${opts.reason.trim()}` });
          audit(d, 'Orçamento Offset', 'Revisão', `${q.number} rev. ${rev} — ${money(calc.price)} — ${opts.reason.trim()}`);
          conv.messages.push({ id: uid('m'), from: 'sistema', text: `${q.number} revisão ${rev} salva (interno)`, at: now });
        } else {
          q = {
            id: uid('oq'), number: nextQuoteNumber(d), conversationId: conv.id, customerId: cust.id, customerName: cust.name, phone: conv.phone, attendant: actor(),
            productId: product.id, productName: product.name, status: 'Rascunho', revisions: [{ rev: 1, at: now, by: actor(), input: structuredClone(input), calc }],
            validUntil: isoDate(addDays(today(), d.opConfig.quoteValidityDays)), createdAt: now, history: [{ at: now, by: actor(), text: `Rascunho criado na conversa com ${conv.name}` }],
          };
          d.offsetQuotes.unshift(q);
          audit(d, 'Orçamento Offset', 'Criação', `${q.number} — ${cust.name} — ${product.name} — ${input.quantity} un — ${money(calc.price)}`);
          conv.messages.push({ id: uid('m'), from: 'sistema', text: `${q.number} criado como rascunho (interno)`, at: now });
          log(d, `Orçamento Offset ${q.number} criado para ${cust.name}`, 'order');
        }
        saved = q;
      });
      return saved as unknown as OffsetQuote;
    },
    sendOffsetQuote: (quoteId: string) =>
      commit((d) => {
        if (!OFFSET_PERM.quote(me().role)) throw new Error('Seu perfil não envia orçamento Offset.');
        const q = d.offsetQuotes.find((x) => x.id === quoteId);
        if (!q) throw new Error('Orçamento não encontrado.');
        if (!['Rascunho', 'Enviado'].includes(q.status)) throw new Error(`Orçamento ${q.status.toLowerCase()} não pode ser enviado.`);
        const conv = d.conversations.find((c) => c.id === q.conversationId);
        if (!conv) throw new Error('Conversa não encontrada.');
        const r = currentRev(q);
        const now = nowIso();
        r.sentAt = now;
        r.sentBy = actor();
        q.status = 'Enviado';
        // Somente o resumo comercial vai ao cliente: sem custos, margem, máquina ou chapas.
        conv.messages.push({ id: uid('m'), from: 'atendente', text: 'Segue o orçamento 👇 Para aprovar, é só responder "aprovado".', at: now, quote: { title: `Orçamento ${q.number}`, productName: q.productName, summary: clientSummary(d, q), total: r.calc.price, days: r.input.productionDays, offsetQuoteId: q.id } });
        if (conv.status === 'Resolvida') conv.status = 'Aguardando cliente';
        q.history.push({ at: now, by: actor(), text: `Resumo da revisão ${r.rev} enviado pelo WhatsApp` });
        audit(d, 'Orçamento Offset', 'Envio ao cliente', `${q.number} rev. ${r.rev} — ${money(r.calc.price)}`);
      }),
    approveOffsetQuote: (quoteId: string, note: string) =>
      commit((d) => {
        if (!OFFSET_PERM.quote(me().role)) throw new Error('Seu perfil não registra aprovação.');
        const q = d.offsetQuotes.find((x) => x.id === quoteId);
        if (!q) throw new Error('Orçamento não encontrado.');
        const r = currentRev(q);
        if (q.status !== 'Enviado' || !r.sentAt) throw new Error('Envie o resumo da revisão atual ao cliente antes de registrar a aprovação.');
        if (parseDate(q.validUntil) < today()) throw new Error(`Orçamento vencido em ${q.validUntil.split('-').reverse().join('/')}. Faça uma revisão para atualizar preço e validade.`);
        if (!note.trim()) throw new Error('Registre como o cliente aprovou (ex.: mensagem "aprovado").');
        const now = nowIso();
        q.status = 'Aprovado';
        q.approval = { at: now, by: actor(), rev: r.rev, note: note.trim() };
        q.history.push({ at: now, by: actor(), text: `Aprovação do cliente registrada (rev. ${r.rev}) — ${note.trim()}` });
        const conv = d.conversations.find((c) => c.id === q.conversationId);
        conv?.messages.push({ id: uid('m'), from: 'sistema', text: `Aprovação do ${q.number} (rev. ${r.rev}) registrada por ${actor()}`, at: now });
        audit(d, 'Orçamento Offset', 'Aprovação do cliente', `${q.number} rev. ${r.rev} — ${note.trim()}`);
      }),
    refuseOffsetQuote: (quoteId: string, reason: string) =>
      commit((d) => {
        if (!OFFSET_PERM.quote(me().role)) throw new Error('Seu perfil não altera orçamento Offset.');
        const q = d.offsetQuotes.find((x) => x.id === quoteId);
        if (!q) throw new Error('Orçamento não encontrado.');
        if (['Convertido', 'Cancelado', 'Recusado'].includes(q.status)) throw new Error(`Orçamento já ${q.status.toLowerCase()}.`);
        if (!reason.trim()) throw new Error('Informe o motivo da recusa.');
        q.status = 'Recusado';
        q.refusal = { at: nowIso(), by: actor(), reason: reason.trim() };
        q.history.push({ at: nowIso(), by: actor(), text: `Recusado — ${reason.trim()}` });
        audit(d, 'Orçamento Offset', 'Recusa', `${q.number} — ${reason.trim()}`);
      }),
    convertOffsetQuote: (quoteId: string, paymentMethod: PaymentMethod, requestId: string): Order => {
      let created: Order | null = null;
      commit((d) => {
        const q = d.offsetQuotes.find((x) => x.id === quoteId);
        if (!q) throw new Error('Orçamento não encontrado.');
        if (d.processedRequests.includes(requestId) || q.status === 'Convertido') {
          created = d.orders.find((o) => o.id === q.orderId) ?? null;
          return;
        }
        if (!OFFSET_PERM.quote(me().role)) throw new Error('Seu perfil não converte orçamento em pedido.');
        const r = currentRev(q);
        if (q.status !== 'Aprovado' || q.approval?.rev !== r.rev) throw new Error('Somente orçamento aprovado pelo cliente (revisão atual) pode virar pedido.');
        const product = d.products.find((p) => p.id === q.productId);
        if (!product) throw new Error('Produto não encontrado.');
        const cust = d.customers.find((c) => c.id === q.customerId)!;
        const now = nowIso();
        const number = Math.max(1000, ...d.orders.map((o) => o.number)) + 1;
        const summary = [...clientSummary(d, q).slice(0, -1), `Orçamento ${q.number} rev. ${r.rev}`];
        const item: OrderItem = { id: uid('it'), productId: product.id, productName: product.name, config: { quantity: r.input.quantity, selections: {}, urgency: 'normal', notes: r.input.notes }, summary, price: r.calc.price, days: r.input.productionDays, priceVersion: product.priceVersion };
        const o: Order = {
          id: uid('o'), number, customerId: cust.id, customerName: cust.name, customerPhone: cust.phone, items: [item],
          subtotal: r.calc.price, shipping: 0, discount: 0, total: r.calc.price, paymentMethod, channel: 'whatsapp',
          commercialStatus: 'Aguardando pagamento', productionStatus: 'Aguardando arte', createdAt: now,
          dueDate: isoDate(addBusinessDays(today(), r.input.productionDays, d.settings.blockedDates)),
          delivery: { type: 'retirada', label: 'Retirada na loja' }, files: [],
          history: [{ at: now, by: actor(), text: `Pedido criado a partir do orçamento ${q.number} (rev. ${r.rev}, aprovado em ${q.approval!.at.slice(0, 10).split('-').reverse().join('/')})` }],
          notes: r.input.notes, conversationId: q.conversationId, offsetQuoteId: q.id,
        };
        d.orders.unshift(o);
        createReceivables(d, o);
        q.status = 'Convertido';
        q.orderId = o.id;
        q.history.push({ at: now, by: actor(), text: `Convertido no pedido ${pv(number)}` });
        d.processedRequests = [requestId, ...d.processedRequests].slice(0, 300);
        const conv = d.conversations.find((c) => c.id === q.conversationId);
        if (conv) {
          conv.orderId = o.id;
          conv.messages.push({ id: uid('m'), from: 'atendente', text: `✅ Pedido ${pv(number)} confirmado! Valor: ${money(o.total)} (${paymentMethod === 'pix' ? `Pix: ${d.settings.pixKey}` : paymentMethod === 'boleto' ? 'boleto enviado por e-mail' : paymentMethod}). Envie a arte final por aqui quando estiver pronta.`, at: now });
          conv.messages.push({ id: uid('m'), from: 'sistema', text: `${q.number} convertido no pedido ${pv(number)} · conta a receber gerada (interno)`, at: now });
        }
        log(d, `Orçamento ${q.number} convertido no pedido #${number}`, 'order');
        audit(d, 'Orçamento Offset', 'Conversão em pedido', `${q.number} → ${pv(number)} — ${money(o.total)}`);
        created = o;
      });
      return created as unknown as Order;
    },

    /** Parâmetros do Offset: custos, margens, validade e templates de mensagem (Orçamentista/Administrador). */
    saveOffsetParams: (p: { opConfig: Partial<DbState['opConfig']>; materials: { id: string; costPerSheet: number }[]; machines: { id: string; hourCost: number; sheetsPerHour: number }[] }) =>
      commit((d) => {
        if (!OFFSET_PERM.params(me().role)) throw new Error('Somente Orçamentista ou Administrador alteram parâmetros do Offset.');
        const c = { ...d.opConfig, ...p.opConfig };
        if (!(c.platePrice >= 0 && c.dieCutPerThousand >= 0)) throw new Error('Custos não podem ser negativos.');
        if (!(c.minMarginPct >= 0 && c.minMarginPct < 90 && c.defaultMarginPct >= c.minMarginPct && c.defaultMarginPct < 90)) throw new Error('Margem padrão deve ser maior ou igual à mínima e menor que 90%.');
        if (!(Number.isInteger(c.quoteValidityDays) && c.quoteValidityDays > 0)) throw new Error('Validade do orçamento deve ser um inteiro de dias maior que zero.');
        const changes: string[] = [];
        (Object.keys(p.opConfig) as (keyof DbState['opConfig'])[]).forEach((k) => {
          if (JSON.stringify(d.opConfig[k]) !== JSON.stringify(c[k])) changes.push(k === 'clientTemplates' ? 'templates de mensagem' : `${k}: ${JSON.stringify(d.opConfig[k])} → ${JSON.stringify(c[k])}`);
        });
        d.opConfig = c;
        p.materials.forEach((m) => {
          const mat = d.materials.find((x) => x.id === m.id);
          if (!mat || mat.costPerSheet === m.costPerSheet) return;
          if (!(m.costPerSheet > 0)) throw new Error(`Custo por folha inválido para ${mat.name}.`);
          changes.push(`${mat.name}: ${money(mat.costPerSheet)} → ${money(m.costPerSheet)}/folha`);
          mat.costPerSheet = m.costPerSheet;
        });
        p.machines.forEach((m) => {
          const mc = d.machines.find((x) => x.id === m.id);
          if (!mc || (mc.hourCost === m.hourCost && mc.sheetsPerHour === m.sheetsPerHour)) return;
          if (!(m.hourCost > 0 && m.sheetsPerHour > 0)) throw new Error(`Valores inválidos para ${mc.name}.`);
          changes.push(`${mc.name}: ${money(mc.hourCost)}/h, ${mc.sheetsPerHour} fl/h → ${money(m.hourCost)}/h, ${m.sheetsPerHour} fl/h`);
          mc.hourCost = m.hourCost;
          mc.sheetsPerHour = m.sheetsPerHour;
        });
        if (changes.length) audit(d, 'Orçamento Offset', 'Parâmetros', changes.join(' · '));
      }),

    // ---------- Contabilidade ----------
    saveAccount: (acc: Account, isNew: boolean) =>
      commit((d) => {
        requireBooks();
        if (isNew) {
          if (d.accounts.some((a) => a.code === acc.code)) throw new Error('Já existe uma conta com este código.');
          const parent = d.accounts.find((a) => a.code === acc.parent);
          if (!parent || !parent.synthetic) throw new Error('A conta pai precisa existir e ser sintética.');
          d.accounts.push(acc);
          d.accounts.sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
          audit(d, 'Contabilidade', 'Conta criada', `${acc.code} ${acc.name}`);
        } else {
          const ex = d.accounts.find((a) => a.code === acc.code);
          if (!ex) return;
          const diff = (['name', 'active', 'allowManual', 'costCenter'] as const).filter((k) => ex[k] !== acc[k]).map((k) => `${k}: ${String(ex[k] ?? '—')} → ${String(acc[k] ?? '—')}`);
          Object.assign(ex, acc);
          audit(d, 'Contabilidade', 'Conta alterada', `${acc.code} — ${diff.join('; ') || 'sem mudanças'}`);
        }
      }),
    saveAccountingMap: (m: AccountingMap) =>
      commit((d) => {
        requireBooks();
        d.accountingMap = m;
        audit(d, 'Contabilidade', 'Parametrização', 'Contas dos lançamentos automáticos atualizadas');
      }),
    postManualEntry: (input: ManualEntryInput, draft: boolean) =>
      commit((d) => {
        const e = post(d, { ...input, origin: { type: 'manual', label: 'Lançamento manual' }, user: actor(), status: draft ? 'rascunho' : 'contabilizado' }, 'manual');
        audit(d, 'Contabilidade', draft ? 'Rascunho salvo' : 'Lançamento manual', `Nº ${e.number} — ${e.history}`);
      }),
    postDraft: (entryId: string) =>
      commit((d) => {
        const e = d.journal.find((x) => x.id === entryId);
        if (!e || e.status !== 'rascunho') return;
        if (d.periods[e.competence.slice(0, 7)]?.status === 'fechado') throw new Error('O período do rascunho está fechado.');
        e.status = 'contabilizado';
        audit(d, 'Contabilidade', 'Rascunho contabilizado', `Nº ${e.number}`);
      }),
    discardDraft: (entryId: string) =>
      commit((d) => {
        const e = d.journal.find((x) => x.id === entryId);
        if (!e || e.status !== 'rascunho') return;
        d.journal = d.journal.filter((x) => x.id !== entryId);
        audit(d, 'Contabilidade', 'Rascunho descartado', `Nº ${e.number} — ${e.history}`);
      }),
    reverseEntry: (entryId: string, reason: string) =>
      commit((d) => {
        if (reason.trim().length < 5) throw new Error('Informe o motivo do estorno.');
        const o = d.journal.find((x) => x.id === entryId);
        const rev = reverse(d, entryId, reason.trim(), actor());
        if (!rev || !o) throw new Error('Só é possível estornar lançamentos contabilizados.');
        if (o.origin.type === 'depreciation' && o.origin.id) delete d.depreciationRuns[o.origin.id];
        audit(d, 'Contabilidade', 'Estorno', `Nº ${o.number} estornado pelo nº ${rev.number} — ${reason}`);
      }),
    runDepreciation: (month: string) =>
      commit((d) => {
        const e = runDepreciation(d, month, actor());
        audit(d, 'Patrimônio', 'Depreciação calculada', `${month} — lançamento nº ${e.number} — ${money(e.lines.reduce((a, l) => a + l.debit, 0))}`);
      }),
    reprocessDepreciation: (month: string, reason: string) =>
      commit((d) => {
        if (reason.trim().length < 5) throw new Error('Informe o motivo do reprocessamento.');
        const id = d.depreciationRuns[month];
        if (id) {
          reverse(d, id, `reprocessamento: ${reason}`, actor(), `${month}-28`);
          delete d.depreciationRuns[month];
        }
        const e = runDepreciation(d, month, actor());
        audit(d, 'Patrimônio', 'Depreciação reprocessada', `${month} — novo lançamento nº ${e.number} — ${reason}`);
      }),
    saveAsset: (a: Asset, payment: 'banco' | 'fornecedor') =>
      commit((d) => {
        const ex = d.assets.find((x) => x.id === a.id);
        if (ex) {
          Object.assign(ex, { description: a.description, costCenter: a.costCenter, responsible: a.responsible, attachments: a.attachments, residual: a.residual, lifeMonths: a.lifeMonths });
          audit(d, 'Patrimônio', 'Bem editado', `${a.code} — vida útil ${a.lifeMonths} meses, residual ${money(a.residual)}`);
          return;
        }
        const code = `PAT-${String(d.assets.reduce((m, x) => Math.max(m, Number(x.code.split('-')[1]) || 0), 0) + 1).padStart(3, '0')}`;
        const asset = { ...a, id: uid('as'), code };
        d.assets.push(asset);
        const m = d.accountingMap;
        post(d, {
          competence: asset.acquiredAt,
          history: `Aquisição ${code} — ${asset.description}`,
          lines: [
            { account: m.assets[asset.category], debit: asset.value, credit: 0, assetId: asset.id, costCenter: asset.costCenter },
            { account: payment === 'banco' ? m.cash.pix : m.suppliers, debit: 0, credit: asset.value, costCenter: asset.costCenter },
          ],
          origin: { type: 'asset', id: asset.id, label: code, kind: 'acquisition' },
          document: asset.document,
          user: actor(),
        });
        if (payment === 'banco') {
          d.ledger.push({ id: uid('l'), date: nowIso(), type: 'saida', description: `Aquisição ${code} — ${asset.description}`, category: 'Imobilizado', amount: asset.value, refType: 'manual' });
        } else {
          d.payables.unshift({ id: uid('p'), code: nextCode(d.payables, 'CP'), supplier: asset.supplier, category: 'Outros', description: `Aquisição ${code} — ${asset.description}`, amount: asset.value, dueDate: isoDate(addDays(today(), 30)), recurrence: 'Única', status: 'Pendente', createdAt: nowIso(), accounting: 'paymentOnly', costCenter: asset.costCenter });
        }
        audit(d, 'Patrimônio', 'Bem cadastrado', `${code} — ${asset.description} — ${money(asset.value)}`);
      }),
    disposeAsset: (id: string, date: string, reason: string) =>
      commit((d) => {
        if (reason.trim().length < 5) throw new Error('Informe o motivo da baixa.');
        const a = d.assets.find((x) => x.id === id);
        if (!a || a.disposedAt) return;
        const m = d.accountingMap;
        const acc = accumulatedOf(d, a.id, date);
        const book = round2(a.value - acc);
        post(d, {
          competence: date,
          history: `Baixa ${a.code} — ${reason}`,
          lines: [
            { account: m.accumulatedDepreciation, debit: acc, credit: 0, assetId: a.id, costCenter: a.costCenter },
            { account: m.disposalLoss, debit: book, credit: 0, assetId: a.id, costCenter: a.costCenter },
            { account: m.assets[a.category], debit: 0, credit: a.value, assetId: a.id, costCenter: a.costCenter },
          ],
          origin: { type: 'asset', id: a.id, label: a.code, kind: 'disposal' },
          user: actor(),
        });
        a.disposedAt = date;
        a.disposalReason = reason;
        audit(d, 'Patrimônio', 'Baixa de bem', `${a.code} — valor contábil ${money(book)} — ${reason}`);
      }),
    closePeriod: (month: string) =>
      commit((d) => {
        requireBooks();
        const failed = monthChecks(d, month).filter((c) => !c.ok);
        if (failed.length) throw new Error(`Não é possível fechar: ${failed.map((f) => f.label.toLowerCase()).join(', ')}.`);
        const p = d.periods[month] ?? { status: 'aberto', log: [] };
        p.status = 'fechado';
        p.log.push({ at: nowIso(), by: actor(), action: 'fechado' });
        d.periods[month] = p;
        audit(d, 'Contabilidade', 'Período fechado', `Competência ${month.slice(5)}/${month.slice(0, 4)}`);
      }),
    reopenPeriod: (month: string, reason: string) =>
      commit((d) => {
        requireBooks();
        if (reason.trim().length < 5) throw new Error('Informe o motivo da reabertura.');
        if (d.yearCloses.some((y) => y.year === Number(month.slice(0, 4)) && !y.reversed)) throw new Error('O exercício está encerrado. Estorne o encerramento anual antes.');
        const p = d.periods[month];
        if (!p) return;
        p.status = 'aberto';
        p.log.push({ at: nowIso(), by: actor(), action: 'reaberto', reason });
        audit(d, 'Contabilidade', 'Período reaberto', `Competência ${month.slice(5)}/${month.slice(0, 4)} — ${reason}`);
      }),
    closeYear: (year: number) =>
      commit((d) => {
        requireBooks();
        if (d.yearCloses.some((y) => y.year === year && !y.reversed)) throw new Error(`O exercício ${year} já foi encerrado. Estorne o encerramento para refazer.`);
        if (`${year}-12-31` > isoDate(today())) throw new Error(`O exercício ${year} ainda não terminou.`);
        const failed = closingChecks(d, year).filter((c) => !c.ok);
        if (failed.length) throw new Error(`Pendências: ${failed.map((f) => `${f.label} (${f.detail})`).join('; ')}.`);
        const sim = closingSimulation(d, year);
        if (!sim.lines.length) throw new Error('Não há saldos de resultado para encerrar.');
        const e = post(d, { competence: `${year}-12-31`, history: `Encerramento do exercício ${year} — transferência do resultado (${money(sim.result)}) para Lucros acumulados`, lines: sim.lines, origin: { type: 'closing', id: String(year), label: `Exercício ${year}`, kind: 'closing' }, user: actor(), document: `Encerramento ${year}` }, 'force');
        d.yearCloses.push({ year, entryId: e.id, at: nowIso(), by: actor() });
        audit(d, 'Contabilidade', 'Encerramento anual', `Exercício ${year} — resultado ${money(sim.result)} — lançamento nº ${e.number}`);
      }),
    reverseYearClose: (year: number, reason: string) =>
      commit((d) => {
        requireBooks();
        if (reason.trim().length < 5) throw new Error('Informe o motivo do estorno do encerramento.');
        const yc = d.yearCloses.find((y) => y.year === year && !y.reversed);
        if (!yc) return;
        yc.reversed = { at: nowIso(), by: actor(), reason };
        const o = d.journal.find((x) => x.id === yc.entryId);
        if (o) {
          const rev = post(d, { competence: `${year}-12-31`, history: `Estorno do encerramento ${year}: ${reason}`, lines: o.lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit })), origin: { type: 'reversal', id: o.id, label: `Estorno nº ${o.number}`, kind: 'closing' }, user: actor() }, 'force');
          rev.reversalOf = o.id;
          o.status = 'estornado';
          o.reversedBy = rev.id;
        }
        audit(d, 'Contabilidade', 'Encerramento estornado', `Exercício ${year} — ${reason}`);
      }),
    logExport: (what: string) => commit((d) => audit(d, 'Relatórios', 'Exportação', what)),

    // ---------- RH: colaboradores ----------
    // TODO(LGPD): dados pessoais criptografados em repouso, acesso por função e log de visualização no servidor.
    saveEmployee: (e: Employee) =>
      commit((d) => {
        if (!canSeePersonal(me().role)) throw new Error('Somente RH ou Administrador podem alterar colaboradores.');
        if (d.employees.some((x) => x.code === e.code && x.id !== e.id)) throw new Error('Já existe colaborador com esta matrícula.');
        const i = d.employees.findIndex((x) => x.id === e.id);
        if (i >= 0) {
          const before = d.employees[i];
          const diff = (['name', 'role', 'department', 'costCenter', 'status', 'bond', 'terminatedAt', 'cpf', 'location'] as const)
            .filter((k) => (before[k] ?? '') !== (e[k] ?? ''))
            .map((k) => (k === 'cpf' ? 'CPF alterado' : `${k}: ${before[k] ?? '—'} → ${e[k] ?? '—'}`));
          if (JSON.stringify(before.bank) !== JSON.stringify(e.bank)) diff.push('dados bancários alterados');
          d.employees[i] = e;
          audit(d, 'RH', 'Colaborador alterado', `${e.code} ${e.name}${diff.length ? ` — ${diff.join('; ')}` : ''}`);
        } else {
          d.employees.push({ ...e, id: uid('e') });
          audit(d, 'RH', 'Colaborador cadastrado', `${e.code} ${e.name} — ${e.department}`);
        }
      }),
    /** Registro de visualização de dados pessoais (CPF, dados bancários). */
    logPersonalView: (employeeId: string, what: string) =>
      commit((d) => {
        if (!canSeePersonal(me().role)) throw new Error('Sem permissão para dados pessoais.');
        const e = d.employees.find((x) => x.id === employeeId);
        audit(d, 'RH', 'Visualização de dados pessoais', `${e?.code} ${e?.name} — ${what}`);
      }),

    // ---------- RH: folha importada ----------
    receivePayroll: (input: PayrollReceiveInput): PayrollImport => {
      let created: PayrollImport | null = null;
      commit((d) => {
        if (!canImportPayroll(me().role)) throw new Error('Sem permissão para importar a folha.');
        const hash = fileHash(input.content);
        const dupFile = d.payrollImports.find((x) => x.fileHash === hash && x.status !== 'Estornado');
        if (dupFile) throw new Error(`Este arquivo já foi importado (${dupFile.fileName}, competência ${dupFile.competence.split('-').reverse().join('/')}).`);
        const official = d.payrollImports.find((x) => x.competence === input.competence && ['Aguardando aprovação', 'Importado', 'Contabilizado'].includes(x.status));
        if (official) {
          if (!input.justification || input.justification.trim().length < 10) throw new Error('Já existe folha para esta competência. Informe uma justificativa (mín. 10 caracteres).');
          if (!canApprovePayroll(me().role)) throw new Error('Segunda folha na mesma competência exige autorização de Administrador ou Contabilidade.');
        }
        const parsed = parseCsv(input.content);
        if (!parsed.headers.length || !parsed.rows.length) throw new Error('Arquivo vazio ou sem linhas de dados.');
        const res = buildRows(parsed, input.mapping, { competence: input.competence, employees: d.employees, departments: d.settings.departments, tolerance: d.payrollConfig.tolerance });
        const errors = [...res.errors];
        const diff = input.informedTotal !== undefined ? round2(res.totals.expected - input.informedTotal) : undefined;
        if (diff !== undefined && Math.abs(diff) > d.payrollConfig.tolerance) errors.push({ line: 0, message: `Total geral (bruto − descontos + encargos + provisões) ${money(res.totals.expected)} difere do informado pelo escritório em ${money(diff)}.` });
        const prev = d.payrollImports.filter((x) => x.competence === input.competence).sort((a, b) => b.importedAt.localeCompare(a.importedAt))[0];
        const now = nowIso();
        const status = errors.length ? 'Com inconsistências' : 'Aguardando aprovação';
        const imp: PayrollImport = {
          id: uid('pi'),
          competence: input.competence,
          fileName: input.fileName,
          fileHash: hash,
          office: input.office,
          layoutName: input.saveLayoutName || input.layoutName,
          importedAt: now,
          importedBy: actor(),
          status,
          rows: res.rows,
          errors,
          totals: res.totals,
          informedTotal: input.informedTotal,
          diff,
          supersedes: prev?.id,
          justification: input.justification?.trim() || undefined,
          log: [
            { at: now, by: actor(), status: 'Arquivo recebido', note: input.fileName },
            { at: now, by: 'Sistema', status: 'Em validação', note: `${parsed.rows.length} linha(s) lidas` },
            { at: now, by: 'Sistema', status, note: errors.length ? `${errors.length} inconsistência(s)` : 'Totais conferidos' },
          ],
        };
        d.payrollImports.unshift(imp);
        if (input.saveLayoutName) {
          const sig = headerSignature(parsed.headers);
          d.payrollConfig.layouts = [...d.payrollConfig.layouts.filter((l) => l.name !== input.saveLayoutName), { id: uid('lay'), name: input.saveLayoutName, office: input.office, mapping: input.mapping, signature: sig, createdAt: now, createdBy: actor() }];
        }
        if (!d.payrollConfig.offices.includes(input.office)) d.payrollConfig.offices.push(input.office);
        audit(d, 'Folha', 'Arquivo importado', `${input.fileName} — competência ${input.competence} — ${status}${imp.justification ? ` — justificativa: ${imp.justification}` : ''}`);
        created = imp;
      });
      return created as unknown as PayrollImport;
    },
    approvePayroll: (id: string) =>
      commit((d) => {
        if (!canApprovePayroll(me().role)) throw new Error('Aprovação exige perfil Contabilidade ou Administrador.');
        const imp = d.payrollImports.find((x) => x.id === id);
        if (!imp || imp.status !== 'Aguardando aprovação') throw new Error('Somente folhas aguardando aprovação podem ser aprovadas.');
        imp.status = 'Importado';
        imp.approvedBy = actor();
        imp.approvedAt = nowIso();
        imp.log.push({ at: nowIso(), by: actor(), status: 'Importado', note: 'Aprovada' });
        audit(d, 'Folha', 'Folha aprovada', `Competência ${imp.competence} — ${imp.fileName}`);
      }),
    rejectPayroll: (id: string, reason: string) =>
      commit((d) => {
        if (!canApprovePayroll(me().role)) throw new Error('Sem permissão.');
        if (reason.trim().length < 5) throw new Error('Informe o motivo.');
        const imp = d.payrollImports.find((x) => x.id === id);
        if (!imp || imp.status !== 'Aguardando aprovação') return;
        imp.status = 'Com inconsistências';
        imp.errors.push({ line: 0, message: `Reprovada: ${reason}` });
        imp.log.push({ at: nowIso(), by: actor(), status: 'Com inconsistências', note: `Reprovada: ${reason}` });
        audit(d, 'Folha', 'Folha reprovada', `Competência ${imp.competence} — ${reason}`);
      }),
    postPayrollImport: (id: string) =>
      commit((d) => {
        if (!canApprovePayroll(me().role)) throw new Error('Contabilização exige perfil Contabilidade ou Administrador.');
        const imp = d.payrollImports.find((x) => x.id === id);
        if (!imp || imp.status !== 'Importado') throw new Error('Aprove a folha antes de contabilizar.');
        const n = d.payrollImports.filter((x) => x.competence === imp.competence && x.batchId).length + 1;
        imp.batchId = `FOLHA-${imp.competence}-${String(n).padStart(2, '0')}`;
        imp.postedBy = actor();
        imp.postedAt = nowIso();
        const e = postPayroll(d, imp, actor());
        imp.entryId = e.id;
        imp.status = 'Contabilizado';
        imp.log.push({ at: nowIso(), by: actor(), status: 'Contabilizado', note: `Lote ${imp.batchId} — lançamento nº ${e.number}` });
        if (d.payrollConfig.generatePayables) {
          const list = payrollPayables(d, imp, () => nextCode(d.payables, 'CP'));
          list.forEach((p) => d.payables.unshift({ ...p, id: uid('p'), code: nextCode(d.payables, 'CP') }));
        }
        log(d, `Folha ${imp.competence} contabilizada (lote ${imp.batchId})`, 'finance');
        audit(d, 'Folha', 'Folha contabilizada', `Competência ${imp.competence} — lote ${imp.batchId} — lançamento nº ${e.number} — ${money(imp.totals.expected)}`);
      }),
    reversePayroll: (id: string, reason: string) =>
      commit((d) => {
        if (!canApprovePayroll(me().role)) throw new Error('Estorno exige perfil Contabilidade ou Administrador.');
        if (reason.trim().length < 10) throw new Error('Informe o motivo do estorno (mín. 10 caracteres).');
        const imp = d.payrollImports.find((x) => x.id === id);
        if (!imp || imp.status !== 'Contabilizado' || !imp.entryId) throw new Error('Somente folhas contabilizadas podem ser estornadas.');
        const paid = d.payables.filter((p) => p.payrollImportId === imp.id && p.status === 'Pago');
        if (paid.length) throw new Error(`Há ${paid.length} pagamento(s) da folha já realizados. Estorne-os na contabilidade antes.`);
        const rev = reverse(d, imp.entryId, `folha ${imp.competence}: ${reason}`, actor());
        d.payables.forEach((p) => {
          if (p.payrollImportId === imp.id && p.status !== 'Pago') p.status = 'Cancelado';
        });
        imp.status = 'Estornado';
        imp.reversal = { at: nowIso(), by: actor(), reason, entryId: rev?.id };
        imp.log.push({ at: nowIso(), by: actor(), status: 'Estornado', note: reason });
        audit(d, 'Folha', 'Folha estornada', `Competência ${imp.competence} — lote ${imp.batchId} — ${reason}`);
      }),
    savePayrollConfig: (cfg: PayrollConfig) =>
      commit((d) => {
        if (!canApprovePayroll(me().role)) throw new Error('O mapa de contas da folha é validado pela Contabilidade.');
        d.payrollConfig = cfg;
        audit(d, 'Folha', 'Mapa de contas da folha', `Agrupamento: ${cfg.grouping}; tolerância ${cfg.tolerance}`);
      }),
    deletePayrollLayout: (layoutId: string) =>
      commit((d) => {
        d.payrollConfig.layouts = d.payrollConfig.layouts.filter((l) => l.id !== layoutId);
      }),

    // ---------- RH: holerites ----------
    // TODO(armazenamento de arquivos): bucket privado, URL assinada de curta duração, retenção conforme política de RH.
    uploadPayslip: (employeeId: string, competence: string, fileName: string, sizeKb: number, origin: string, reason?: string) =>
      commit((d) => {
        if (!canSeePayslips(me().role)) throw new Error('Somente RH ou Administrador podem enviar holerites.');
        const ex = d.payslips.find((x) => x.employeeId === employeeId && x.competence === competence);
        const emp = d.employees.find((x) => x.id === employeeId);
        if (ex) {
          if (!reason || reason.trim().length < 5) throw new Error('Informe o motivo da substituição.');
          ex.previous.push({ fileName: ex.fileName, uploadedAt: ex.uploadedAt, uploadedBy: ex.uploadedBy, reason });
          Object.assign(ex, { fileName, sizeKb, uploadedAt: nowIso(), uploadedBy: actor(), origin });
          audit(d, 'RH', 'Holerite substituído', `${emp?.code} ${emp?.name} — ${competence} — ${reason}`);
        } else {
          d.payslips.push({ id: uid('hs'), employeeId, competence, fileName, sizeKb, uploadedAt: nowIso(), uploadedBy: actor(), origin, previous: [] });
          audit(d, 'RH', 'Holerite recebido', `${emp?.code} ${emp?.name} — ${competence} — ${fileName}`);
        }
      }),
    viewPayslip: (id: string) =>
      commit((d) => {
        if (!canSeePayslips(me().role)) throw new Error('Sem permissão para holerites.');
        const h = d.payslips.find((x) => x.id === id);
        const emp = d.employees.find((x) => x.id === h?.employeeId);
        audit(d, 'RH', 'Holerite visualizado', `${emp?.code} ${emp?.name} — ${h?.competence}`);
      }),

    // ---------- Sessão do backoffice (simulada) ----------
    // TODO(autenticação real): login com senha (hash), sessão httpOnly e expiração.
    adminLogin: (userId: string, password: string) =>
      commit((d) => {
        const u = d.users.find((x) => x.id === userId && x.active);
        if (!u || password !== 'demo') throw new Error('Usuário ou senha inválidos.');
        d.adminUserId = u.id;
        d.adminLoggedIn = true;
        u.lastAccess = nowIso();
        audit(d, 'Sistema', 'Login', `${u.name} (${ROLE_LABEL[u.role]})`, `${u.name} (${ROLE_LABEL[u.role]})`);
      }),
    adminLogout: () =>
      commit((d) => {
        audit(d, 'Sistema', 'Logout', actor());
        d.adminLoggedIn = false;
      }),

    // ---------- Ordem de produção offset ----------
    createOp: (input: NewOpInput, requestId: string): ProductionOrder => {
      let created: ProductionOrder | null = null;
      commit((d) => {
        if (d.processedRequests.includes(requestId)) {
          created = d.productionOrders.find((x) => x.history[0]?.reason === requestId) ?? null;
          return;
        }
        if (!OP_PERM.create(me().role)) throw new Error('Seu perfil não pode gerar OP.');
        const o = d.orders.find((x) => x.id === input.orderId);
        if (!o) throw new Error('Pedido é obrigatório.');
        if (['Orçamento', 'Aguardando aprovação', 'Cancelado', 'Reembolsado'].includes(o.commercialStatus)) throw new Error(`O pedido ${pv(o.number)} não está aprovado (${o.commercialStatus}).`);
        if (input.number?.trim()) {
          if (!/^OP-\d{4}-\d{4}$/.test(input.number.trim())) throw new Error('Número da OP no formato OP-AAAA-NNNN.');
          if (d.productionOrders.some((x) => x.number === input.number!.trim())) throw new Error(`O número ${input.number} já está em uso. Deixe em branco para numeração automática.`);
        }
        const it0 = o.items.find((x) => x.id === input.itemId) ?? o.items[0];
        const quote = o.offsetQuoteId ? d.offsetQuotes.find((x) => x.id === o.offsetQuoteId) : undefined;
        // Seção 25.4: OP Offset só nasce de orçamento Offset aprovado e convertido em pedido.
        if (isOffset(d.products.find((p) => p.id === it0?.productId)) && quote?.status !== 'Convertido') throw new Error('OP Offset só pode ser gerada a partir de um orçamento Offset aprovado e convertido em pedido (atendimento via WhatsApp).');
        const active = d.productionOrders.find((x) => x.orderId === o.id && x.itemId === input.itemId && x.status !== 'Cancelada');
        if (active) throw new Error(`Já existe a ${active.number} para este item do pedido.`);
        const origin = o.history.some((h) => h.text === 'Orçamento criado') ? 'Orçamento aprovado' : 'Pedido';
        const op = buildOp(d, input, actor(), origin);
        const errs = validateOp(d, op);
        if (errs.length) throw new Error(`Campos pendentes: ${[...new Set(errs.map((e) => FIELD_LABEL[e.field] ?? e.field))].join(', ')}.`);
        op.history[0].reason = requestId;
        if (quote) {
          op.offsetQuoteId = quote.id;
          op.conversationId = o.conversationId;
          op.history[0].text += ` · orçamento ${quote.number} rev. ${quote.approval?.rev ?? currentRev(quote).rev} · conversa WhatsApp`;
          op.notifiedStatus = op.status;
          d.conversations.find((c) => c.id === o.conversationId)?.messages.push({ id: uid('m'), from: 'sistema', text: `${op.number} gerada para o pedido ${pv(o.number)} (interno)`, at: nowIso(), auto: { opId: op.id, status: op.status } });
        }
        d.productionOrders.unshift(op);
        d.processedRequests = [requestId, ...d.processedRequests].slice(0, 300);
        o.history.push({ at: nowIso(), by: actor(), text: `OP ${op.number} gerada` });
        audit(d, 'OP', 'OP criada', `${op.number} — ${pv(o.number)} — ${op.productName} — ${op.quantity} un`);
        created = op;
      });
      return created as unknown as ProductionOrder;
    },
    /** Edição: planejamento livre antes da liberação; depois, só alteração controlada (Administrador + motivo). */
    updateOp: (opId: string, patch: Partial<ProductionOrder>, reason?: string): string[] => {
      const warnings: string[] = [];
      commit((d) => {
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op) throw new Error('OP não encontrada.');
        if (op.status === 'Cancelada' || op.status === 'Concluída') throw new Error(`OP ${op.status.toLowerCase()} não pode ser alterada.`);
        const role = me().role;
        const keys = (Object.keys(patch) as (keyof ProductionOrder)[]).filter((k) => JSON.stringify(op[k]) !== JSON.stringify(patch[k]));
        if (!keys.length) return;
        const critical = keys.filter((k) => CRITICAL.includes(k));
        const released = isReleased(op);
        const productionFields: (keyof ProductionOrder)[] = ['machineId', 'techNotes', 'dieTool'];
        if (!OP_PERM.planning(role)) throw new Error('Seu perfil só consulta a OP.');
        if (role === 'atendimento' && released) throw new Error('Atendimento não altera OP liberada.');
        if (released && critical.length) {
          if (role !== 'admin') throw new Error(`Campos críticos bloqueados após a liberação (${critical.map((k) => FIELD_LABEL[k] ?? k).join(', ')}). Solicite alteração controlada ao Administrador.`);
          if (!reason || reason.trim().length < 5) throw new Error('Alteração controlada exige motivo.');
          if (effectiveIdx(op) >= idx('Impressão')) throw new Error('Impressão já iniciada: abra uma ocorrência de retrabalho em vez de alterar a especificação.');
        }
        if (released && keys.includes('dueDate') && (role !== 'admin' || !reason?.trim())) throw new Error('Alterar o prazo após a liberação exige autorização do Administrador e motivo.');
        if (role === 'producao' && released && keys.some((k) => !productionFields.includes(k))) throw new Error('Produção altera apenas máquina, faca/molde e observações técnicas após a liberação.');
        const before = { ...op };
        Object.assign(op, patch);
        if (patch.materialId) {
          const m = d.materials.find((x) => x.id === patch.materialId);
          op.materialName = m?.name ?? '';
          op.grammage = m?.grammage ?? 0;
        }
        // Recalcula quando a regra se aplica (tiragem só recalcula se não foi informada manualmente)
        const spec = d.products.find((p) => p.id === op.productId)?.offset;
        if ((keys.includes('quantity') || keys.includes('impositions')) && !keys.includes('sheets')) op.sheets = calcOffset({ quantity: op.quantity, impositions: op.impositions, colorsFront: op.colorsFront, colorsBack: op.colorsBack, spoilagePct: 0, setupSheetsPerPlate: 0 }).sheets;
        op.plates = op.colorsFront + op.colorsBack;
        op.spoilageSheets = op.sheets ? Math.ceil((op.sheets * (spec?.spoilagePct ?? 3)) / 100) + op.plates * (spec?.setupSheetsPerPlate ?? 10) : 0;
        const changed = (Object.keys(FIELD_LABEL) as string[]).concat(['materialName', 'grammage', 'plates', 'spoilageSheets']).filter((k) => k in op && JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify((op as unknown as Record<string, unknown>)[k]));
        changed.forEach((k) => {
          if (k === 'materialId') return;
          const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') : v === undefined || v === '' ? '—' : k === 'machineId' ? d.machines.find((m) => m.id === v)?.name ?? String(v) : String(v));
          addHistory(op, { by: actor(), text: `${FIELD_LABEL[k] ?? ({ materialName: 'Material', grammage: 'Gramatura', plates: 'Chapas', spoilageSheets: 'Folhas de acerto' } as Record<string, string>)[k] ?? k} alterado${['sheets', 'plates', 'spoilageSheets'].includes(k) && !keys.includes(k as keyof ProductionOrder) ? ' (recálculo)' : ''}`, field: k, from: show((before as Record<string, unknown>)[k]), to: show((op as unknown as Record<string, unknown>)[k]), reason });
        });
        if (changed.some((k) => ['sheets', 'colorsFront', 'colorsBack', 'materialName', 'finishing', 'plates', 'quantity'].includes(k))) warnings.push('A alteração afeta o custo estimado (folhas, chapas ou material).');
        if (changed.some((k) => ['sheets', 'finishing', 'quantity', 'dueDate'].includes(k))) warnings.push('A alteração pode afetar o prazo de produção.');
        if (changed.some((k) => ['materialName', 'sheets', 'spoilageSheets'].includes(k))) {
          const m = d.materials.find((x) => x.id === op.materialId);
          if (m && m.stock < op.sheets + op.spoilageSheets) warnings.push(`Material: estoque de ${m.name} (${m.stock} fl) abaixo do necessário (${op.sheets + op.spoilageSheets} fl).`);
          else warnings.push('A alteração muda o consumo de material.');
        }
        if (released && critical.length) {
          addHistory(op, { by: actor(), text: 'Alteração controlada de campos críticos — OP volta para revalidação', field: 'status', from: op.status, to: 'Arte aprovada', reason });
          op.status = 'Arte aprovada';
          syncOrder(d, op, actor());
          warnings.push('OP voltou para "Arte aprovada" e precisa ser liberada novamente.');
        }
        audit(d, 'OP', 'OP alterada', `${op.number}: ${changed.map((k) => FIELD_LABEL[k] ?? k).join(', ')}${reason ? ` — ${reason}` : ''}`);
      });
      return warnings;
    },
    changeOpStatus: (opId: string, to: OpStatus, opts: { reason?: string; exception?: boolean } = {}) =>
      commit((d) => {
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op) throw new Error('OP não encontrada.');
        const role = me().role;
        const planningSteps: OpStatus[] = ['Aguardando planejamento', 'Aguardando arte', 'Arte recebida', 'Arte aprovada'];
        if (planningSteps.includes(to) ? !OP_PERM.planning(role) : !OP_PERM.stages(role)) throw new Error('Seu perfil não pode mover esta etapa.');
        const fi = effectiveIdx(op);
        const ti = idx(to);
        if (ti <= fi && op.status !== 'Bloqueada') throw new Error('Para voltar etapas, estorne o apontamento ou use alteração controlada.');
        const pre = prerequisite(d, op, to);
        if (pre) {
          if (!opts.exception) throw new Error(pre);
          if (!OP_PERM.exception(role)) throw new Error(`${pre} Exceção apenas pelo Administrador.`);
          if (!opts.reason || opts.reason.trim().length < 10) throw new Error('Exceção exige justificativa (mín. 10 caracteres).');
        }
        if (to === 'Liberada para produção' && pre && /arte/i.test(pre)) op.art.exception = { at: nowIso(), by: actor(), reason: opts.reason! };
        addHistory(op, { by: actor(), text: `${pre ? 'EXCEÇÃO — ' : ''}Status: "${op.status}" → "${to}"`, field: 'status', from: op.status, to, reason: opts.reason || (pre ? undefined : undefined) });
        op.status = to;
        syncOrder(d, op, actor());
        audit(d, 'OP', pre ? 'Transição por exceção' : 'Status da OP', `${op.number}: → ${to}${opts.reason ? ` — ${opts.reason}` : ''}`);
      }),
    uploadOpArt: (opId: string, fileName: string, rev: string) =>
      commit((d) => {
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op) return;
        if (!OP_PERM.artUpload(me().role)) throw new Error('Sem permissão para anexar arte.');
        if (!/\.(pdf|ai|cdr|tif|tiff)$/i.test(fileName)) throw new Error('Arquivo de arte deve ser PDF, AI, CDR ou TIFF.');
        if (!/^[A-Z]{1,2}$/.test(rev)) throw new Error('Informe a revisão (letra, ex.: G).');
        if (op.art.revisions.some((r) => r.rev === rev)) throw new Error(`A revisão ${rev} já existe. Use a próxima letra.`);
        if (effectiveIdx(op) >= idx('Impressão')) throw new Error('Impressão iniciada: nova arte exige ocorrência de reimpressão.');
        const prev = currentRevision(op);
        op.art.revisions.push({ rev, fileName, uploadedAt: nowIso(), uploadedBy: actor(), status: 'Pendente' });
        op.art.exception = undefined;
        addHistory(op, { by: actor(), text: `Arte anexada: ${fileName} (revisão ${rev})${prev ? ` — substitui a revisão ${prev.rev}, que permanece no histórico` : ''}` });
        const i = effectiveIdx(op);
        if (op.status !== 'Bloqueada' && i >= idx('Aguardando planejamento')) {
          const to: OpStatus = 'Arte recebida';
          if (i !== idx(to)) addHistory(op, { by: 'Sistema', text: `Status: "${op.status}" → "${to}" (nova revisão exige aprovação)`, field: 'status', from: op.status, to });
          op.status = to;
          syncOrder(d, op, actor());
        }
        audit(d, 'OP', 'Arte anexada', `${op.number} — ${fileName} rev. ${rev}`);
      }),
    decideOpArt: (opId: string, approve: boolean, note: string) =>
      commit((d) => {
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op) return;
        if (!OP_PERM.artDecide(me().role)) throw new Error('Aprovação de arte pela pré-impressão (Produção) ou Administrador.');
        const r = currentRevision(op);
        if (!r || r.status !== 'Pendente') throw new Error('Não há revisão pendente.');
        if (!approve && note.trim().length < 5) throw new Error('Informe o motivo da reprovação.');
        r.status = approve ? 'Aprovada' : 'Reprovada';
        r.decidedAt = nowIso();
        r.decidedBy = actor();
        r.note = note;
        addHistory(op, { by: actor(), text: `Arte revisão ${r.rev} ${approve ? 'aprovada' : 'reprovada'}`, field: 'arte', from: 'Pendente', to: r.status, reason: note || undefined });
        if (approve && effectiveIdx(op) < idx('Arte aprovada') && op.status !== 'Bloqueada') {
          addHistory(op, { by: 'Sistema', text: `Status: "${op.status}" → "Arte aprovada"`, field: 'status', from: op.status, to: 'Arte aprovada' });
          op.status = 'Arte aprovada';
        }
        if (!approve && op.status !== 'Bloqueada') {
          addHistory(op, { by: 'Sistema', text: `Status: "${op.status}" → "Aguardando arte"`, field: 'status', from: op.status, to: 'Aguardando arte' });
          op.status = 'Aguardando arte';
        }
        syncOrder(d, op, actor());
        audit(d, 'OP', approve ? 'Arte aprovada' : 'Arte reprovada', `${op.number} rev. ${r.rev}${note ? ` — ${note}` : ''}`);
      }),
    setArtJustification: (opId: string, text: string) =>
      commit((d) => {
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op || text.trim().length < 5) throw new Error('Informe a justificativa da pendência da arte.');
        op.art.pendingJustification = text;
        addHistory(op, { by: actor(), text: 'Justificativa de arte pendente registrada', reason: text });
      }),
    startPrint: (opId: string, p: { machineId: string; operator: string; startedAt: string; plannedQty: number }, requestId: string) =>
      commit((d) => {
        if (d.processedRequests.includes(requestId)) return;
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op) return;
        if (!OP_PERM.stages(me().role)) throw new Error('Apontamentos são feitos pela Produção.');
        if (op.status !== 'Chapas') throw new Error(`A impressão começa após "Chapas" (OP em "${op.status}").`);
        if (!p.machineId) throw new Error('Informe a máquina.');
        if (!p.operator.trim()) throw new Error('Informe o operador.');
        if (!p.startedAt) throw new Error('Informe data e hora de início.');
        if (!Number.isInteger(p.plannedQty) || p.plannedQty <= 0) throw new Error('Quantidade planejada deve ser inteira e maior que zero.');
        if (!opArtApproved(op)) throw new Error('Não é possível iniciar a impressão sem arte aprovada.');
        const mach = d.machines.find((m) => m.id === p.machineId);
        if (op.machineId !== p.machineId) addHistory(op, { by: actor(), text: 'Máquina alterada', field: 'machineId', from: d.machines.find((m) => m.id === op.machineId)?.name ?? '—', to: mach?.name ?? '' });
        op.machineId = p.machineId;
        op.pointings.push({ id: uid('pt'), stage: 'Impressão', createdAt: nowIso(), user: actor(), operator: p.operator.trim(), machineId: p.machineId, startedAt: new Date(p.startedAt).toISOString(), plannedQty: p.plannedQty, status: 'Em andamento' });
        addHistory(op, { by: actor(), text: `Início da impressão — ${mach?.name} — operador ${p.operator} — ${p.plannedQty} folhas planejadas`, field: 'status', from: op.status, to: 'Impressão' });
        op.status = 'Impressão';
        d.processedRequests = [requestId, ...d.processedRequests].slice(0, 300);
        syncOrder(d, op, actor());
        audit(d, 'OP', 'Apontamento', `${op.number}: início da impressão (${mach?.name}, ${p.operator})`);
      }),
    finishPrint: (opId: string, p: { producedQty: number; lossQty: number; lossReason: string; finishedAt: string }, requestId: string) =>
      commit((d) => {
        if (d.processedRequests.includes(requestId)) return;
        const op = d.productionOrders.find((x) => x.id === opId);
        const pt = op && pointing(op, 'Impressão');
        if (!op || !pt || pt.status !== 'Em andamento') throw new Error('Não há impressão em andamento.');
        if (!OP_PERM.stages(me().role)) throw new Error('Apontamentos são feitos pela Produção.');
        if (!Number.isInteger(p.producedQty) || p.producedQty < 0) throw new Error('Quantidade produzida deve ser inteira e não negativa.');
        if (!Number.isInteger(p.lossQty) || p.lossQty < 0) throw new Error('Perda deve ser inteira e não negativa.');
        if (p.lossQty > 0 && p.lossReason.trim().length < 3) throw new Error('Informe o motivo da perda.');
        const tol = Math.ceil((pt.plannedQty * d.opConfig.lossTolerancePct) / 100) + op.spoilageSheets;
        if (p.producedQty + p.lossQty > pt.plannedQty + tol) throw new Error(`Produzido + perda (${p.producedQty + p.lossQty}) excede o planejado + acerto (${pt.plannedQty + tol} folhas). Revise o apontamento.`);
        moveStock(d, { materialId: op.materialId, qty: -(p.producedQty + p.lossQty), type: 'Consumo', op, user: actor(), note: `Impressão: ${p.producedQty} produzidas + ${p.lossQty} perda${p.lossQty ? ` (${p.lossReason})` : ''}` });
        Object.assign(pt, { producedQty: p.producedQty, lossQty: p.lossQty, lossReason: p.lossReason || undefined, finishedAt: new Date(p.finishedAt || nowIso()).toISOString(), status: 'Concluído' });
        const short = p.producedQty < pt.plannedQty;
        addHistory(op, { by: actor(), text: `Impressão finalizada: ${p.producedQty} folhas produzidas, ${p.lossQty} de perda${p.lossQty ? ` (${p.lossReason})` : ''}${short ? ` — ATENÇÃO: ${pt.plannedQty - p.producedQty} abaixo do planejado` : ''}` });
        d.processedRequests = [requestId, ...d.processedRequests].slice(0, 300);
        audit(d, 'OP', 'Apontamento', `${op.number}: impressão ${p.producedQty} + perda ${p.lossQty}`);
      }),
    startFinishing: (opId: string, p: { operator: string; tool: string; sentQty: number }, requestId: string) =>
      commit((d) => {
        if (d.processedRequests.includes(requestId)) return;
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op) return;
        if (!OP_PERM.stages(me().role)) throw new Error('Apontamentos são feitos pela Produção.');
        const pre = op.status === 'Acabamento' ? null : prerequisite(d, op, 'Acabamento');
        if (pre) throw new Error(pre);
        if (pointing(op, 'Acabamento')) throw new Error('Acabamento já iniciado.');
        if (op.finishing.some((f) => /vinco|especial/i.test(f)) && !p.tool.trim()) throw new Error('Informe a faca/molde do corte e vinco.');
        const printed = pointing(op, 'Impressão')?.producedQty ?? 0;
        if (!Number.isInteger(p.sentQty) || p.sentQty <= 0 || p.sentQty > printed) throw new Error(`Quantidade enviada deve estar entre 1 e ${printed} folhas impressas.`);
        if (!p.operator.trim()) throw new Error('Informe o responsável pela etapa.');
        if (op.status !== 'Acabamento') {
          addHistory(op, { by: actor(), text: `Status: "${op.status}" → "Acabamento"`, field: 'status', from: op.status, to: 'Acabamento' });
          op.status = 'Acabamento';
        }
        op.dieTool = p.tool || op.dieTool;
        op.pointings.push({ id: uid('pt'), stage: 'Acabamento', createdAt: nowIso(), user: actor(), operator: p.operator.trim(), startedAt: nowIso(), plannedQty: p.sentQty * op.impositions, sentQty: p.sentQty, tool: p.tool || undefined, status: 'Em andamento' });
        addHistory(op, { by: actor(), text: `Enviado ao acabamento (${op.finishing.join(', ')}): ${p.sentQty} folhas — faca ${p.tool || '—'} — responsável ${p.operator}` });
        d.processedRequests = [requestId, ...d.processedRequests].slice(0, 300);
        syncOrder(d, op, actor());
        audit(d, 'OP', 'Apontamento', `${op.number}: acabamento iniciado (${p.sentQty} folhas)`);
      }),
    finishFinishing: (opId: string, p: { producedQty: number; lossQty: number; lossReason: string }, requestId: string) =>
      commit((d) => {
        if (d.processedRequests.includes(requestId)) return;
        const op = d.productionOrders.find((x) => x.id === opId);
        const pt = op && pointing(op, 'Acabamento');
        if (!op || !pt || pt.status !== 'Em andamento') throw new Error('Não há acabamento em andamento.');
        if (!OP_PERM.stages(me().role)) throw new Error('Apontamentos são feitos pela Produção.');
        if (!Number.isInteger(p.producedQty) || p.producedQty < 0 || !Number.isInteger(p.lossQty) || p.lossQty < 0) throw new Error('Quantidades devem ser inteiras e não negativas.');
        if (p.lossQty > 0 && p.lossReason.trim().length < 3) throw new Error('Informe o motivo da perda no acabamento.');
        if (p.producedQty + p.lossQty > pt.plannedQty) throw new Error(`Produzido + perda (${p.producedQty + p.lossQty} un) excede o enviado (${pt.plannedQty} un).`);
        Object.assign(pt, { producedQty: p.producedQty, lossQty: p.lossQty, lossReason: p.lossReason || undefined, finishedAt: nowIso(), status: 'Concluído' });
        addHistory(op, { by: actor(), text: `Acabamento concluído: ${p.producedQty} un, perda ${p.lossQty}${p.lossQty ? ` (${p.lossReason})` : ''}` });
        d.processedRequests = [requestId, ...d.processedRequests].slice(0, 300);
        audit(d, 'OP', 'Apontamento', `${op.number}: acabamento ${p.producedQty} un`);
      }),
    conferOp: (opId: string, p: { approvedQty: number; rejectedQty: number; note: string; reason?: string; classification?: 'Sobra' | 'Estoque' | 'Produção adicional' }, requestId: string) =>
      commit((d) => {
        if (d.processedRequests.includes(requestId)) return;
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op) return;
        if (!OP_PERM.stages(me().role)) throw new Error('Conferência pela Produção.');
        if (op.status !== 'Conferência') {
          const pre = prerequisite(d, op, 'Conferência');
          if (pre) throw new Error(pre);
          addHistory(op, { by: actor(), text: `Status: "${op.status}" → "Conferência"`, field: 'status', from: op.status, to: 'Conferência' });
          op.status = 'Conferência';
        }
        if (!Number.isInteger(p.approvedQty) || p.approvedQty < 0 || !Number.isInteger(p.rejectedQty) || p.rejectedQty < 0) throw new Error('Quantidades devem ser inteiras e não negativas.');
        let divergence: ProductionOrder['divergence'];
        if (p.approvedQty < op.quantity) {
          if (!p.reason || p.reason.trim().length < 5) throw new Error(`Quantidade aprovada (${p.approvedQty}) menor que a do pedido (${op.quantity}): informe o motivo.`);
          divergence = { kind: 'falta', qty: op.quantity - p.approvedQty, reason: p.reason, approvedBy: me().role === 'admin' ? actor() : undefined, approvedAt: me().role === 'admin' ? nowIso() : undefined };
        } else if (p.approvedQty > op.quantity) {
          if (!p.classification) throw new Error(`Excedente de ${p.approvedQty - op.quantity} un: classifique como sobra, estoque ou produção adicional.`);
          divergence = { kind: 'excedente', qty: p.approvedQty - op.quantity, reason: p.reason ?? '', classification: p.classification, approvedBy: actor(), approvedAt: nowIso() };
        }
        op.pointings.push({ id: uid('pt'), stage: 'Conferência', createdAt: nowIso(), user: actor(), operator: me().name, startedAt: nowIso(), finishedAt: nowIso(), plannedQty: op.quantity, approvedQty: p.approvedQty, rejectedQty: p.rejectedQty, note: p.note, status: 'Concluído' });
        op.divergence = divergence;
        addHistory(op, { by: actor(), text: `Conferência: ${p.approvedQty} aprovadas, ${p.rejectedQty} refugadas (pedido: ${op.quantity})${divergence ? ` — ${divergence.kind === 'falta' ? `FALTA de ${divergence.qty}` : `EXCEDENTE de ${divergence.qty} (${divergence.classification})`}` : ''}`, reason: p.reason || p.note || undefined });
        if (!divergence || divergence.approvedBy) {
          addHistory(op, { by: actor(), text: 'Status: "Conferência" → "Pronta"', field: 'status', from: 'Conferência', to: 'Pronta' });
          op.status = 'Pronta';
        }
        d.processedRequests = [requestId, ...d.processedRequests].slice(0, 300);
        syncOrder(d, op, actor());
        audit(d, 'OP', 'Conferência', `${op.number}: ${p.approvedQty}/${op.quantity}${divergence ? ` — ${divergence.kind}` : ''}`);
      }),
    approveDivergence: (opId: string) =>
      commit((d) => {
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op?.divergence || op.divergence.approvedBy) return;
        if (me().role !== 'admin') throw new Error('Divergência de quantidade aprovada pelo Administrador.');
        op.divergence.approvedBy = actor();
        op.divergence.approvedAt = nowIso();
        addHistory(op, { by: actor(), text: `Divergência aprovada (falta de ${op.divergence.qty} un)`, field: 'status', from: op.status, to: 'Pronta', reason: op.divergence.reason });
        op.status = 'Pronta';
        syncOrder(d, op, actor());
        audit(d, 'OP', 'Divergência aprovada', `${op.number}: falta de ${op.divergence.qty}`);
      }),
    concludeOp: (opId: string, p: { type: 'retirada' | 'entrega'; destination: string }, requestId: string) =>
      commit((d) => {
        if (d.processedRequests.includes(requestId)) return;
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op) return;
        if (!OP_PERM.stages(me().role)) throw new Error('Conclusão pela Produção.');
        if (op.status !== 'Pronta') throw new Error(prerequisite(d, op, 'Pronta') ?? 'A OP precisa estar "Pronta" (conferida).');
        if (p.destination.trim().length < 3) throw new Error('Informe o destino (endereço ou local de retirada).');
        op.delivery = { type: p.type, destination: p.destination.trim() };
        addHistory(op, { by: actor(), text: `OP concluída — ${p.type === 'retirada' ? 'retirada' : 'entrega'}: ${p.destination}`, field: 'status', from: op.status, to: 'Concluída' });
        op.status = 'Concluída';
        d.processedRequests = [requestId, ...d.processedRequests].slice(0, 300);
        syncOrder(d, op, actor());
        log(d, `OP ${op.number} concluída`, 'order');
        audit(d, 'OP', 'OP concluída', `${op.number} — ${p.type}: ${p.destination}`);
      }),
    reverseOpPointing: (opId: string, pointingId: string, reason: string) =>
      commit((d) => {
        const op = d.productionOrders.find((x) => x.id === opId);
        const pt = op?.pointings.find((x) => x.id === pointingId);
        if (!op || !pt || pt.status === 'Estornado') return;
        if (!['admin', 'producao'].includes(me().role)) throw new Error('Sem permissão.');
        if (reason.trim().length < 5) throw new Error('Informe o motivo do estorno.');
        const later = op.pointings.some((x) => x.status !== 'Estornado' && OP_FLOW.indexOf(x.stage) > OP_FLOW.indexOf(pt.stage));
        if (later) throw new Error('Estorne primeiro os apontamentos das etapas seguintes.');
        if (op.status === 'Concluída' || op.status === 'Cancelada') throw new Error(`OP ${op.status.toLowerCase()}.`);
        if (pt.stage === 'Impressão' && pt.status === 'Concluído') {
          moveStock(d, { materialId: op.materialId, qty: (pt.producedQty ?? 0) + (pt.lossQty ?? 0), type: 'Estorno', op, user: actor(), note: `Estorno do apontamento de impressão: ${reason}` });
        }
        pt.status = 'Estornado';
        pt.reversal = { at: nowIso(), by: actor(), reason };
        const back: OpStatus = pt.stage === 'Impressão' ? 'Chapas' : pt.stage === 'Acabamento' ? (pointing(op, 'Impressão') ? 'Impressão' : 'Chapas') : (op.finishing.length ? 'Acabamento' : 'Impressão');
        if (pt.stage === 'Conferência') op.divergence = undefined;
        addHistory(op, { by: actor(), text: `Apontamento de ${pt.stage.toLowerCase()} estornado`, field: 'status', from: op.status, to: back, reason });
        op.status = back;
        syncOrder(d, op, actor());
        audit(d, 'OP', 'Estorno de apontamento', `${op.number}: ${pt.stage} — ${reason}`);
      }),
    blockOp: (opId: string, reason: string) =>
      commit((d) => {
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op || op.status === 'Bloqueada' || op.status === 'Cancelada' || op.status === 'Concluída') return;
        if (!['admin', 'producao'].includes(me().role)) throw new Error('Sem permissão para bloquear.');
        if (reason.trim().length < 5) throw new Error('Informe o motivo do bloqueio.');
        op.statusBeforeBlock = op.status;
        op.blockedReason = reason;
        addHistory(op, { by: actor(), text: 'OP bloqueada', field: 'status', from: op.status, to: 'Bloqueada', reason });
        op.status = 'Bloqueada';
        log(d, `OP ${op.number} bloqueada: ${reason}`, 'order');
        audit(d, 'OP', 'OP bloqueada', `${op.number} — ${reason}`);
      }),
    unblockOp: (opId: string, reason: string) =>
      commit((d) => {
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op || op.status !== 'Bloqueada') return;
        if (!['admin', 'producao'].includes(me().role)) throw new Error('Sem permissão.');
        if (reason.trim().length < 5) throw new Error('Informe como o bloqueio foi resolvido.');
        const to = op.statusBeforeBlock ?? 'Aguardando planejamento';
        addHistory(op, { by: actor(), text: 'OP desbloqueada', field: 'status', from: 'Bloqueada', to, reason });
        op.status = to;
        op.blockedReason = undefined;
        op.statusBeforeBlock = undefined;
        audit(d, 'OP', 'OP desbloqueada', `${op.number} — ${reason}`);
      }),
    justifyLate: (opId: string, reason: string) =>
      commit((d) => {
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op || reason.trim().length < 5) throw new Error('Informe a justificativa do atraso.');
        op.lateJustification = reason;
        addHistory(op, { by: actor(), text: 'Justificativa de atraso registrada', reason });
        audit(d, 'OP', 'Atraso justificado', `${op.number} — ${reason}`);
      }),
    addOpOccurrence: (opId: string, p: { type: 'Retrabalho' | 'Reimpressão' | 'Falta de material' | 'Atraso'; reason: string; extraSheets: number; newPlates: number }, requestId: string) =>
      commit((d) => {
        if (d.processedRequests.includes(requestId)) return;
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op) return;
        if (!['admin', 'producao'].includes(me().role)) throw new Error('Ocorrências pela Produção ou Administrador.');
        if (p.reason.trim().length < 5) throw new Error('Informe o motivo da ocorrência.');
        if (!Number.isInteger(p.extraSheets) || p.extraSheets < 0) throw new Error('Folhas extras devem ser um inteiro não negativo.');
        if (p.extraSheets) moveStock(d, { materialId: op.materialId, qty: -p.extraSheets, type: 'Perda', op, user: actor(), note: `${p.type}: ${p.reason}` });
        const extraCost = round2(p.newPlates * d.opConfig.platePrice);
        op.occurrences.push({ id: uid('oc'), type: p.type, at: nowIso(), by: actor(), reason: p.reason, extraSheets: p.extraSheets, extraCost });
        addHistory(op, { by: actor(), text: `Ocorrência: ${p.type} — nova tiragem ${p.extraSheets} folhas${p.newPlates ? `, ${p.newPlates} chapas refeitas` : ''}`, reason: p.reason });
        d.processedRequests = [requestId, ...d.processedRequests].slice(0, 300);
        audit(d, 'OP', 'Ocorrência', `${op.number}: ${p.type} — ${p.extraSheets} folhas — ${p.reason}`);
      }),
    generateOpDoc: (opId: string, reason: string) => {
      let version = 0;
      commit((d) => {
        const op = d.productionOrders.find((x) => x.id === opId);
        if (!op) return;
        if (op.docVersions.length && reason.trim().length < 5) throw new Error('Informe o motivo da reimpressão.');
        version = op.docVersions.length + 1;
        op.docVersions.push({ version, at: nowIso(), by: actor(), reason: reason || 'Emissão', snapshot: opSnapshot(d, op) });
        addHistory(op, { by: actor(), text: `Documento da OP gerado — versão ${version}${version > 1 ? ' (reimpressão)' : ''}`, reason: reason || undefined });
        audit(d, 'OP', version > 1 ? 'Reimpressão da OP' : 'Emissão da OP', `${op.number} v${version}${reason ? ` — ${reason}` : ''}`);
      });
      return version;
    },
    stockEntry: (materialId: string, qty: number, unitCost: number, supplier: string, note: string) =>
      commit((d) => {
        if (!OP_PERM.stock(me().role)) throw new Error('Entradas de estoque pelo Financeiro (compras) ou Administrador.');
        if (!Number.isInteger(qty) || qty <= 0) throw new Error('Quantidade deve ser inteira e maior que zero.');
        if (!(unitCost > 0)) throw new Error('Informe o custo unitário.');
        const mat = d.materials.find((m) => m.id === materialId)!;
        moveStock(d, { materialId, qty, type: 'Entrada', user: actor(), note: `${supplier} — ${note}`, unitCost });
        const value = round2(qty * unitCost);
        d.payables.unshift({ id: uid('p'), code: nextCode(d.payables, 'CP'), supplier, category: 'Papel e materiais', description: `${mat.name} — ${qty} folhas`, amount: value, dueDate: isoDate(addDays(today(), 28)), recurrence: 'Única', status: 'Pendente', createdAt: nowIso(), accounting: 'paymentOnly', costCenter: 'Produção', notes: note });
        audit(d, 'Estoque', 'Entrada de material', `${mat.name}: +${qty} folhas a ${money(unitCost)} — ${supplier}`);
      }),
    /** OP-039: massa simulada para teste de volume (marcada como simulada). */
    generateOpMass: (n: number) =>
      commit((d) => {
        if (me().role !== 'admin') throw new Error('Somente Administrador.');
        const orders = d.orders.filter((o) => !['Orçamento', 'Aguardando aprovação', 'Cancelado'].includes(o.commercialStatus));
        const statuses = OP_FLOW.slice(1);
        for (let i = 0; i < n; i++) {
          const o = orders[i % orders.length];
          const op = buildOp(d, { orderId: o.id, itemId: o.items[0].id, quantity: 1000 + (i % 9) * 500, dueDate: isoDate(addDays(today(), (i % 30) - 10)), materialId: d.materials[i % d.materials.length].id, sheetW: 45, sheetH: 32, openW: 10, openH: 15, colorsFront: 1 + (i % 4), colorsBack: i % 3, impositions: 8, sheets: Math.ceil((1000 + (i % 9) * 500) / 8), finishing: [], machineId: d.machines[i % d.machines.length].id, sector: 'Impressão offset', notes: 'Massa de teste', artFile: `massa-${i}.pdf`, artRev: 'A' }, actor(), 'Pedido');
          op.status = statuses[i % statuses.length];
          op.simulated = true;
          d.productionOrders.push(op);
        }
        audit(d, 'OP', 'Massa de teste', `${n} OPs simuladas geradas`);
      }),
    clearOpMass: () =>
      commit((d) => {
        const n = d.productionOrders.filter((x) => x.simulated).length;
        d.productionOrders = d.productionOrders.filter((x) => !x.simulated);
        audit(d, 'OP', 'Massa de teste removida', `${n} OPs simuladas`);
      }),
    /** Backup completo do estado da demo (JSON). */
    exportBackup: () => {
      commit((d) => audit(d, 'Sistema', 'Backup exportado', 'JSON completo da demo'));
      return JSON.stringify(get());
    },
    importBackup: (json: string) =>
      commit((d) => {
        const data = JSON.parse(json) as DbState;
        if (data.version !== SEED_VERSION || !Array.isArray(data.orders)) throw new Error('Backup incompatível com esta versão.');
        Object.assign(d, data);
        audit(d, 'Sistema', 'Backup restaurado', `${data.orders.length} pedidos, ${data.productionOrders?.length ?? 0} OPs`);
      }),

    // ---------- Usuários / Configurações ----------
    setAdminUser: (id: string) =>
      commit((d) => {
        d.adminUserId = id;
        const u = d.users.find((x) => x.id === id);
        if (u) {
          u.lastAccess = nowIso();
          audit(d, 'Sistema', 'Troca de perfil', `${u.name} (${ROLE_LABEL[u.role]})`, `${u.name} (${ROLE_LABEL[u.role]})`);
        }
      }),
    saveUser: (u: User) =>
      commit((d) => {
        const i = d.users.findIndex((x) => x.id === u.id);
        if (i >= 0) d.users[i] = u;
        else d.users.push(u);
        audit(d, 'Usuários', i >= 0 ? 'Usuário editado' : 'Usuário criado', `${u.name} — ${ROLE_LABEL[u.role]}${u.active ? '' : ' (inativo)'}`);
      }),
    updateSettings: (s: Partial<Settings>) =>
      commit((d) => {
        Object.assign(d.settings, s);
        audit(d, 'Configurações', 'Configurações salvas', Object.keys(s).join(', '));
      }),
    toggleCoupon: (code: string) =>
      commit((d) => {
        const c = d.coupons.find((x) => x.code === code);
        if (!c) return;
        c.active = !c.active;
        audit(d, 'Regras de preço', c.active ? 'Cupom ativado' : 'Cupom desativado', code);
      }),
    saveCoupon: (c: Coupon) =>
      commit((d) => {
        const i = d.coupons.findIndex((x) => x.code === c.code);
        if (i >= 0) d.coupons[i] = c;
        else d.coupons.push(c);
        audit(d, 'Regras de preço', i >= 0 ? 'Cupom editado' : 'Cupom criado', `${c.code} — ${c.description}`);
      }),
  };
}

export type StoreApi = ReturnType<typeof makeApi>;

const Ctx = createContext<{ db: DbState; api: StoreApi } | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DbState>(load);
  const ref = useRef(db);

  const commit = useCallback((fn: (d: DbState) => void) => {
    const next = structuredClone(ref.current);
    fn(next); // se lançar erro, o estado não muda (transação)
    // Teste OP-035: simula queda durante o salvamento — nada é gravado.
    const w = window as unknown as { __printflowFailNext?: boolean };
    if (w.__printflowFailNext) {
      w.__printflowFailNext = false;
      throw new Error('Falha simulada durante o salvamento: a operação não foi gravada. Tente novamente.');
    }
    ref.current = next;
    setDb(next);
  }, []);

  const api = useMemo(() => makeApi(commit, () => ref.current), [commit]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch {
      /* cota excedida ou storage bloqueado — a demo continua em memória */
    }
  }, [db]);

  // Sincroniza entre abas (loja e admin abertos lado a lado)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as DbState;
          ref.current = parsed;
          setDb(parsed);
        } catch {
          /* ignora */
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return <Ctx.Provider value={{ db, api }}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore fora do StoreProvider');
  return v;
}

export { nextOpNumber };

export function useCurrentUser() {
  const { db } = useStore();
  return db.users.find((u) => u.id === db.adminUserId) ?? db.users[0];
}

/** Executa uma ação do store e transforma erros em toast. */
export function attempt(fn: () => void, onError: (msg: string) => void) {
  try {
    fn();
    return true;
  } catch (e) {
    onError((e as Error).message);
    return false;
  }
}

