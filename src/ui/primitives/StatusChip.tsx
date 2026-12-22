import type { CSSProperties, PropsWithChildren } from "react";
import { chipTones } from "./chip-tones";

type StatusTone = "neutral" | "success" | "warning" | "danger" | "info";

export interface StatusChipProps {
  tone?: StatusTone;
  className?: string;
  /** 設定指定的 #rrggbb（覆蓋 tone）；一律刷淡顯示，見 chip-tones.ts。 */
  color?: string | null;
}

/** 淺／深兩組都帶上，由 app.css 依主題挑。 */
function chipStyle(color: string): CSSProperties {
  const { light, dark } = chipTones(color);
  return { "--cy-chip-bg": light.bg, "--cy-chip-border": light.border, "--cy-chip-ink": light.ink,
    "--cy-chip-bg-dark": dark.bg, "--cy-chip-border-dark": dark.border, "--cy-chip-ink-dark": dark.ink } as CSSProperties;
}

export function StatusChip({
  children,
  tone = "neutral",
  className = "",
  color,
}: PropsWithChildren<StatusChipProps>) {
  return (
    <span className={["cy-status-chip", `cy-status-chip-${tone}`, color ? "cy-status-chip-color" : "", className].filter(Boolean).join(" ")}
      style={color ? chipStyle(color) : undefined}>
      {children}
    </span>
  );
}
