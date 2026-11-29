// Tipos de domínio da demo PrintFlow.
// Em produção estes tipos seriam compartilhados com o backend (ex.: gerados a partir do schema do banco/OpenAPI).

export type Role = 'admin' | 'atendimento' | 'producao' | 'financeiro';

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
export type PriceMode = 'fixed' | 'perUnit' | 'perM2' | 'perPage';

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

export interface Conversation {
  id: string;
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
  type: 'percent' | 'fixed' | 'shipping';
  value: number;
  minSubtotal: number;
  description: string;
  active: boolean;
}

export interface Settings {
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
  sessionCustomerId: string | null;
  adminUserId: string;
}
