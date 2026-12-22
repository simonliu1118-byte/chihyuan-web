import type { CSSProperties, PropsWithChildren } from "react";

type StatusTone = "neutral" | "success" | "warning" | "danger" | "info";

export interface StatusChipProps {
  tone?: StatusTone;
  className?: string;
  /** 設定指定的 #rrggbb 底色（覆蓋 tone）；文字自動用白或深色。 */
  color?: string | null;
}

/** 白字對比達 4:1 用白字，否則用深色字。 */
export function chipInk(color: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(color.slice(at, at + 2), 16) / 255;
    return value <= .03928 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  return 1.05 / (.2126 * r + .7152 * g + .0722 * b + .05) >= 4 ? "#fff" : "#111";
}

export function StatusChip({
  children,
  tone = "neutral",
  className = "",
  color,
}: PropsWithChildren<StatusChipProps>) {
  return (
    <span className={["cy-status-chip", `cy-status-chip-${tone}`, color ? "cy-status-chip-color" : "", className].filter(Boolean).join(" ")}
      style={color ? { "--cy-chip-color": color, "--cy-chip-ink": chipInk(color) } as CSSProperties : undefined}>
      {children}
    </span>
  );
}
