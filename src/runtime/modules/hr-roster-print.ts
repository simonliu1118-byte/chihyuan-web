// A4 landscape has 200 mm of usable height with 5 mm top and bottom margins.
// Keep a small allowance for collapsed borders and browser page rounding.
const printableHeight = Math.floor(197 * 96 / 25.4);

export function createRosterPrintSheet(title: HTMLHeadingElement, source: HTMLTableElement): HTMLElement {
  const sheet = document.createElement("section");
  sheet.className = "hr-roster-print-sheet";
  const table = source.cloneNode(true) as HTMLTableElement;
  const printTitle = title.cloneNode(true) as HTMLHeadingElement;
  printTitle.classList.remove("cy-visually-hidden");
  table.querySelectorAll(".no-print, button, input").forEach(control => control.remove());
  sheet.append(printTitle, table);
  document.body.append(sheet);

  const dayWidth = table.tHead?.rows[1]?.cells[0]?.getBoundingClientRect().width ?? 0;
  const employees = [...table.querySelectorAll<HTMLTableRowElement>(".hr-roster-employee")];
  const rowHeight = Math.ceil(Math.max(dayWidth, ...employees.map(row => row.getBoundingClientRect().height)));
  table.style.setProperty("--hr-roster-print-row", `${rowHeight}px`);

  const notes = table.querySelector<HTMLTableRowElement>(".hr-roster-notes");
  const attention = table.querySelector<HTMLTableRowElement>(".hr-roster-attention");
  const notesCell = notes?.cells[1];
  if (notesCell) {
    for (const row of employees) {
      const note = row.querySelector<HTMLElement>(".hr-person-note-content");
      const text = note?.querySelector<HTMLElement>(".print-only");
      if (!note || !text?.textContent || note.scrollHeight <= note.clientHeight) continue;
      const continuation = document.createElement("div");
      continuation.className = "hr-person-note-continuation";
      continuation.textContent = `${row.querySelector('th[scope="row"]')?.textContent}：${text.textContent}`;
      notesCell.append(continuation);
      text.textContent = "見下方備註";
    }
  }

  let height = Math.ceil(sheet.getBoundingClientRect().height);
  let density = 1;
  for (let attempt = 0; attempt < 4 && height > printableHeight; attempt += 1) {
    density *= (printableHeight - 2) / height;
    sheet.style.setProperty("--hr-roster-print-density", String(density));
    height = Math.ceil(sheet.getBoundingClientRect().height);
  }
  const spare = printableHeight - height;
  if (spare > 0 && notes && attention) {
    const notesExtra = Math.floor(spare / 2);
    const notesHeight = notes.getBoundingClientRect().height;
    const attentionHeight = attention.getBoundingClientRect().height;
    notes.style.height = `${notesHeight + notesExtra}px`;
    attention.style.height = `${attentionHeight + spare - notesExtra}px`;
  } else if (spare < 0) {
    sheet.style.zoom = String(printableHeight / height);
  }
  return sheet;
}
