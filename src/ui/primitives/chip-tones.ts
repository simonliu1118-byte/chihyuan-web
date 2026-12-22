/**
 * 自訂顏色膠囊一律刷淡（使用者 2026-12-22）：底色＝該色少量混入卡片底色、邊框混 40%、文字是同色系往黑（深色
 * 主題往白）調到對比至少 4.5:1（深色主題 6:1）。任何自訂色（很淺的黃、近黑）都讀得清楚。
 */
export interface ChipTone { bg: string; border: string; ink: string }

/** 與 app.css 的 --cy-surface（淺／深）相同。 */
export const CHIP_SURFACE = { light: "#ffffff", dark: "#23232f" } as const;

const rgb = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
const hex = (values: number[]) => "#" + values.map(value => Math.round(value).toString(16).padStart(2, "0")).join("");
const mix = (color: string, base: string, share: number) => {
  const other = rgb(base);
  return hex(rgb(color).map((value, i) => value * share + other[i] * (1 - share)));
};
function luminance(color: string): number {
  const [r, g, b] = rgb(color).map(value => {
    const channel = value / 255;
    return channel <= .03928 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}
export function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + .05) / (low + .05);
}

function tone(color: string, surface: string, toward: string, tint: number, target: number): ChipTone {
  const bg = mix(color, surface, tint);
  let share = .8, ink = mix(color, toward, share);
  while (share > 0 && contrast(ink, bg) < target) { share -= .05; ink = mix(color, toward, Math.max(0, share)); }
  // 深色主題的邊框取自文字色，近黑色的膠囊才看得出外框。
  return { bg, border: mix(toward === "#ffffff" ? ink : color, surface, .4), ink };
}

export function chipTones(color: string): { light: ChipTone; dark: ChipTone } {
  return { light: tone(color, CHIP_SURFACE.light, "#000000", .14, 4.6), dark: tone(color, CHIP_SURFACE.dark, "#ffffff", .22, 6) };
}
