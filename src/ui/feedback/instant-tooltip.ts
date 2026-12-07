import "./instant-tooltip.css";
/**
 * 圖示按鈕的說明（使用者 2026-11-30：滑過去立刻顯示，不要等瀏覽器 title 的 1～2 秒）。
 * 任何元素加 `data-tooltip="說明"` 即可；IconButton、ExpandToggle、ReorderHandle 已自動加上。
 * 一個掛在 body 的固定定位提示框，依元素位置放在上方（空間不夠放下方），左右不超出畫面，
 * 所以不會被表格或捲動區裁掉。觸控裝置不顯示（長按會跟點擊衝突）。
 */
export function installInstantTooltips(doc: Document = document): () => void {
  const tip = doc.createElement("div");
  tip.className = "cy-tooltip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  doc.body.append(tip);
  let current: HTMLElement | null = null;
  const hide = () => { current = null; tip.hidden = true; };
  const show = (el: HTMLElement) => {
    const text = el.dataset.tooltip?.trim();
    if (!text) return hide();
    current = el;
    tip.textContent = text;
    // A detail tip (several lines, e.g. 未到貨已有) wraps; a short action name stays on one line.
    tip.classList.toggle("is-multiline", text.includes("\n"));
    tip.hidden = false;
    const box = el.getBoundingClientRect(), gap = 6, edge = 8;
    const w = tip.offsetWidth, h = tip.offsetHeight, vw = doc.documentElement.clientWidth;
    const left = Math.max(edge, Math.min(box.left + box.width / 2 - w / 2, vw - w - edge));
    const top = box.top - h - gap >= edge ? box.top - h - gap : box.bottom + gap;
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  };
  const target = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tooltip]") : null);
  const over = (event: PointerEvent) => { if (event.pointerType === "touch") return; const el = target(event); if (el && el !== current) show(el); else if (!el && current) hide(); };
  const out = (event: PointerEvent) => { if (current && !(event.relatedTarget instanceof Node && current.contains(event.relatedTarget))) hide(); };
  const focusIn = (event: FocusEvent) => { const el = target(event); if (el && (el as HTMLElement).matches(":focus-visible")) show(el); };
  doc.addEventListener("pointerover", over);
  doc.addEventListener("pointerout", out);
  doc.addEventListener("focusin", focusIn);
  doc.addEventListener("focusout", hide);
  doc.addEventListener("pointerdown", hide);
  doc.addEventListener("keydown", hide);
  doc.defaultView?.addEventListener("scroll", hide, true);
  return () => {
    doc.removeEventListener("pointerover", over); doc.removeEventListener("pointerout", out);
    doc.removeEventListener("focusin", focusIn); doc.removeEventListener("focusout", hide);
    doc.removeEventListener("pointerdown", hide); doc.removeEventListener("keydown", hide);
    doc.defaultView?.removeEventListener("scroll", hide, true); tip.remove();
  };
}
