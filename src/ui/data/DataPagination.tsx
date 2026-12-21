import { Stepper } from "../actions/Stepper";

export interface DataPaginationProps {
  label?: string;
  canPrevious: boolean;
  canNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}

/** 分頁：‹ 第 2／5 頁 › 切換膠囊（V0.34.5，使用者 2026-12-21），不用兩顆有框的「上一頁／下一頁」。 */
export function DataPagination({ label, canPrevious, canNext, onPrevious, onNext }: DataPaginationProps) {
  return (
    <div className="cy-data-pagination">
      <Stepper label="資料分頁" previousLabel="上一頁" nextLabel="下一頁" previousDisabled={!canPrevious} nextDisabled={!canNext} onPrevious={onPrevious} onNext={onNext}>
        <span className="cy-data-pagination-label">{label ?? "分頁"}</span>
      </Stepper>
    </div>
  );
}
