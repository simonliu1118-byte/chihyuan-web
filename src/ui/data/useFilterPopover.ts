import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** 清單篩選的浮動視窗：貼在按鈕下方，按外面、Esc 或改變視窗大小就關閉；超出右邊時往左推。 */
export function useFilterPopover() {
  const [box, setBox] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const open = box !== null;
  useEffect(() => {
    if (!open) return;
    const close = () => setBox(null), width = window.innerWidth;
    // 手機跳出鍵盤只會改變高度，不關閉。
    const resized = () => { if (window.innerWidth !== width) close(); };
    const outside = (event: PointerEvent) => { const at = event.target as Node; if (!panel.current?.contains(at) && !button.current?.contains(at)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key !== "Escape" || panel.current?.querySelector(".cy-date-calendar")) return; event.stopPropagation(); event.preventDefault(); close(); button.current?.focus(); };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape, true); window.addEventListener("resize", resized);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true); window.removeEventListener("resize", resized); };
  }, [open]);
  // 開啟後把鍵盤焦點移進清單，並把超出右邊的部分往左推。
  useLayoutEffect(() => {
    const node = panel.current;
    if (!open || !node) return;
    const over = node.getBoundingClientRect().right - (document.documentElement.clientWidth - 8);
    if (over > 0) node.style.left = Math.max(8, box.left - over) + "px";
    node.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, [open]);
  // 勾選後清單變短、按鈕位置有變時，視窗跟著按鈕上下移動。
  useLayoutEffect(() => {
    if (!box || !button.current) return;
    const top = button.current.getBoundingClientRect().bottom + 4;
    if (Math.abs(top - box.top) > 1) setBox({ ...box, top, maxHeight: Math.max(200, window.innerHeight - top - 12) });
  });
  const toggle = () => {
    if (open || !button.current) { setBox(null); return; }
    const at = button.current.getBoundingClientRect(), top = at.bottom + 4;
    setBox({ left: at.left, top, maxHeight: Math.max(200, window.innerHeight - top - 12) });
  };
  return { box, open, button, panel, toggle };
}
