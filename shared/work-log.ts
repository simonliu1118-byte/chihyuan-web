export type WorkLogStatusCode = "created" | "pending_review" | "reviewed";
export type WorkLogCategoryInputMode = "boolean" | "quantity";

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
  statusCode?: WorkLogStatusCode;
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
