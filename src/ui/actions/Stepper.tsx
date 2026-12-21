import type { ReactNode } from "react";
import "./stepper.css";

/** Left/right chevrons shared by the stepper pill and the month picker. */
export const StepperChevron = ({ dir }: { dir: "left" | "right" }) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={dir === "left" ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} /></svg>;

/**
 * 切換膠囊：‹ 目前位置 ›（例：‹ 第 4／5 則 ›）。上一個／下一個＋目前第幾個的地方一律用這個，
 * 不用兩顆獨立的方框按鈕（使用者 2026-12-21）。月份選擇器用同一組樣式。
 */
export function Stepper({ label, previousLabel, nextLabel, onPrevious, onNext, previousDisabled = false, nextDisabled = false, children, className = "" }: {
  label: string; previousLabel: string; nextLabel: string; onPrevious: () => void; onNext: () => void;
  previousDisabled?: boolean; nextDisabled?: boolean; children: ReactNode; className?: string;
}) {
  return <span className={"cy-stepper" + (className ? " " + className : "")} role="group" aria-label={label}>
    <button type="button" className="cy-stepper-arrow" aria-label={previousLabel} data-tooltip={previousLabel} disabled={previousDisabled} onClick={onPrevious}><StepperChevron dir="left" /></button>
    <span className="cy-stepper-value">{children}</span>
    <button type="button" className="cy-stepper-arrow" aria-label={nextLabel} data-tooltip={nextLabel} disabled={nextDisabled} onClick={onNext}><StepperChevron dir="right" /></button>
  </span>;
}
