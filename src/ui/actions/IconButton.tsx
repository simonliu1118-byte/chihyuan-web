import type { ReactNode } from "react";
import { Icons } from "./icons";

interface IconButtonProps {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** "table": the small borderless size used inside data rows (26px, 36px on phones). */
  variant?: "default" | "table";
  /** "danger": neutral until hovered, then the danger colour (cancel, remove). */
  tone?: "default" | "danger";
  expanded?: boolean;
  controls?: string;
  /** 滑鼠提示：只寫動作（例「修改」）。省略時依圖示自動帶常用詞，沒有對應才用 label。 */
  tooltip?: string;
}

// 常用圖示的固定說明（UI_COMPONENT_CATALOG「圖示意義固定」）；完整的 label 仍給螢幕閱讀器。
const SHORT_TIPS = new Map<ReactNode, string>([
  [Icons.edit, "修改"], [Icons.remove, "刪除"], [Icons.undo, "撤回"], [Icons.cancel, "取消"], [Icons.history, "操作紀錄"],
  [Icons.add, "新增"], [Icons.print, "列印"], [Icons.camera, "照片"], [Icons.settings, "設定"], [Icons.eye, "查看"], [Icons.retry, "重試"],
  [Icons.disable, "停用"], [Icons.enable, "啟用"], [Icons.triangleUp, "上移"], [Icons.triangleDown, "下移"],
]);
/** Square icon-only action with the same sizing tokens as other compact buttons. */
export function IconButton({ icon, label, onClick, disabled = false, variant = "default", tone = "default", expanded, controls, tooltip }: IconButtonProps) {
  const tip = tooltip ?? SHORT_TIPS.get(icon) ?? label;
  return <button type="button"
    className={"cy-op-button compact cy-icon-button" + (variant === "table" ? " cy-icon-button-table" : "") + (tone === "danger" ? " cy-icon-button-danger" : "")}
    data-tooltip={tip} title={disabled ? tip : undefined} aria-label={label} aria-expanded={expanded} aria-controls={controls} disabled={disabled} onClick={onClick}>
    <span aria-hidden="true">{icon}</span>
  </button>;
}
