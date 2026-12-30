export const CYWEB_MODULES = [
  { code: "CUSTOMERS", route: "customers", label: "客戶" },
  // 銷貨銷退單在客戶資料裡查（使用者 2026-12-29 從 ERP 查詢移過來）；代碼沿用，已給的權限不變。
  { code: "ERP_CUSTOMER_QUERY", route: null, label: "客戶－銷貨銷退單" },
  { code: "ITEMS", route: "items", label: "商品" },
  { code: "ITEMS_COST_MARGIN", route: null, label: "商品－成本及毛利分析" },
  // 商品次級權限（user 2026-12-12）：收到「發現新的品名標籤」鈴鐺通知；需先有商品，關掉商品時一併關閉。
  { code: "ITEMS_NAME_TAG_NOTICE", route: null, label: "商品－品名標籤通知" },
  { code: "DEFECTS", route: "defects", label: "瑕疵" },
  { code: "ORDERS", route: "orders", label: "銷售工單" },
  // 內勤的出貨作業與銷售工單設定（使用者 2026-12-30：獨立權限，再自己開）。
  { code: "ORDERS_SHIPPING", route: null, label: "銷售工單－出貨作業" },
  { code: "OUTSOURCING", route: "outsourcing", label: "委外/代工" },
  { code: "WORKLOGS", route: "worklogs", label: "工作日誌" },
  { code: "ERP_ITEM_QUERY", route: "erp-item-query", label: "ERP 商品查詢" },
  // 財務（使用者 2026-12-29）：一頁三個頁籤，各自的權限。未收款從 ERP 查詢移過來，代碼沿用，已給的權限不變。
  { code: "ERP_RECEIVABLE_QUERY", route: "finance", label: "財務－未收款" },
  { code: "FINANCE_RECEIPT_NOTICE", route: "finance", label: "財務－收款通知" },
  { code: "FINANCE_RECONCILE", route: "finance", label: "財務－對帳" },
  { code: "FINANCE_PAYABLE", route: "finance", label: "財務－應付帳款" },
  // 進貨輔助 (user 2026-10-20): every customer's 銷貨／銷退 per 品號 with 庫存; a category of
  // ERP 查詢 since V0.9.41 (user 2026-10-27).
  { code: "ERP_RESTOCK_ASSIST", route: "ordering", label: "進貨輔助" },
  { code: "ORDERING", route: "ordering", label: "叫貨" },
  // 進貨退貨單在供應商資料裡查（使用者 2026-12-29 從 ERP 查詢移過來）；代碼沿用。
  { code: "ERP_SUPPLIER_QUERY", route: null, label: "供應商－進貨退貨單" },
  // 自訂中國貨採購 (user 2026-11-10): a switch inside a 自訂中國貨 叫貨單, not a page of its own.
  { code: "ORDERING_CN_PURCHASE", route: null, label: "叫貨－中國貨採購" },
  // 門市 (user 2026-10-28): a page of tabs like ERP 查詢; each tab has its own grant.
  { code: "STORE_CUSTOMER_ORDERS", route: "store", label: "門市顧客訂購" },
  { code: "STORE_REPAIRS", route: "store", label: "門市售後維修" },
  { code: "STORE_STOCKTAKE", route: "store", label: "門市庫存盤點" },
  { code: "STORE_MONTHLY_TODOS", route: "store", label: "門市月度待辦" },
  // A permission inside ERP 商品查詢 (標準進價), not a page of its own.
  { code: "ERP_ITEM_COST", route: null, label: "ERP 商品成本" },
  { code: "BOT_CENTER", route: "bot-center", label: "BOT 管理中心" },
  // Tab-specific posting grants; reading notices is a basic CY Web right.
  { code: "ANNOUNCEMENT_PUBLISH", route: null, label: "公司公告－發布管理" },
  { code: "PERSONAL_NOTICE_SEND", route: null, label: "個人通知－發送管理" },
  // 人事法規修改提案（user 2026-12-14）：可確認／退回 AI 提出的法規設定修改。人事本身只有超級管理員，所以無前置權限；超級管理員隱含擁有。
  { code: "HR_LEGAL_CONFIRM", route: null, label: "人事－法規更新確認" },
] as const;

export type CyWebModuleCode = (typeof CYWEB_MODULES)[number]["code"];
export type CyWebModuleRoute = (typeof CYWEB_MODULES)[number]["route"];

export function isCyWebModuleCode(value: unknown): value is CyWebModuleCode {
  return typeof value === "string" && CYWEB_MODULES.some((module) => module.code === value);
}

export function isCyWebModuleRoute(value: unknown): value is CyWebModuleRoute {
  return typeof value === "string" && CYWEB_MODULES.some((module) => module.route === value);
}

