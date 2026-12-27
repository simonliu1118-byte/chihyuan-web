import "./status-light.css";

export type StatusLightTone = "green" | "blue" | "yellow" | "orange" | "red" | "purple" | "black" | "closed";

/** 狀態燈號：一個色點（closed 是叉）。只有顏色不夠清楚，一定要給狀態名稱，滑鼠移上去與報讀都會唸出來。 */
export function StatusLight({ tone, label }: { tone: StatusLightTone; label: string }) {
  return <span className={`cy-status-light ${tone}`} role="img" aria-label={label} title={label}>{tone === "closed" ? "✕" : null}</span>;
}
