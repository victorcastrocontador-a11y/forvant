import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  Activity,
  Address,
  ArtStatus,
  Channel,
  CommercialStatus,
  Customer,
  DbState,
  FinanceStatus,
  ItemConfig,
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
  ChatMessage,
} from '../types';
import { createSeed, SEED_VERSION } from '../data/seed';
import { addBusinessDays, addDays, isoDate, parseDate, today, uid } from '../lib/format';
import { calculatePrice, couponDiscount, findCoupon } from '../lib/pricing';

/**
 * Store global da demo, persistido em LocalStorage.
 *
 * TODO(banco de dados): cada ação abaixo corresponde a um endpoint de API
 * (ex.: POST /orders, PATCH /orders/:id/status, POST /receivables/:id/pay).
 * As regras de integração (pedido → conta a receber, pagamento → status do pedido,
 * cancelamento → cancelar recebível, reembolso → saída de caixa) devem rodar no
 * backend dentro de uma transação do banco, não no navegador.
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
    /* dados corrompidos → recria seed */
  }
  return createSeed();
}

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Administrador',
  atendimento: 'Atendimento',
  producao: 'Produção',
  financeiro: 'Financeiro',
};

/** Menus visíveis por perfil. Em produção, as permissões também devem ser validadas no backend. */
export const ROLE_ACCESS: Record<Role, string[] | 'all'> = {
  admin: 'all',
  atendimento: ['dashboard', 'pedidos', 'orcamentos', 'whatsapp', 'clientes', 'produtos', 'artes'],
  producao: ['dashboard', 'pedidos', 'artes', 'producao', 'produtos'],
  financeiro: ['dashboard', 'pedidos', 'clientes', 'financeiro', 'contas-a-pagar', 'contas-a-receber', 'fluxo-de-caixa', 'relatorios'],
};