/** The grants that open a page; any one of them is enough (e.g. 門市). */
export function moduleCodesForRoute(route: string): CyWebModuleCode[] {
  // 商品總頁以 ITEMS 或 DEFECTS 任一授權進入；舊 #defects 連結仍逐項檢查瑕疵權限。
  if(route==="items")return ["ITEMS","DEFECTS"];
  return CYWEB_MODULES.filter((module) => module.route === route).map((module) => module.code);
}

/**
 * Grants another grant depends on. 進貨輔助 needs only ERP 商品查詢 since 2026-12-29: its totals
 * per 品號 name no customer, and 銷貨銷退單 became a part of 客戶. A grant whose requirements are not all held does not count; saving one
 * without them, or removing a requirement while it is on, is refused.
 */
export const MODULE_REQUIREMENTS: Partial<Record<CyWebModuleCode, readonly CyWebModuleCode[]>> = {
  ERP_RESTOCK_ASSIST: ["ERP_ITEM_QUERY"],
  ERP_CUSTOMER_QUERY: ["CUSTOMERS"],
  ORDERS_SHIPPING: ["ORDERS"],
  ERP_SUPPLIER_QUERY: ["ORDERING"],
  ORDERING_CN_PURCHASE: ["ORDERING"],
  ITEMS_COST_MARGIN: ["ITEMS"],
  ITEMS_NAME_TAG_NOTICE: ["ITEMS"],
};

export function moduleLabel(code: CyWebModuleCode): string {
  return CYWEB_MODULES.find((module) => module.code === code)?.label ?? code;
}

/** The grants that are in effect: each one whose requirements are all held. */
export function effectiveModules<T extends string>(codes: readonly T[]): T[] {
  const held = new Set<string>(codes);
  return codes.filter((code) => (MODULE_REQUIREMENTS[code as CyWebModuleCode] ?? []).every((need) => held.has(need)));
}

/** What a set of grants lacks, as a sentence for the person saving it; null when every requirement is held. */
export function moduleRequirementProblem(codes: Iterable<string>): string | null {
  const held = new Set(codes);
  for (const [code, needs] of Object.entries(MODULE_REQUIREMENTS) as [CyWebModuleCode, readonly CyWebModuleCode[]][]) {
    const missing = needs.filter((need) => !held.has(need));
    if (held.has(code) && missing.length)
      return `「${moduleLabel(code)}」需同時開啟${needs.map((need) => `「${moduleLabel(need)}」`).join("、")}；目前缺少${missing.map((need) => `「${moduleLabel(need)}」`).join("、")}。`;
  }
  return null;
}

/** The grants that need <paramref name="code"/>, e.g. 進貨輔助 for ERP 商品查詢. */
export function modulesRequiring(code: CyWebModuleCode): CyWebModuleCode[] {
  return (Object.entries(MODULE_REQUIREMENTS) as [CyWebModuleCode, readonly CyWebModuleCode[]][])
    .filter(([, needs]) => needs.includes(code)).map(([dependent]) => dependent);
}

/**
 * Turning one grant on for someone who holds <paramref name="held"/>: why it may not be saved (a
 * required grant is missing), or null. Turning one off is always allowed: the grants that need it
 * go off with it (<see cref="modulesDroppedWith"/>; user 2026-10-21).
 */
export function moduleChangeProblem(held: ReadonlySet<string>, code: CyWebModuleCode, enabled: boolean): string | null {
  if (!enabled) return null;
  const needs = MODULE_REQUIREMENTS[code] ?? [];
  const missing = needs.filter((need) => !held.has(need));
  const names = (codes: readonly CyWebModuleCode[]) => codes.map((c) => `「${moduleLabel(c)}」`).join("、");
  return missing.length ? `「${moduleLabel(code)}」需同時開啟${names(needs)}，請先開啟${names(missing)}。` : null;
}

/** The held grants that go off when <paramref name="code"/> goes off (進貨輔助 with ERP 商品查詢). */
export function modulesDroppedWith(held: ReadonlySet<string>, code: CyWebModuleCode): CyWebModuleCode[] {
  return modulesRequiring(code).filter((dependent) => held.has(dependent));
}

/** Why a grant that is off cannot be ticked yet (its required grants are not all on), or null. */
export function moduleLockReason(held: ReadonlySet<string>, code: CyWebModuleCode): string | null {
  const needs = MODULE_REQUIREMENTS[code] ?? [];
  const missing = needs.filter((need) => !held.has(need));
  return held.has(code) || !missing.length ? null : `需先開啟${missing.map((need) => `「${moduleLabel(need)}」`).join("、")}`;
}
