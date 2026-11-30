// Tipos de domínio da demo PrintFlow.
// Em produção estes tipos seriam compartilhados com o backend (ex.: gerados a partir do schema do banco/OpenAPI).

export type Role = 'admin' | 'atendimento' | 'producao' | 'financeiro' | 'contador';

export type CommercialStatus =
  | 'Orçamento'
  | 'Aguardando aprovação'
  | 'Aguardando pagamento'
  | 'Pagamento em análise'
  | 'Pago'
  | 'Cancelado'
  | 'Reembolsado';

export type ProductionStatus =
  | 'Aguardando arte'
  | 'Arte recebida'
  | 'Arte em análise'
  | 'Aguardando aprovação'
  | 'Aprovado para produção'
  | 'Em produção'
  | 'Em acabamento'
  | 'Pronto para retirada'
  | 'Enviado'
  | 'Concluído';

export type FinanceStatus = 'Pendente' | 'Pago' | 'Atrasado' | 'Cancelado' | 'Reembolsado';
export type PaymentMethod = 'pix' | 'cartao' | 'dinheiro' | 'boleto';
export type Channel = 'site' | 'whatsapp';

export type ExpenseCategory =
  | 'Papel e materiais'
  | 'Acabamentos'
  | 'Produção'
  | 'Frete'
  | 'Energia'
  | 'Manutenção'
  | 'Marketing'
  | 'Sistemas'
  | 'Salários e pró-labore'
  | 'Taxas de pagamento'
  | 'Outros';

export type Recurrence = 'Única' | 'Semanal' | 'Mensal' | 'Anual';

export interface Category {
  id: string;
  name: string;
  description: string;
  color: 'royal' | 'magenta' | 'sun' | 'tangerine' | 'grape' | 'emerald';
  art: ArtKind;
}

export type ArtKind = 'card' | 'flyer' | 'sticker' | 'banner' | 'booklet' | 'invite' | 'menu' | 'sign';

/** Como o preço de uma opção é multiplicado. */
/** percent = % sobre o subtotal antes da urgência. */
export type PriceMode = 'fixed' | 'perUnit' | 'perM2' | 'perPage' | 'percent';

/** Em qual linha do resumo de cálculo a opção entra. */
export type PriceLine = 'material' | 'finish' | 'size';

export interface OptionChoice {
  id: string;
  label: string;
  price: number;
  mode: PriceMode;
  /** Dias extras de produção. */
  days?: number;
}

export interface OptionGroup {
  id: string;
  label: string;
  line: PriceLine;
  required: boolean;
  multi?: boolean;
  choices: OptionChoice[];
}

export interface QuantityTier {
  qty: number;
  /** Adicional cobrado pela faixa (valor total da faixa). */
  price: number;
}

/**
 * tiers   → quantidade escolhida entre faixas (cartão, panfleto...)
 * area    → largura x altura livres em cm (banner, placa)
 * booklet → páginas x exemplares (apostila)
 * free    → quantidade livre x preço unitário
 */
export type QuantityMode = 'tiers' | 'area' | 'booklet' | 'free';

export interface Product {
  id: string;
  /** Identificador público usado na URL. */
  slug: string;
  /** Nome do gabarito para download (simulado). */
  template?: string;
  displayOrder: number;
  internalNotes: string;
  maxQuantity?: number;
  /** Incrementado a cada alteração de preço (versionamento). */
  priceVersion: number;
  name: string;
  categoryId: string;
  shortDescription: string;
  description: string;
  image?: string; // dataURL opcional enviado no admin; senão usa ilustração gerada
  art: ArtKind;
  active: boolean;
  featured: boolean;
  productionDays: number;
  basePrice: number;
  minQuantity: number;
  quantityMode: QuantityMode;
  quantityTiers: QuantityTier[];
  /** tiers: não usado · area: R$/m² · booklet: R$/página impressa · free: R$/unidade */
  unitPrice: number;
  maxWidthCm?: number;
  maxHeightCm?: number;
  optionGroups: OptionGroup[];
  rating: number;
  sold: number;
}

export type Urgency = 'normal' | 'expressa' | 'super';

export interface ItemConfig {
  quantity: number;
  widthCm?: number;
  heightCm?: number;
  pages?: number;
  /** groupId → choiceIds */
  selections: Record<string, string[]>;
  urgency: Urgency;
  notes?: string;
}

