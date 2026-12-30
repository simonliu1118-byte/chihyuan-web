import { useEffect, useState, type CSSProperties } from "react";
import { formatWork, salesOrderProgress, SALES_ORDER_STEPS, SALES_ORDER_STATUS_LABELS, statusColor, type SalesOrderStage, type SalesOrderStatus, type SalesOrderSummary, type WorkClock } from "../../../../shared/sales-work-order";
import { StatusChip } from "../../../ui/primitives/StatusChip";

/** 畫面上的時間每半分鐘重算一次；不向後端要資料。 */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(timer); }, []);
  return now;
}
export const OrderStatusChip = ({ status }: { status: SalesOrderStatus }) => <StatusChip color={statusColor(status)}>{SALES_ORDER_STATUS_LABELS[status]}</StatusChip>;
const taipei = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", hourCycle: "h23", ...options });
const time = taipei({ hour: "2-digit", minute: "2-digit" }), stamp = taipei({ year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
export const clockTime = (at: string) => time.format(new Date(at));
export const dateTime = (at: string) => stamp.format(new Date(at));

/** 六步固定顏色，做過的保留顏色；超時只把時間加粗標紅。 */
export function OrderProgress({ stages, clock, now }: { stages: readonly SalesOrderStage[]; clock: WorkClock; now: number }) {
  const progress = salesOrderProgress(stages, clock, now);
  return <ol className="cy-progress" aria-label="工單進度">
    {SALES_ORDER_STEPS.map((step, index) => {
      const minutes = progress.minutes[index], state = !progress.done && index === progress.step ? "current" : index <= progress.step ? "done" : "todo";
      return <li key={step.key} data-state={state} aria-current={state === "current" ? "step" : undefined} style={{ "--cy-step": step.color } as CSSProperties}>{step.label}
        <small className={progress.late[index] ? "is-late" : undefined}>{index === 0 ? clockTime(stages[0]!.at) : minutes === null || minutes === undefined || state === "todo" ? "" : formatWork(minutes, clock)}</small></li>;
    })}
    <li data-state="total">{progress.done ? "總時間" : "已經過"}<small>{formatWork(progress.total, clock)}</small></li>
  </ol>;
}
/** 目前這一步等了多久。 */
export function OrderWait({ order, clock, now }: { order: Pick<SalesOrderSummary, "stages">; clock: WorkClock; now: number }) {
  const { minutes, late, step } = salesOrderProgress(order.stages, clock, now), text = formatWork(minutes[step] ?? 0, clock);
  return late[step] ? <strong className="cy-late">{text}</strong> : <>{text}</>;
}
