/**
 * WO-0.18.0 contractor-held stock. Quantities are scaled4 integers.
 * The ledger owns the balance; the latest non-cancelled issue owns the
 * denominator. Consumption, returns, adjustments and receipt reversals
 * never reset the denominator.
 */
export interface StockGaugeMovement {
  id: number;
  type: "issue" | "consumption" | "return" | "adjust" | "reversal";
  quantityDelta: number;
  reversalOfMovementId?: number | null;
}

export interface StockGaugeValue {
  balance: number;
  baseline: number;
  percentage: number | null;
  tone: "green" | "yellow" | "red";
}

export function stockGaugeFromMovements(movements: readonly StockGaugeMovement[]): StockGaugeValue {
  const reversed = new Set(movements.map(m => m.reversalOfMovementId).filter((id): id is number => id != null));
  let balance = 0;
  let baseline = 0;
  for (const movement of [...movements].sort((a,b) => a.id-b.id)) {
    // Reverse-issued rows are excluded from the historical baseline as if
    // their original issue had never happened; the reversal still cancels
    // the current balance in the authoritative ledger.
    if (movement.type === "issue" && reversed.has(movement.id)) continue;
    if (movement.type === "reversal" && movement.reversalOfMovementId != null) {
      const original = movements.find(x => x.id === movement.reversalOfMovementId);
      if (original?.type === "issue") continue;
    }
    balance += movement.quantityDelta;
    if (movement.type === "issue") baseline = balance;
  }
  const percentage = balance < 0 ? null : baseline > 0
    ? Math.min(100, Math.floor(balance * 100 / baseline + 0.5)) : null;
  return {
    balance, baseline, percentage,
    tone: balance < 0 || percentage === null || percentage < 20
      ? "red" : percentage < 50 ? "yellow" : "green",
  };
}

/** All operands use base-unit scaled4, and the returned capacity is whole units. */
export function productionCapacity(
  components: readonly { balance: number; requiredPerFinishedUnit: number }[],
): number | null {
  if (!components.length) return null;
  if (components.some(c => c.balance <= 0 || c.requiredPerFinishedUnit <= 0)) return 0;
  return Math.min(...components.map(c => Math.floor(c.balance / c.requiredPerFinishedUnit)));
}

/** quantity / 10,000 x unitPrice / 10,000 -> integer cents, HALF_UP. */
export function roundedLineMoney2(quantityScaled4: number, unitPriceScaled4: number): number {
  if (!Number.isSafeInteger(quantityScaled4) || !Number.isSafeInteger(unitPriceScaled4)
      || quantityScaled4 < 0 || unitPriceScaled4 < 0) throw new Error("INVALID_OUTSOURCING_MONEY");
  const product = BigInt(quantityScaled4) * BigInt(unitPriceScaled4);
  const cents = (product + 500_000n) / 1_000_000n;
  const value = Number(cents);
  if (!Number.isSafeInteger(value)) throw new Error("OUTSOURCING_MONEY_OVERFLOW");
  return value;
}

/** Statement total rounds a sum of cents to whole TWD. */
export function roundedStatementMoney2(linesAndAdjustmentsInCents: readonly number[]): number {
  const cents = linesAndAdjustmentsInCents.reduce((s, v) => s + v, 0);
  if (!Number.isSafeInteger(cents)) throw new Error("OUTSOURCING_MONEY_OVERFLOW");
  return Math.round(cents / 100) * 100;
}

export function outsourcingProgress(planned: number, delivered: number): number {
  if (planned <= 0) return 0;
  return Math.max(0, Math.min(100, Math.floor(delivered * 100 / planned + 0.5)));
}

export type OutsourcingLifecycleStatus =
  "pending_issue" | "in_production" | "pending_stock_in" | "reworking" | "delivered" | "closed";

export interface LifecycleProduct {
  planned: number;
  /** 已入庫（合格＋接收扣款），與 planned 同單位。 */
  delivered: number;
  /** 退回重做、尚未重做回收的數量。 */
  reworking?: number;
  /** 收回驗收後可入庫、尚未入庫的數量。 */
  pendingStockIn?: number;
}