export interface PriceBreakdown {
  base: number;
  quantity: number;
  material: number;
  finish: number;
  size: number;
  urgency: number;
  delivery: number;
  discount: number;
  subtotal: number; // sem entrega e desconto
  total: number;
  days: number;
  unitPrice: number;
  errors: string[];
  summary: string[];
}

export interface CartItem {
  id: string;
  productId: string;
  config: ItemConfig;
  artFileName?: string;
  addedAt: string;
}

export interface OrderItem {
  id: string;
  productId: string;
  productName: string;
  config: ItemConfig;
  summary: string[];
  price: number;
  days: number;
  artFileName?: string;
  /** Versão da regra de preço usada — pedidos antigos preservam o preço original. */
  priceVersion?: number;
}

export interface HistoryEntry {
  at: string;
  by: string;
  text: string;
}

export interface Address {
  cep: string;
  street: string;
  number: string;
  district: string;
  city: string;
  complement?: string;
}

export interface Order {
  id: string;
  number: number;
  customerId: string;
  customerName: string;
  customerPhone: string;
  items: OrderItem[];
  subtotal: number;
  shipping: number;
  discount: number;
  total: number;
  couponCode?: string;
  paymentMethod: PaymentMethod;
  channel: Channel;
  commercialStatus: CommercialStatus;
  productionStatus: ProductionStatus;
  createdAt: string;
  dueDate: string;
  delivery: { type: 'retirada' | 'entrega'; label: string; address?: Address };
  files: string[];
  history: HistoryEntry[];
  notes: string;
  conversationId?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  city: string;
  origin: Channel;
  company?: string;
  document?: string;
  notes: string;
  createdAt: string;
  address?: Address;
}

export interface ChatMessage {
  id: string;
  from: 'cliente' | 'atendente' | 'sistema';
  text: string;
  at: string;
  quote?: { productName: string; summary: string[]; total: number; days: number; orderId?: string };
}

export type ConversationStatus = 'Aberta' | 'Aguardando cliente' | 'Resolvida';

export interface Conversation {
  id: string;
  status: ConversationStatus;
  attachments?: string[];
  customerId?: string;
  name: string;
  phone: string;
  avatarColor: string;
  unread: number;
  topic: string;
  messages: ChatMessage[];
  orderId?: string;
  pinned?: boolean;
}

export interface Receivable {
  id: string;
  code: string;
  /** Valores do pedido (bruto, desconto, frete) — amount é o líquido desta parcela. */
  gross?: number;
  discount?: number;
  freight?: number;
  installment?: { n: number; of: number };
  transactionId?: string;
  /** Taxa da operadora registrada separadamente no recebimento. */
  fee?: number;
  orderId?: string;
  customerId?: string;
  customerName: string;
  description: string;
  amount: number;
  dueDate: string;
  paymentMethod: PaymentMethod;
  status: FinanceStatus;
  paidAt?: string;
  createdAt: string;
}

export interface Payable {
  id: string;
  code: string;
  costCenter?: string;
  notes?: string;
  paymentAccount?: string;
  /** 'none': sem lançamentos automáticos (ex.: reembolso, já contabilizado); 'paymentOnly': provisão já feita (ex.: compra de ativo). */
  accounting?: 'none' | 'paymentOnly';
  supplier: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  dueDate: string;
  recurrence: Recurrence;
  status: FinanceStatus;
  paidAt?: string;
  receipt?: string;
  orderId?: string;
  createdAt: string;
}

/** Movimentação efetiva de caixa (entradas/saídas realizadas). */
export interface LedgerEntry {
  id: string;
  date: string;
  type: 'entrada' | 'saida';
  description: string;
  category: string;
  amount: number;
  refType?: 'receivable' | 'payable' | 'refund' | 'manual';
  refId?: string;
}

export type ArtStatus = 'Aguardando análise' | 'Aprovada' | 'Reprovada';

export interface ArtFile {
  id: string;
  itemId?: string;
  fileType?: string;
  versions?: { fileName: string; at: string; by: string }[];
  customerApprovedAt?: string;
  fileName: string;
  customerId: string;
  customerName: string;
  orderId?: string;
  productName: string;
  uploadedAt: string;
  status: ArtStatus;
  notes: string;
  sizeKb: number;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  avatarColor: string;
  lastAccess: string;
}

export interface Activity {
  id: string;
  at: string;
  text: string;
  kind: 'order' | 'payment' | 'art' | 'whatsapp' | 'finance' | 'product' | 'system';
}