export function canAccess(role: Role, key: string) {
  const a = ROLE_ACCESS[role];
  return a === 'all' || a.includes(key);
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

function makeApi(commit: (fn: (d: DbState) => void) => void, get: () => DbState) {
  const actor = () => {
    const s = get();
    const u = s.users.find((x) => x.id === s.adminUserId);
    return u ? `${u.name.split(' ')[0]} (${ROLE_LABEL[u.role]})` : 'Sistema';
  };
  const nowIso = () => new Date().toISOString();
  const log = (d: DbState, text: string, kind: Activity['kind']) => {
    d.activities.unshift({ id: uid('ac'), at: nowIso(), text, kind });
    d.activities = d.activities.slice(0, 60);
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
    return { id: uid('it'), productId, productName: p.name, config, summary: b.summary, price: b.subtotal, days: b.days, artFileName };
  };
  const createReceivable = (d: DbState, o: Order) => {
    const r: Receivable = {
      id: uid('r'),
      code: nextCode(d.receivables, 'CR'),
      orderId: o.id,
      customerId: o.customerId,
      customerName: o.customerName,
      description: `Pedido #${o.number}`,
      amount: o.total,
      dueDate: isoDate(addDays(today(), o.paymentMethod === 'dinheiro' ? 5 : 2)),
      paymentMethod: o.paymentMethod,
      status: 'Pendente',
      createdAt: nowIso(),
    };
    d.receivables.unshift(r);
    return r;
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
  const payReceivable = (d: DbState, r: Receivable, method?: PaymentMethod) => {
    if (r.status === 'Pago') return;
    r.status = 'Pago';
    r.paidAt = nowIso();
    if (method) r.paymentMethod = method;
    d.ledger.push({ id: uid('l'), date: r.paidAt, type: 'entrada', description: `${r.description} — ${r.customerName}`, category: 'Vendas', amount: r.amount, refType: 'receivable', refId: r.id });
    log(d, `Recebimento ${r.code} confirmado (${r.customerName})`, 'payment');
  };
  const pushHistory = (o: Order, text: string) => o.history.push({ at: nowIso(), by: actor(), text });

  const applyCommercial = (d: DbState, o: Order, status: CommercialStatus) => {
    if (o.commercialStatus === status) return;
    const prev = o.commercialStatus;
    o.commercialStatus = status;
    pushHistory(o, `Status comercial: "${prev}" → "${status}"`);
    const recs = d.receivables.filter((r) => r.orderId === o.id);
    if (status === 'Pago') {
      // Regra: pagamento confirmado → conta a receber quitada (e vice-versa)
      if (!recs.length) createReceivable(d, o);
      d.receivables.filter((r) => r.orderId === o.id && r.status !== 'Cancelado').forEach((r) => payReceivable(d, r));
      if (o.productionStatus === 'Aguardando aprovação') o.productionStatus = 'Aprovado para produção';
    }
    if (status === 'Cancelado') {
      // Regra: pedido cancelado → cancela recebíveis pendentes
      recs.forEach((r) => {
        if (r.status === 'Pendente' || r.status === 'Atrasado') r.status = 'Cancelado';
      });
      log(d, `Pedido #${o.number} cancelado`, 'order');
    }
    if (status === 'Reembolsado') {
      // Regra: reembolso → recebível marcado como reembolsado + saída de caixa vinculada ao pedido
      const paid = recs.filter((r) => r.status === 'Pago');
      const amount = paid.reduce((a, r) => a + r.amount, 0) || o.total;
      paid.forEach((r) => (r.status = 'Reembolsado'));
      const payable: Payable = {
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
      };
      d.payables.unshift(payable);
      d.ledger.push({ id: uid('l'), date: nowIso(), type: 'saida', description: `Reembolso pedido #${o.number}`, category: 'Reembolso', amount, refType: 'refund', refId: o.id });
      log(d, `Reembolso do pedido #${o.number} registrado`, 'finance');
    }
    if (['Aguardando pagamento', 'Pagamento em análise'].includes(status) && !recs.length) createReceivable(d, o);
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

    // ---------- Sessão do cliente (simulada) ----------
    // TODO(autenticação real): usar provedor de identidade (JWT/OAuth, senha com hash no backend).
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
    logoutCustomer: () => commit((d) => void (d.sessionCustomerId = null)),

    // ---------- Checkout ----------
    placeOrder: (input: CheckoutInput): Order => {
      let created: Order | null = null;
      commit((d) => {
        if (!d.cart.length) throw new Error('Carrinho vazio.');
        // Recalcula todos os itens com os dados atuais do produto (nunca confiar no preço do carrinho).
        const items = d.cart.map((ci) => priceItem(d, ci.productId, ci.config, input.artFiles[ci.id] ?? ci.artFileName));
        const subtotal = Math.round(items.reduce((a, b) => a + b.price, 0) * 100) / 100;
        const coupon = input.couponCode ? findCoupon(d.coupons, input.couponCode) : null;
        const discount = couponDiscount(coupon, subtotal, input.delivery.price);
        const cust = upsertCustomer(d, { ...input.customer, address: input.delivery.address, city: input.delivery.address?.city }, 'site');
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
          total: Math.max(0, Math.round((subtotal + input.delivery.price - discount) * 100) / 100),
          couponCode: coupon?.code,
          paymentMethod: input.paymentMethod,
          channel: 'site',
          commercialStatus: 'Aguardando pagamento',
          productionStatus: items.every((i) => i.artFileName) ? 'Arte recebida' : 'Aguardando arte',
          createdAt: nowIso(),
          dueDate: isoDate(addBusinessDays(today(), maxDays)),
          delivery: { type: input.delivery.type, label: input.delivery.label, address: input.delivery.address },
          files: items.map((i) => i.artFileName).filter(Boolean) as string[],
          history: [{ at: nowIso(), by: 'Cliente (site)', text: 'Pedido criado pelo site' }],
          notes: input.notes ?? '',
        };
        d.orders.unshift(o);
        createReceivable(d, o); // Regra: todo pedido gera uma conta a receber
        items.forEach((it) => {
          if (it.artFileName)
            d.arts.unshift({ id: uid('a'), fileName: it.artFileName, customerId: cust.id, customerName: cust.name, orderId: o.id, productName: it.productName, uploadedAt: nowIso(), status: 'Aguardando análise', notes: '', sizeKb: 300 + Math.round(Math.random() * 5000) });
        });
        d.cart = [];
        d.sessionCustomerId = cust.id;
        log(d, `Pedido #${number} criado pelo site (${cust.name})`, 'order');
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
          dueDate: isoDate(addBusinessDays(today(), it.days)),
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
        if (!d.receivables.some((r) => r.orderId === o.id)) createReceivable(d, o);
        if (o.conversationId) {
          const conv = d.conversations.find((c) => c.id === o.conversationId);
          if (conv) conv.orderId = o.id;
        }
        log(d, `Orçamento #${o.number} transformado em pedido`, 'order');
      }),

    // ---------- Pedidos ----------
    setCommercialStatus: (orderId: string, status: CommercialStatus) =>
      commit((d) => {
        const o = d.orders.find((x) => x.id === orderId);
        if (o) applyCommercial(d, o, status);
      }),
    setProductionStatus: (orderId: string, status: ProductionStatus) =>
      commit((d) => {
        const o = d.orders.find((x) => x.id === orderId);
        if (!o || o.productionStatus === status) return;
        const prev = o.productionStatus;
        o.productionStatus = status;
        pushHistory(o, `Produção: "${prev}" → "${status}"`);
        log(d, `Pedido #${o.number} movido para "${status}"`, 'order');
        // TODO(API do WhatsApp / e-mail): notificar o cliente quando o pedido ficar pronto ou for enviado.
      }),
    addOrderNote: (orderId: string, text: string) =>
      commit((d) => {
        const o = d.orders.find((x) => x.id === orderId);
        if (!o) return;
        o.notes = text;
        pushHistory(o, 'Observações internas atualizadas');
      }),

    // ---------- Contas a receber ----------
    markReceivablePaid: (id: string, method?: PaymentMethod) =>
      commit((d) => {
        const r = d.receivables.find((x) => x.id === id);
        if (!r) return;
        payReceivable(d, r, method);
        // Regra: pagamento confirmado altera o status do pedido
        const o = r.orderId ? d.orders.find((x) => x.id === r.orderId) : undefined;
        if (o && o.commercialStatus !== 'Pago') {
          o.commercialStatus = 'Pago';
          pushHistory(o, `Pagamento confirmado no financeiro (${r.code})`);
        }
      }),
    saveReceivable: (r: Partial<Receivable> & { customerName: string; amount: number; dueDate: string; description: string; paymentMethod: PaymentMethod }) =>
      commit((d) => {
        if (r.id) {
          const ex = d.receivables.find((x) => x.id === r.id);
          if (ex) Object.assign(ex, r);
        } else {
          d.receivables.unshift({ status: 'Pendente', ...r, id: uid('r'), code: nextCode(d.receivables, 'CR'), createdAt: nowIso() } as Receivable);
          log(d, `Conta a receber lançada: ${r.description}`, 'finance');
        }
      }),
    setReceivableStatus: (id: string, status: FinanceStatus) =>
      commit((d) => {
        const r = d.receivables.find((x) => x.id === id);
        if (!r) return;
        if (status === 'Pago') return payReceivable(d, r);
        r.status = status;
      }),

    // ---------- Contas a pagar ----------
    savePayable: (p: Partial<Payable> & Pick<Payable, 'supplier' | 'category' | 'description' | 'amount' | 'dueDate' | 'recurrence'>) =>
      commit((d) => {
        if (p.id) {
          const ex = d.payables.find((x) => x.id === p.id);
          if (ex) Object.assign(ex, p);
        } else {
          d.payables.unshift({ status: 'Pendente', ...p, id: uid('p'), code: nextCode(d.payables, 'CP'), createdAt: nowIso() } as Payable);
          log(d, `Conta a pagar lançada: ${p.supplier}`, 'finance');
        }
      }),
    markPayablePaid: (id: string, receipt?: string) =>
      commit((d) => {
        const p = d.payables.find((x) => x.id === id);
        if (!p || p.status === 'Pago') return;
        p.status = 'Pago';
        p.paidAt = nowIso();
        if (receipt) p.receipt = receipt;
        d.ledger.push({ id: uid('l'), date: p.paidAt, type: 'saida', description: `${p.supplier} — ${p.description}`, category: p.category, amount: p.amount, refType: 'payable', refId: p.id });
        log(d, `Pagamento de ${p.supplier} registrado`, 'finance');
        // Recorrência: gera a próxima parcela automaticamente
        if (p.recurrence !== 'Única') {
          const next = parseDate(p.dueDate);
          if (p.recurrence === 'Semanal') next.setDate(next.getDate() + 7);
          else if (p.recurrence === 'Mensal') next.setMonth(next.getMonth() + 1);
          else next.setFullYear(next.getFullYear() + 1);
          d.payables.unshift({ ...p, id: uid('p'), code: nextCode(d.payables, 'CP'), status: 'Pendente', paidAt: undefined, receipt: undefined, dueDate: isoDate(next), createdAt: nowIso() });
        }
      }),
    setPayableStatus: (id: string, status: FinanceStatus) =>
      commit((d) => {
        const p = d.payables.find((x) => x.id === id);
        if (p) p.status = status;
      }),
    deletePayable: (id: string) => commit((d) => void (d.payables = d.payables.filter((x) => x.id !== id))),

    // ---------- Produtos ----------
    saveProduct: (p: Product) =>
      commit((d) => {
        const i = d.products.findIndex((x) => x.id === p.id);
        if (i >= 0) d.products[i] = p;
        else d.products.unshift(p);
        log(d, `Produto "${p.name}" ${i >= 0 ? 'atualizado' : 'cadastrado'}`, 'product');
      }),
    deleteProduct: (id: string) =>
      commit((d) => {
        const p = d.products.find((x) => x.id === id);
        d.products = d.products.filter((x) => x.id !== id);
        d.cart = d.cart.filter((x) => x.productId !== id);
        if (p) log(d, `Produto "${p.name}" excluído`, 'product');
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
      }),

    // ---------- Artes ----------
    // TODO(armazenamento de arquivos): upload real para S3/GCS com URL assinada, antivírus e preflight.
    setArtStatus: (id: string, status: ArtStatus, notes: string) =>
      commit((d) => {
        const a = d.arts.find((x) => x.id === id);
        if (!a) return;
        a.status = status;
        a.notes = notes;
        const o = a.orderId ? d.orders.find((x) => x.id === a.orderId) : undefined;
        if (o) {
          const prev = o.productionStatus;
          o.productionStatus = status === 'Aprovada' ? 'Aprovado para produção' : status === 'Reprovada' ? 'Aguardando arte' : 'Arte em análise';
          pushHistory(o, `Arte "${a.fileName}" ${status.toLowerCase()}${notes ? `: ${notes}` : ''} (produção: "${prev}" → "${o.productionStatus}")`);
        }
        log(d, `Arte "${a.fileName}" ${status.toLowerCase()}`, 'art');
      }),
    uploadArt: (orderId: string, fileName: string) =>
      commit((d) => {
        const o = d.orders.find((x) => x.id === orderId);
        if (!o) return;
        o.files.push(fileName);
        o.productionStatus = 'Arte recebida';
        o.history.push({ at: nowIso(), by: 'Cliente', text: `Arte enviada: ${fileName}` });
        d.arts.unshift({ id: uid('a'), fileName, customerId: o.customerId, customerName: o.customerName, orderId: o.id, productName: o.items[0]?.productName ?? '', uploadedAt: nowIso(), status: 'Aguardando análise', notes: '', sizeKb: 500 + Math.round(Math.random() * 4000) });
        log(d, `Arte "${fileName}" enviada para o pedido #${o.number}`, 'art');
      }),

    // ---------- WhatsApp (simulado) ----------
    // TODO(API do WhatsApp): enviar via WhatsApp Business Cloud API e receber mensagens por webhook.
    sendMessage: (convId: string, text: string, quote?: ChatMessage['quote'], from: ChatMessage['from'] = 'atendente') =>
      commit((d) => {
        const c = d.conversations.find((x) => x.id === convId);
        if (!c) return;
        c.messages.push({ id: uid('m'), from, text, at: nowIso(), quote });
      }),
    markRead: (convId: string) =>
      commit((d) => {
        const c = d.conversations.find((x) => x.id === convId);
        if (c) c.unread = 0;
      }),
    linkConversationOrder: (convId: string, orderId: string) =>
      commit((d) => {
        const c = d.conversations.find((x) => x.id === convId);
        if (c) c.orderId = orderId;
      }),

    // ---------- Usuários / Configurações ----------
    setAdminUser: (id: string) => commit((d) => void (d.adminUserId = id)),
    saveUser: (u: User) =>
      commit((d) => {
        const i = d.users.findIndex((x) => x.id === u.id);
        if (i >= 0) d.users[i] = u;
        else d.users.push(u);
      }),
    updateSettings: (s: Partial<Settings>) => commit((d) => void Object.assign(d.settings, s)),
    toggleCoupon: (code: string) =>
      commit((d) => {
        const c = d.coupons.find((x) => x.code === code);
        if (c) c.active = !c.active;
      }),
    saveCoupon: (c: DbState['coupons'][number]) =>
      commit((d) => {
        const i = d.coupons.findIndex((x) => x.code === c.code);
        if (i >= 0) d.coupons[i] = c;
        else d.coupons.push(c);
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
    fn(next); // se lançar erro, o estado não muda
    ref.current = next;
    setDb(next);
  }, []);

  const api = useMemo(() => makeApi(commit, () => ref.current), [commit]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch {
      /* cota excedida (ex.: imagens grandes) — a demo continua em memória */
    }
  }, [db]);

  // Sincroniza entre abas (loja e admin abertos lado a lado)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        const parsed = JSON.parse(e.newValue) as DbState;
        ref.current = parsed;
        setDb(parsed);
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
