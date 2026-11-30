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
  Order,
  OrderItem,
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
};

const ACCOUNTING_REPORTS = ['lancamentos', 'razao', 'balancete', 'balanco', 'dre', 'patrimonio'];

/** Menus visíveis por perfil. Em produção, as permissões também são validadas no backend (RBAC). */
export const ROLE_ACCESS: Record<Role, string[] | 'all'> = {
  admin: 'all',
  atendimento: ['dashboard', 'pedidos', 'orcamentos', 'whatsapp', 'clientes', 'produtos', 'artes', 'producao'],
  producao: ['dashboard', 'pedidos', 'artes', 'producao'],
  financeiro: ['dashboard', 'pedidos', 'clientes', 'financeiro', 'contas-a-pagar', 'contas-a-receber', 'fluxo-de-caixa', 'relatorios', ...ACCOUNTING_REPORTS, 'folha', 'relatorios-rh'],
  contador: ['dashboard', 'financeiro', 'contas-a-pagar', 'contas-a-receber', 'fluxo-de-caixa', 'relatorios', 'plano-de-contas', 'fechamento', 'auditoria', ...ACCOUNTING_REPORTS, 'folha', 'relatorios-rh'],
  rh: ['dashboard', 'colaboradores', 'folha', 'holerites', 'relatorios-rh'],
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
          if (d.products.some((p) => p.id === it.productId && p.active)) {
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

