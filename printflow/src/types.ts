// Tipos de domínio da demo PrintFlow.
// Em produção estes tipos seriam compartilhados com o backend (ex.: gerados a partir do schema do banco/OpenAPI).

export type Role = 'admin' | 'atendimento' | 'producao' | 'financeiro' | 'contador' | 'rh' | 'orcamentista';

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

/** Especificação técnica offset (regra de produção do produto). */
export interface OffsetSpec {
  materialId: string;
  sheetW: number; // formato da folha de impressão (cm)
  sheetH: number;
  openW: number; // formato do produto (cm)
  openH: number;
  impositions: number; // montagem (peças por folha)
  colorsFront: number;
  colorsBack: number;
  maxColorsPerSide: number;
  finishing: string[];
  machineId: string;
  spoilagePct: number; // acerto/perda estimada (%)
  setupSheetsPerPlate: number;
}

/** Canal de venda (seção 25.5). */
export type ProductChannel = 'site_publico' | 'whatsapp_interno' | 'ambos';
export type ProductionType = 'Digital' | 'Offset' | 'Grande formato' | 'Acabamento' | 'Personalizado';

export interface Product {
  id: string;
  offset?: OffsetSpec;
  /** site_publico: loja e checkout · whatsapp_interno: só atendimento · ambos. */
  channel: ProductChannel;
  productionType: ProductionType;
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
  /** Orçamento Offset de origem (seção 25). */
  offsetQuoteId?: string;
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
  quote?: { productName: string; summary: string[]; total: number; days: number; orderId?: string; offsetQuoteId?: string; title?: string };
  /** Mensagem automática gerada por avanço de OP. */
  auto?: { opId: string; status: string };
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
  /** Conta de passivo baixada no pagamento (padrão: Fornecedores). Ex.: Salários a pagar. */
  liabilityAccount?: string;
  payrollImportId?: string;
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

export interface Department {
  name: string;
  costCenter: string;
  /** Mão de obra direta: a folha vai para custos de produção. */
  productive: boolean;
}

export interface Settings {
  departments: Department[];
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
export type EntryOriginType = 'order' | 'receivable' | 'payable' | 'cash' | 'asset' | 'depreciation' | 'manual' | 'opening' | 'closing' | 'reversal' | 'refund' | 'discount' | 'payroll' | 'production' | 'stock';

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

/* ---------------- RH e folha importada ---------------- */

export type EmployeeStatus = 'Ativo' | 'Afastado' | 'Desligado';
export type EmploymentBond = 'CLT' | 'Pró-labore' | 'Estágio' | 'Temporário' | 'Autônomo';

export interface Employee {
  id: string;
  code: string;
  name: string;
  cpf: string;
  role: string;
  department: string;
  costCenter: string;
  location: string;
  admittedAt: string;
  terminatedAt?: string;
  bond: EmploymentBond;
  status: EmployeeStatus;
  bank?: { bank: string; agency: string; account: string };
  notes: string;
}

export type PayrollField =
  | 'competence'
  | 'code'
  | 'name'
  | 'department'
  | 'costCenter'
  | 'salaries'
  | 'overtime'
  | 'additionals'
  | 'commissions'
  | 'benefits'
  | 'vacation'
  | 'thirteenth'
  | 'severance'
  | 'deductions'
  | 'charges'
  | 'provisions'
  | 'net'
  | 'gross';

export interface PayrollLayout {
  id: string;
  name: string;
  office: string;
  /** Campo → nome da coluna no arquivo. */
  mapping: Partial<Record<PayrollField, string>>;
  signature: string;
  createdAt: string;
  createdBy: string;
}

export interface PayrollRow {
  line: number;
  employeeId?: string;
  code: string;
  name: string;
  department: string;
  costCenter: string;
  salaries: number;
  overtime: number;
  additionals: number;
  commissions: number;
  benefits: number;
  vacation: number;
  thirteenth: number;
  severance: number;
  deductions: number;
  charges: number;
  provisions: number;
  gross: number;
  net: number;
}

export type PayrollStatus = 'Arquivo recebido' | 'Em validação' | 'Com inconsistências' | 'Aguardando aprovação' | 'Importado' | 'Contabilizado' | 'Estornado';

export interface PayrollTotals {
  gross: number;
  deductions: number;
  charges: number;
  benefits: number;
  provisions: number;
  net: number;
  /** Total bruto − descontos + encargos + provisões (fórmula do layout). */
  expected: number;
  employees: number;
}

export interface PayrollImport {
  id: string;
  competence: string; // AAAA-MM
  fileName: string;
  fileHash: string;
  office: string;
  layoutName?: string;
  importedAt: string;
  importedBy: string;
  status: PayrollStatus;
  rows: PayrollRow[];
  errors: { line: number; message: string }[];
  totals: PayrollTotals;
  informedTotal?: number;
  diff?: number;
  approvedBy?: string;
  approvedAt?: string;
  postedBy?: string;
  postedAt?: string;
  entryId?: string;
  batchId?: string;
  supersedes?: string;
  justification?: string;
  reversal?: { at: string; by: string; reason: string; entryId?: string };
  log: { at: string; by: string; status: PayrollStatus; note?: string }[];
}

export interface Payslip {
  id: string;
  employeeId: string;
  competence: string;
  fileName: string;
  sizeKb: number;
  uploadedAt: string;
  uploadedBy: string;
  origin: string;
  /** Versões anteriores preservadas na substituição. */
  previous: { fileName: string; uploadedAt: string; uploadedBy: string; reason: string }[];
}

export interface PayrollConfig {
  grouping: 'competencia' | 'centroCusto' | 'colaborador';
  tolerance: number;
  generatePayables: boolean;
  debit: { salaries: { productive: string; admin: string }; charges: { productive: string; admin: string }; benefits: string; provisions: string };
  credit: { net: string; withholdings: string; charges: string; benefits: string; provisions: string };
  layouts: PayrollLayout[];
  offices: string[];
}

/* ---------------- Ordem de produção offset ---------------- */

export type OpStatus =
  | 'Rascunho'
  | 'Aguardando planejamento'
  | 'Aguardando arte'
  | 'Arte recebida'
  | 'Arte aprovada'
  | 'Liberada para produção'
  | 'Pré-impressão'
  | 'Chapas'
  | 'Impressão'
  | 'Acabamento'
  | 'Conferência'
  | 'Pronta'
  | 'Concluída'
  | 'Bloqueada'
  | 'Cancelada';

export interface Machine {
  id: string;
  name: string;
  sector: string;
  maxW: number;
  maxH: number;
  minW: number;
  minH: number;
  maxColors: number;
  sheetsPerHour: number;
  hourCost: number;
  active: boolean;
}

export interface Material {
  id: string;
  name: string;
  grammage: number;
  sheetW: number;
  sheetH: number;
  costPerSheet: number;
  stock: number;
  minStock: number;
}

export interface StockMove {
  id: string;
  at: string;
  materialId: string;
  qty: number; // positivo = entrada, negativo = saída
  type: 'Entrada' | 'Consumo' | 'Perda' | 'Estorno' | 'Ajuste';
  opId?: string;
  opNumber?: string;
  unitCost: number;
  user: string;
  note: string;
}

export interface OpArtRevision {
  rev: string;
  fileName: string;
  uploadedAt: string;
  uploadedBy: string;
  status: 'Pendente' | 'Aprovada' | 'Reprovada';
  decidedAt?: string;
  decidedBy?: string;
  note?: string;
}

export type OpStage = 'Impressão' | 'Acabamento' | 'Conferência';

export interface OpPointing {
  id: string;
  stage: OpStage;
  createdAt: string;
  user: string;
  operator: string;
  machineId?: string;
  startedAt: string;
  finishedAt?: string;
  plannedQty: number;
  producedQty?: number;
  lossQty?: number;
  lossReason?: string;
  tool?: string; // faca / molde
  sentQty?: number;
  approvedQty?: number;
  rejectedQty?: number;
  note?: string;
  status: 'Em andamento' | 'Concluído' | 'Estornado';
  reversal?: { at: string; by: string; reason: string };
}

export interface OpHistory {
  at: string;
  by: string;
  text: string;
  field?: string;
  from?: string;
  to?: string;
  reason?: string;
}

export interface OpDocVersion {
  version: number;
  at: string;
  by: string;
  reason: string;
  snapshot: Record<string, string>;
}

export interface OpOccurrence {
  id: string;
  type: 'Retrabalho' | 'Reimpressão' | 'Falta de material' | 'Atraso';
  at: string;
  by: string;
  reason: string;
  extraSheets: number;
  extraCost: number;
}

export interface ProductionOrder {
  id: string;
  number: string;
  orderId: string;
  orderNumber: number;
  itemId: string;
  customerId: string;
  customerName: string;
  productId: string;
  productName: string;
  quantity: number;
  dueDate: string;
  materialId: string;
  materialName: string;
  grammage: number;
  sheetW: number;
  sheetH: number;
  openW: number;
  openH: number;
  colorsFront: number;
  colorsBack: number;
  impositions: number;
  sheets: number; // tiragem (folhas líquidas)
  spoilageSheets: number;
  plates: number;
  finishing: string[];
  dieTool?: string;
  machineId?: string;
  sector: string;
  costCenter: string;
  notes: string;
  techNotes: string;
  status: OpStatus;
  statusBeforeBlock?: OpStatus;
  blockedReason?: string;
  art: { revisions: OpArtRevision[]; pendingJustification?: string; exception?: { at: string; by: string; reason: string } };
  pointings: OpPointing[];
  history: OpHistory[];
  docVersions: OpDocVersion[];
  occurrences: OpOccurrence[];
  delivery?: { type: 'retirada' | 'entrega'; destination: string };
  divergence?: { kind: 'falta' | 'excedente'; qty: number; reason: string; classification?: 'Sobra' | 'Estoque' | 'Produção adicional'; approvedBy?: string; approvedAt?: string };
  lateJustification?: string;
  cancellation?: { at: string; by: string; reason: string; incurredCost: number };
  createdAt: string;
  createdBy: string;
  origin: string;
  simulated?: boolean;
  offsetQuoteId?: string;
  conversationId?: string;
  /** Último status já comunicado (evita mensagens duplicadas). */
  notifiedStatus?: string;
}

/* ---------------- Orçamento Offset (seção 25) ---------------- */

export type OffsetQuoteStatus = 'Rascunho' | 'Enviado' | 'Aprovado' | 'Recusado' | 'Convertido' | 'Cancelado';

export interface OffsetQuoteInput {
  productId: string;
  quantity: number;
  materialId: string;
  sheetW: number;
  sheetH: number;
  openW: number;
  openH: number;
  colorsFront: number;
  colorsBack: number;
  impositions: number;
  machineId: string;
  finishing: string[];
  productionDays: number;
  marginPct: number;
  notes: string;
}

export interface OffsetQuoteCalc {
  sheets: number;
  spoilageSheets: number;
  plates: number;
  hours: number;
  material: number;
  platesCost: number;
  machine: number;
  finishing: number;
  cost: number;
  price: number;
  unitPrice: number;
  marginValue: number;
}

export interface OffsetQuoteRevision {
  rev: number;
  at: string;
  by: string;
  input: OffsetQuoteInput;
  calc: OffsetQuoteCalc;
  reason?: string;
  sentAt?: string;
  sentBy?: string;
}

export interface OffsetQuote {
  id: string;
  number: string;
  conversationId: string;
  customerId: string;
  customerName: string;
  phone: string;
  attendant: string;
  productId: string;
  productName: string;
  status: OffsetQuoteStatus;
  revisions: OffsetQuoteRevision[];
  validUntil: string;
  approval?: { at: string; by: string; rev: number; note: string };
  refusal?: { at: string; by: string; reason: string };
  orderId?: string;
  createdAt: string;
  history: { at: string; by: string; text: string }[];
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
  employees: Employee[];
  payrollImports: PayrollImport[];
  payslips: Payslip[];
  payrollConfig: PayrollConfig;
  sessionCustomerId: string | null;
  adminUserId: string;
  adminLoggedIn: boolean;
  machines: Machine[];
  materials: Material[];
  stockMoves: StockMove[];
  productionOrders: ProductionOrder[];
  opConfig: {
    platePrice: number;
    dieCutPerThousand: number;
    requireMachineAt: 'liberacao' | 'impressao';
    lossTolerancePct: number;
    /** Orçamento Offset: margem sobre o preço de venda. */
    defaultMarginPct: number;
    minMarginPct: number;
    quoteValidityDays: number;
    /** Mensagens ao cliente por status da OP (somente os status listados são comunicados). */
    notifyClient: boolean;
    clientTemplates: Partial<Record<OpStatus, string>>;
  };
  offsetQuotes: OffsetQuote[];
  /** Idempotência: ids de requisições já processadas (evita clique duplicado). */
  processedRequests: string[];
}
