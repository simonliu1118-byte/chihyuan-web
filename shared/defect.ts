export type DefectStatusCode = "created" | "processing" | "resolved";

export interface DefectEmployeeRef {
  id: number;
  employeeNo: string | null;
  displayName: string | null;
}

export interface DefectSummary {
  id: number;
  reportedDate: string;
  customerId: number;
  customerNoSnapshot: string | null;
  customerNameSnapshot: string;
  itemId: number;
  itemNoSnapshot: string;
  itemNameSnapshot: string;
  specSnapshot: string | null;
  ownerEmployee: DefectEmployeeRef;
  defectDescription: string;
  handling: string | null;
  statusCode: DefectStatusCode;
  invalidatedAt: string | null;
  invalidatedByEmployeeId: number | null;
  revision: number;
  updatedAt: string;
}

export interface DefectDetail extends DefectSummary {
  createdAt: string;
  createdByEmployeeId: number | null;
}

/** 清單上看到的狀態：已作廢的一律算作廢，不看作廢前的進度。 */
export type DefectListStatus = DefectStatusCode | "voided";

export interface DefectSearchQuery {
  q?: string;
  customerId?: number;
  itemId?: number;
  ownerEmployeeId?: number;
  /** 任一狀態符合即列出，voided＝已作廢；空白＝全部未作廢（includeInvalid 時含作廢）。 */
  statusCodes?: readonly DefectListStatus[];
  includeInvalid?: boolean;
  reportedFrom?: string;
  reportedTo?: string;
  limit?: number;
  cursor?: string;
}

export interface DefectListResult {
  items: readonly DefectSummary[];
  nextCursor: string | null;
  /** 同一組條件（不看狀態）下各狀態的筆數，含作廢；只有第一頁有。 */
  statusCounts?: Partial<Record<DefectListStatus, number>>;
}

export interface DefectProfileInput {
  reportedDate: string;
  customerId: number;
  itemId: number;
  ownerEmployeeId: number;
  defectDescription: string;
  handling?: string | null;
}

export interface CreateDefectRequest extends DefectProfileInput {}

export interface UpdateDefectRequest extends DefectProfileInput {
  expectedRevision: number;
}

export interface DefectTransitionRequest {
  expectedRevision: number;
  reason?: string | null;
}

export interface DeleteDefectRequest {
  expectedRevision: number;
}
