export type ContractorEntityType = "person" | "organization";
export type ContractorBillingMethod = "single" | "monthly";

export interface ContractorContact {
  id: number;
  name: string;
  title: string | null;
  phone: string | null;
  mobile: string | null;
  note: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface ContractorPrice {
  id: number;
  itemId: number;
  itemNo: string;
  itemName: string;
  pricingUnit: string;
  /** 計價單位加換算說明，例如「打（12 個）」；基準單位直接顯示單位。 */
  pricingUnitLabel: string;
  unitPrice: string;
  /** 目前生效日（現行單價的生效日期）。 */
  effectiveDate: string;
  /** 比現行更早的歷史筆數（0 表示沒有歷史）。 */
  olderCount: number;
  /** 已排定、尚未生效的調價筆數。 */
  upcomingCount: number;
  note: string | null;
  revision: number;
  updatedAt: string;
}

export interface ContractorPriceHistoryEntry {
  id: number;
  effectiveDate: string;
  unitPrice: string;
  pricingUnit: string;
  pricingUnitLabel: string;
  note: string | null;
  createdBy: string | null;
  /** 這筆是否為今天生效的現行單價。 */
  isCurrent: boolean;
}

export interface AdjustContractorPriceRequest {
  itemId: number;
  effectiveDate: string;
  unitPrice: string;
  pricingUnit: string;
  note?: string | null;
}

export interface ContractorSummary {
  id: number;
  entityType: ContractorEntityType;
  displayName: string;
  billingMethod: ContractorBillingMethod;
  legalName: string | null;
  taxId: string | null;
  phone: string | null;
  phone2: string | null;
  isActive: boolean;
  revision: number;
  updatedAt: string;
}

export interface ContractorDetail extends ContractorSummary {
  /** 從未被代工單、對帳單、庫存異動使用過，可以刪除。 */
  canDelete: boolean;
  address: string | null;
  note: string | null;
  contacts: readonly ContractorContact[];
  pricing: readonly ContractorPrice[];
  createdAt: string;
}

export interface ContractorContactInput {
  id?: number;
  name: string;
  title?: string | null;
  phone?: string | null;
  mobile?: string | null;
  note?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export interface ContractorProfileInput {
  entityType: ContractorEntityType;
  billingMethod?: ContractorBillingMethod;
  displayName: string;
  legalName?: string | null;
  taxId?: string | null;
  phone?: string | null;
  phone2?: string | null;
  address?: string | null;
  note?: string | null;
  isActive?: boolean;
  contacts?: readonly ContractorContactInput[];
}

export interface CreateContractorRequest extends ContractorProfileInput {}
export interface UpdateContractorRequest extends ContractorProfileInput { expectedRevision: number }

export interface SetContractorPriceRequest {
  itemId: number;
  pricingUnit: string;
  unitPrice: string;
  note?: string | null;
  expectedRevision?: number;
}

export interface ContractorSearchQuery {
  q?: string;
  isActive?: boolean;
  entityType?: ContractorEntityType;
  limit?: number;
  cursor?: string;
}

export interface ContractorListResult {
  items: readonly ContractorSummary[];
  nextCursor: string | null;
}

export interface BomComponent {
  id: number;
  itemId: number;
  itemNo: string;
  itemName: string;
  quantity: string;
  unit: string;
  sortOrder: number;
}

export interface BomSummary {
  id: number;
  /** 自動等於成品品號，畫面不顯示。 */
  recipeRef: string;
  finishedItemId: number;
  finishedItemNo: string;
  finishedItemName: string;
  outputQuantity: string;
  outputUnit: string;
  isActive: boolean;
  revision: number;
  updatedAt: string;
}

export interface BomDetail extends BomSummary {
  /** 從未被代工單、入庫使用過，可以刪除。 */
  canDelete: boolean;
  components: readonly BomComponent[];
  createdAt: string;
}

export interface BomComponentInput {
  itemId: number;
  quantity: string;
  unit: string;
  sortOrder?: number;
}

export interface CreateBomRequest {
  /** 已不使用，伺服器一律以成品品號為代號。 */
  recipeRef?: string;
  finishedItemId: number;
  outputQuantity: string;
  outputUnit: string;
  isActive?: boolean;
  components: readonly BomComponentInput[];
}

export interface UpdateBomRequest extends CreateBomRequest {
  expectedRevision: number;
}

export interface BomSearchQuery {
  q?: string;
  finishedItemId?: number;
  isActive?: boolean;
  limit?: number;
  cursor?: string;
}

export interface BomListResult {
  items: readonly BomSummary[];
  nextCursor: string | null;
}

export type OutsourcingStatusCode =
  | "pending_outbound"
  | "outbound"
  | "received"
  | "priced"
  | "paid"
  | "voided";

export interface OutsourcingPart {
  id: number;
  bomRecipeId: number | null;
  finishedItemId: number | null;
  finishedItemNoSnapshot: string | null;
  finishedItemNameSnapshot: string | null;
  finishedSpecSnapshot: string | null;
  componentItemId: number;
  componentItemNoSnapshot: string;
  componentItemNameSnapshot: string;
  componentSpecSnapshot: string | null;
  quantity: string;
  unitSnapshot: string;
  note: string | null;
  sortOrder: number;
}

export interface OutsourcingReceiptItem {
  id: number;
  itemId: number;
  bomRecipeId: number | null;
  itemNoSnapshot: string;
  itemNameSnapshot: string;
  specSnapshot: string | null;
  quantity: string;
  unitSnapshot: string;
  note: string | null;
  sortOrder: number;
}

export interface OutsourcingReceipt {
  id: number;
  receivedDate: string;
  operatorEmployeeId: number;
  createdAt: string;
  items: readonly OutsourcingReceiptItem[];
}

export interface OutsourcingPricingItem {
  id: number;
  itemId: number;
  itemNoSnapshot: string;
  itemNameSnapshot: string;
  unitSnapshot: string;
  quantity: string;
  unitPrice: string;
  subtotal: string;
  note: string | null;
  sortOrder: number;
}

export interface OutsourcingPricing {
  id: number;
  pricedDate: string;
  operatorEmployeeId: number;
  totalAmount: string;
  revision: number;
  createdAt: string;
  items: readonly OutsourcingPricingItem[];
}

export interface OutsourcingSummary {
  id: number;
  outsourcingRef: string;
  statusCode: OutsourcingStatusCode;
  contractorId: number;
  contractorNameSnapshot: string;
  orderDate: string;
  outboundDate: string | null;
  paidAt: string | null;
  voidedAt: string | null;
  operatorEmployeeId: number;
  revision: number;
  updatedAt: string;
}

export interface OutsourcingDetail extends OutsourcingSummary {
  createdAt: string;
  parts: readonly OutsourcingPart[];
  receipt: OutsourcingReceipt | null;
  pricing: OutsourcingPricing | null;
}

export interface OutsourcingPartInput {
  bomRecipeId?: number | null;
  finishedItemId?: number | null;
  componentItemId: number;
  quantity: string;
  unit: string;
  note?: string | null;
  sortOrder?: number;
}

export interface CreateOutsourcingRequest {
  contractorId: number;
  operatorEmployeeId: number;
  orderDate: string;
  parts: readonly OutsourcingPartInput[];
}

export interface UpdateOutsourcingRequest extends CreateOutsourcingRequest {
  expectedRevision: number;
}

export interface OutsourcingTransitionRequest {
  expectedRevision: number;
  effectiveDate?: string | null;
  reason?: string | null;
}

export interface ReceiveOutsourcingItemInput {
  itemId: number;
  bomRecipeId?: number | null;
  quantity: string;
  unit: string;
  note?: string | null;
  sortOrder?: number;
}

export interface ReceiveOutsourcingRequest {
  expectedRevision: number;
  receivedDate: string;
  operatorEmployeeId: number;
  items: readonly ReceiveOutsourcingItemInput[];
}

export interface PriceOutsourcingRequest {
  expectedRevision: number;
  pricedDate: string;
  operatorEmployeeId: number;
}

export interface OutsourcingSearchQuery {
  q?: string;
  statusCode?: OutsourcingStatusCode;
  contractorId?: number;
  orderDateFrom?: string;
  orderDateTo?: string;
  limit?: number;
  cursor?: string;
}

export interface OutsourcingListResult {
  items: readonly OutsourcingSummary[];
  nextCursor: string | null;
  /** Per-status totals for the same filters, on the first page only. */
  statusCounts?: Partial<Record<OutsourcingStatusCode, number>>;
}

export interface ContractorStockBalance {
  contractorId: number;
  itemId: number;
  itemNo: string;
  itemName: string;
  quantity: string;
}
