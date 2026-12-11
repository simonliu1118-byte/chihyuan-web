// A4 landscape has 200 mm of usable height with 5 mm top and bottom margins.
// Keep a small allowance for collapsed borders and browser page rounding.
const printableHeight = Math.floor(197 * 96 / 25.4);
const MAX_BLANK_ROWS = 20;

/** 月結後印「最終版」供員工簽名；尚未月結只是「預覽」。 */
export const rosterPrintTitle = (storeName: string, month: string, closed: boolean) =>
  `${storeName} ${month.slice(0, 4)}年${Number(month.slice(5))}月 班表（${closed ? "最終版" : "預覽"}）`;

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
      // 列印版以簽名欄取代備註欄（版面放不下兩欄），空白列的最後兩格對應這兩欄。
      const note = document.createElement("td");
      note.className = "hr-person-note";
      const sign = document.createElement("td");
      sign.className = "hr-print-sign";
      row.append(note, sign);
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