/**
 * 代工單的所有狀態旗標（篩選可各自命中）。已結案只有 closed。
 * 待發料＝沒有有效發料；生產中＝已發料且尚未全部入庫；待入庫／重做中＝任一成品有對應數量；已交齊＝每個成品已入庫 ≥ 預計。
 */
export function outsourcingFlags(
  closedAt: string | null,
  effectiveIssueCount: number,
  products: readonly LifecycleProduct[],
): OutsourcingLifecycleStatus[] {
  if (closedAt) return ["closed"];
  const flags: OutsourcingLifecycleStatus[] = [];
  if (effectiveIssueCount === 0) flags.push("pending_issue");
  const delivered = products.length > 0 && products.every(p => p.delivered >= p.planned);
  if (delivered) flags.push("delivered");
  else if (effectiveIssueCount > 0) flags.push("in_production");
  if (products.some(p => (p.reworking ?? 0) > 0)) flags.push("reworking");
  if (products.some(p => (p.pendingStockIn ?? 0) > 0)) flags.push("pending_stock_in");
  return flags;
}

/** 清單只顯示一個標籤：已結案／待發料／已交齊 優先，其次 重做中 > 待入庫 > 生產中。 */
export function outsourcingLifecycle(
  closedAt: string | null,
  effectiveIssueCount: number,
  products: readonly LifecycleProduct[],
): OutsourcingLifecycleStatus {
  const flags = outsourcingFlags(closedAt, effectiveIssueCount, products);
  for (const code of ["closed", "pending_issue", "delivered", "reworking", "pending_stock_in", "in_production"] as const)
    if (flags.includes(code)) return code;
  return "in_production";
}

export type DeductionMode = "per_unit" | "percent" | "lump";

/** money2（分）四捨五入到整數元，仍以分表示。 */
export function roundCentsToYuan(cents: number): number {
  return Math.round(cents / 100) * 100;
}

/**
 * 一張入庫單負擔的扣款金額（money2，整數元，不為負）。
 * - per_unit：扣款數量 × 每件金額（value＝每件金額 money2）。
 * - percent：扣款數量（計價單位）× 單價 × (1 − value%)；value 為 0–100 的整數，80 表示只付單價的 80%。
 * - lump：整批總額 value（money2）依本次入庫的扣款數量占比分攤；最後一次入庫補足尾差。
 * 數量皆為 scaled4，單價為 scaled4（元），金額為 money2（分）。
 */
export function deductionAmountCents(input: {
  mode: DeductionMode;
  value: number;
  /** 本次入庫的扣款數量（與驗收列同單位）。 */
  deductedQty: number;
  /** 同一數量換算成計價單位（percent 用）。 */
  deductedPricingQty?: number;
  unitPrice?: number | null;
  /** 驗收列的扣款總數量，以及先前有效入庫已承接的扣款數量與扣款金額（lump 用）。 */
  totalDeductedQty?: number;
  stockedDeductedQty?: number;
  allocatedCents?: number;
}): number {
  const { mode, value, deductedQty } = input;
  if (!(deductedQty > 0) || value < 0) return 0;
  if (mode === "per_unit") {
    return Number((BigInt(deductedQty) * BigInt(value) + 500_000n) / 1_000_000n) * 100;
  }
  if (mode === "percent") {
    if (value > 100 || input.unitPrice == null) return 0;
    const base = roundedLineMoney2(input.deductedPricingQty ?? deductedQty, input.unitPrice);
    return Number((BigInt(base) * BigInt(100 - value) + 5_000n) / 10_000n) * 100;
  }
  const total = input.totalDeductedQty ?? deductedQty;
  const given = input.allocatedCents ?? 0;
  const remaining = Math.max(0, value - given);
  if (total <= 0 || (input.stockedDeductedQty ?? 0) + deductedQty >= total) return remaining;
  const share = Number((BigInt(value) * BigInt(deductedQty) + BigInt(50) * BigInt(total)) / (BigInt(100) * BigInt(total))) * 100;
  return Math.min(share, remaining);
}