export interface Coupon {
  code: string;
  validFrom?: string;
  validTo?: string;
  usageLimit?: number;
  used: number;
  /** Restringe a categorias de produto (vazio = todas). */
  categoryIds?: string[];
  /** Restringe a um cliente (vazio = geral). */
  customerId?: string;
  type: 'percent' | 'fixed' | 'shipping';
  value: number;
  minSubtotal: number;
  description: string;
  active: boolean;
}

export type ProductionRule = 'pagamento' | 'aprovacao' | 'ambos';

export interface Settings {
  productionRule: ProductionRule;
  blockedDates: string[];
  cardFeePct: number;
  maxInstallments: number;
  costCenters: string[];
  companyName: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  openingBalance: number;
  pixKey: string;
  urgencyExpressPct: number;
  urgencySuperPct: number;
  localDeliveryPrice: number;
  freeShippingFrom: number;
  quickReplies: string[];
}

/* ---------------- Contabilidade ---------------- */

export type AccountGroup = 'ativo' | 'passivo' | 'pl' | 'receita' | 'custo' | 'despesa';

export interface Account {
  code: string;
  name: string;
  group: AccountGroup;
  nature: 'D' | 'C';
  synthetic: boolean;
  parent?: string;
  active: boolean;
  allowManual: boolean;
  costCenter?: string;
  /** Classificação no balanço: circulante ou não circulante. */
  current?: boolean;
}

export interface JournalLine {
  account: string;
  debit: number;
  credit: number;
  costCenter?: string;
  assetId?: string;
}

export type EntryStatus = 'rascunho' | 'contabilizado' | 'estornado';
export type EntryOriginType = 'order' | 'receivable' | 'payable' | 'cash' | 'asset' | 'depreciation' | 'manual' | 'opening' | 'closing' | 'reversal' | 'refund' | 'discount';

export interface JournalEntry {
  id: string;
  number: number;
  competence: string; // AAAA-MM-DD
  createdAt: string;
  history: string;
  lines: JournalLine[];
  origin: { type: EntryOriginType; id?: string; label: string; kind?: string };
  document?: string;
  attachment?: string;
  status: EntryStatus;
  reversalOf?: string;
  reversedBy?: string;
  user: string;
}

export type AssetCategory = 'Máquinas e equipamentos' | 'Móveis e utensílios' | 'Computadores e periféricos' | 'Veículos';

export interface Asset {
  id: string;
  code: string;
  description: string;
  category: AssetCategory;
  acquiredAt: string;
  document: string;
  supplier: string;
  value: number;
  residual: number;
  lifeMonths: number;
  method: 'linear';
  costCenter: string;
  responsible: string;
  disposedAt?: string;
  disposalReason?: string;
  attachments?: string[];
}

export interface PeriodState {
  status: 'aberto' | 'fechado';
  log: { at: string; by: string; action: 'fechado' | 'reaberto'; reason?: string }[];
}

export interface YearClose {
  year: number;
  entryId: string;
  at: string;
  by: string;
  reversed?: { at: string; by: string; reason: string };
}

export interface AccountingMap {
  customers: string;
  suppliers: string;
  sales: string;
  freightRevenue: string;
  discounts: string;
  refunds: string;
  fees: string;
  depreciationExpense: string;
  accumulatedDepreciation: string;
  disposalLoss: string;
  retainedEarnings: string;
  cash: Record<PaymentMethod, string>;
  expense: Record<ExpenseCategory, string>;
  assets: Record<AssetCategory, string>;
}

export interface AuditLog {
  id: string;
  at: string;
  user: string;
  module: string;
  action: string;
  detail: string;
}

export interface PriceChange {
  id: string;
  at: string;
  user: string;
  productId: string;
  productName: string;
  version: number;
  changes: string[];
}

export interface DbState {
  version: number;
  categories: Category[];
  products: Product[];
  customers: Customer[];
  orders: Order[];
  conversations: Conversation[];
  receivables: Receivable[];
  payables: Payable[];
  ledger: LedgerEntry[];
  arts: ArtFile[];
  users: User[];
  activities: Activity[];
  coupons: Coupon[];
  settings: Settings;
  cart: CartItem[];
  accounts: Account[];
  journal: JournalEntry[];
  assets: Asset[];
  periods: Record<string, PeriodState>;
  yearCloses: YearClose[];
  depreciationRuns: Record<string, string>;
  accountingMap: AccountingMap;
  audit: AuditLog[];
  priceHistory: PriceChange[];
  sessionCustomerId: string | null;
  adminUserId: string;
}
