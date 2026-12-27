export type WorkLogStatusCode = "created" | "pending_review" | "reviewed";
export type WorkLogCategoryInputMode = "boolean" | "quantity";

/** 一個工作項目最多可選的平台數。 */
export const MAX_ENTRY_PLATFORMS = 10;

export interface WorkLogCategoryRef {
  id: number;
  code: string;
  name: string;
  inputMode: WorkLogCategoryInputMode;
  unitLabel: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface WorkLogPlatformRef {
  id: number;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  /** #rrggbb，未設定為 null（中性色）。 */
  color: string | null;
}

export interface WorkLogTypeRef {
  id: number;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export interface WorkLogScoringRow {
  id: number;
  workLogCategoryId: number | null;
  customName: string | null;
  scoreValue: string | null;
  description: string | null;
  note: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface WorkLogScoringConfig {
  targetAverageDailyScore: string | null;
  minimumAverageDailyScore: string | null;
  revision: number;
  updatedAt: string;
}

export interface WorkLogPerson {storeId?:number|null; storeName?:string|null; id:number; name:string; enabled:boolean}
export interface WorkLogConfiguration {
  actorId?:number;
  canReview?:boolean;
  scoring?:boolean;
  people?:WorkLogPerson[];
  categories: readonly WorkLogCategoryRef[];
  platforms: readonly WorkLogPlatformRef[];
  /** 日誌類型（設定）；沒有任何啟用項目時日誌固定使用「日誌」。 */
  types: readonly WorkLogTypeRef[];
  scoringRows: readonly WorkLogScoringRow[];
  scoringConfig: WorkLogScoringConfig | null;
}

export interface WorkLogEntryCategory {
  id: number;
  workLogCategoryId: number;
  quantity: string;
  sortOrder: number;
}

export interface WorkLogEntry {
  id: number;
  note?:string|null;
  entryTypeCode: string;
  content: string | null;
  /** 選取的平台（依儲存順序）。 */
  platformIds: readonly number[];
  /** @deprecated 第一個平台（platformIds[0]），只供舊版畫面相容。 */
  platformId: number | null;
  reviewRemark: string | null;
  reviewScore: string | null;
  sortOrder: number;
  categories: readonly WorkLogEntryCategory[];
}

export interface WorkLogSummary {
  scoring?:boolean;
  employeeName?:string;
  id: number;
  logDate: string;
  dateFrom: string;
  dateTo: string;
  workDays: string;
  typeCode: string;
  /** 設定中的類型名稱；不在清單的舊值為 null，畫面顯示原代碼。 */
  typeName?: string | null;
  employeeId: number;
  statusCode: WorkLogStatusCode;
  reviewedBy: number | null;
  reviewedAt: string | null;
  finalScore: string | null;
  averageDailyScore: string | null;
  revision: number;
  updatedAt: string;
}

export interface WorkLogDetail extends WorkLogSummary {
  note?:string|null;
  reviewerName?:string|null;
  employee: { employeeNo: string | null; displayName: string | null };
  reviewRemark: string | null;
  /** 主管退回（僅草稿有值；重新送出即清除，歷程留在異動紀錄）。 */
  returnReason?: string | null;
  returnedAt?: string | null;
  returnedByName?: string | null;
  createdAt: string;
  entries: readonly WorkLogEntry[];
}

export interface WorkLogEntryCategoryInput {
  workLogCategoryId: number;
  quantity: string;
  sortOrder?: number;
}

export interface WorkLogEntryInput {
  note?:string|null;
  entryTypeCode: string;
  content?: string | null;
  platformIds?: readonly number[];
  /** @deprecated 只在沒有 platformIds 時使用（舊版畫面）。 */
  platformId?: number | null;
  sortOrder?: number;
  categories?: readonly WorkLogEntryCategoryInput[];
}

export interface CreateWorkLogRequest {
  note?:string|null;
  logDate: string;
  dateFrom: string;
  dateTo: string;
  workDays: string;
  typeCode: string;
  entries: readonly WorkLogEntryInput[];
}

export interface UpdateWorkLogRequest extends CreateWorkLogRequest {
  expectedRevision: number;
}

export interface WorkLogTransitionRequest {
  expectedRevision: number;
  reason?: string | null;
}

export interface WorkLogEntryReviewInput {
  entryId: number;
  reviewRemark?: string | null;
  reviewScore?: string | null;
}

export interface ReviewWorkLogRequest {
  expectedRevision: number;
  workDays: string;
  reviewRemark?: string | null;
  entries: readonly WorkLogEntryReviewInput[];
}

export interface WorkLogSearchQuery {
  q?: string;
  employeeId?: number;
  /** 清單可複選員工；與 employeeId 同時成立。 */
  employeeIds?: readonly number[];
  /** 任一狀態符合即列出；空白＝全部。 */
  statusCodes?: readonly WorkLogStatusCode[];
  typeCode?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  cursor?: string;
}

export interface WorkLogListResult {
  items: readonly WorkLogSummary[];
  nextCursor: string | null;
  /** Per-status totals for the same filters, on the first page only. */
  statusCounts?: Partial<Record<WorkLogStatusCode, number>>;
}

export interface WorkLogStatisticsQuery {
  storeId?: number | "unassigned";
  employeeId?: number;
  dateFrom?: string;
  dateTo?: string;
}

export interface WorkLogStatisticsPoint {
  employeeName?:string;
  workLogId: number;
  logDate: string;
  workDays: string;
  finalScore: string;
  averageDailyScore: string;
}

export interface WorkLogStatisticsResult {
  reviewedCount: number;
  totalWorkDays: string;
  totalFinalScore: string;
  weightedAverageDailyScore: string | null;
  points: readonly WorkLogStatisticsPoint[];
}
