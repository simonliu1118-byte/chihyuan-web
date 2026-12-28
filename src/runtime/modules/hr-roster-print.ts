// A4 landscape has 200 mm of usable height with 5 mm top and bottom margins.
// Keep a small allowance for collapsed borders and browser page rounding.
const printableHeight = Math.floor(197 * 96 / 25.4);
const MAX_BLANK_ROWS = 20;
/** 注意事項 is printed at the on-screen size so its lines break where they do on screen; a wider font may go down to 13px. */
const RULES_SIZE = 14, RULES_MIN_SIZE = 13;

/** 只有還沒確認的班表標「預覽」；已確認、已月結都不加字（使用者 2026-12-28）。 */
export const rosterPrintTitle = (storeName: string, month: string, draft: boolean) =>
  `${storeName} ${month.slice(0, 4)}年${Number(month.slice(5))}月 班表${draft ? "（預覽）" : ""}`;

/**
 * Builds the one-page A4 copy of the roster. Staff rows keep a normal height; any height left on the
 * page is filled with empty grid rows (for handwritten additions) above 每日門市人力, and the 備註／注意事項
 * block keeps only the height its text needs.
 */
export function createRosterPrintSheet(title: HTMLHeadingElement, source: HTMLTableElement): HTMLElement {
  const sheet = document.createElement("section");
  sheet.className = "hr-roster-print-sheet";
  const table = source.cloneNode(true) as HTMLTableElement;
  const printTitle = title.cloneNode(true) as HTMLHeadingElement;
  printTitle.classList.remove("cy-visually-hidden");
  table.querySelectorAll(".no-print, button, input, textarea").forEach(control => control.remove());
  sheet.append(printTitle, table);
  document.body.append(sheet);

  const dayHeads = [...(table.tHead?.rows[1]?.cells ?? [])];
  const dayWidth = dayHeads[0]?.getBoundingClientRect().width ?? 0;
  const employees = [...table.querySelectorAll<HTMLTableRowElement>(".hr-roster-employee")];
  const rowHeight = Math.ceil(Math.max(dayWidth, ...employees.map(row => row.getBoundingClientRect().height)));
  table.style.setProperty("--hr-roster-print-row", `${rowHeight}px`);

  // Shift times (早／晚／週日 …) must not be cut in two, so the longest line decides the size.
  const rules = table.querySelector<HTMLElement>(".hr-roster-rules");
  if (rules && rules.clientWidth > 0) {
    rules.style.whiteSpace = "pre";
    const size = RULES_SIZE * Math.min(1, (rules.clientWidth - 2) / rules.scrollWidth);
    rules.style.whiteSpace = "";
    sheet.style.setProperty("--hr-roster-print-rules", `${Math.max(RULES_MIN_SIZE, Math.floor(size * 10) / 10)}px`);
  }

  let height = Math.ceil(sheet.getBoundingClientRect().height);
  let density = 1;
  for (let attempt = 0; attempt < 4 && height > printableHeight; attempt += 1) {
    density *= (printableHeight - 2) / height;
    sheet.style.setProperty("--hr-roster-print-density", String(density));
    height = Math.ceil(sheet.getBoundingClientRect().height);
  }

  const staffing = table.querySelector<HTMLTableRowElement>(".hr-staffing");
  if (staffing && rowHeight > 0 && height < printableHeight) {
    const blank = () => {
      const row = document.createElement("tr");
      row.className = "hr-roster-blank";
      row.append(document.createElement("td"), document.createElement("th"));
      for (const head of dayHeads) {
        const cell = document.createElement("td");
        cell.className = head.className;
        row.append(cell);
      }
      const note = document.createElement("td");
      note.className = "hr-person-note";
      row.append(note);
      return row;
    };
    for (let count = 0; count < MAX_BLANK_ROWS; count += 1) {
      const row = blank();
      staffing.before(row);
      const next = Math.ceil(sheet.getBoundingClientRect().height);
      if (next > printableHeight) { row.remove(); break; }
      height = next;
    }
  }
  if (height > printableHeight) sheet.style.zoom = String(printableHeight / height);
  return sheet;
}
