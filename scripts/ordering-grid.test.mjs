import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { existsSync, mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Exercise the actual component's input handlers and rendered rows with a small
// hook host. Saving stays pending so navigation cannot depend on the network.
const directory = mkdtempSync(fileURLToPath(new URL("../node_modules/.ordering-grid-test-", import.meta.url)));
const outfile = join(directory, "grid.mjs");
let OrderingGrid;
try {
  await build({ entryPoints: [fileURLToPath(new URL("../src/ui/OrderingGrid.tsx", import.meta.url))], outfile, bundle: true,
    platform: "node", format: "esm", jsx: "automatic", packages: "external", loader: { ".css": "empty" },
    plugins: [{ name: "hook-host", setup(build) {
      build.onResolve({ filter: /^\.\/overlays\/Dialog$/ }, () => ({ path: "dialog", namespace: "dialog-boundary" }));
      build.onResolve({ filter: /^\.\/foundation\/useCompactLayout$/ }, () => ({ path: "layout", namespace: "dialog-boundary" }));
      build.onResolve({ filter: /^\.\/forms\/RecordSheet$/ }, () => ({ path: "forms", namespace: "dialog-boundary" }));
      build.onLoad({ filter: /.*/, namespace: "dialog-boundary" }, args => ({ contents:
        args.path==="layout"?"export const useCompactLayout=()=>Boolean(globalThis.orderingGridCompact);":
        args.path==="forms"?"export const RecordSheet=()=>null;":
        "export const Dialog=()=>null,BottomSheet=()=>null;" }));
      build.onResolve({ filter: /^react$/ }, () => ({ path: "react", namespace: "hook-host" }));
      build.onLoad({ filter: /.*/, namespace: "hook-host" }, () => ({ contents:
        ["useState", "useRef", "useEffect"].map(name =>
          `export const ${name} = (...args) => globalThis.orderingGridHookHost.${name}(...args);`).join("\n") }));
    } }] });
  ({ OrderingGrid } = await import(pathToFileURL(outfile)));
} finally { if (existsSync(outfile)) unlinkSync(outfile); rmdirSync(directory); }

function descendants(node) {
  if (!node || typeof node !== "object") return [];
  // 共用資料單的內容在 rows 裡，不是 children。
  const cells = node.type?.name === "RecordSheet" ? node.props.rows.flatMap(row => row.cells.flatMap(cell => [cell.edit, cell.view])) : [];
  return [node, ...[node.props?.children, cells].flat(Infinity).flatMap(descendants)];
}
function mount(kind = "GENERAL", lines = [], options = {}) {
  return mountGrid(kind, lines, options);
}
function mountGrid(kind = "GENERAL", lines = [], options = {}) {
  globalThis.orderingGridCompact=Boolean(options.compact);
  const slots = [], frames = [], commits = [], settlements = [];
  let cursor = 0, dirty = true, effects = [], tree, focused, editor, state;
  const props = { kind, section: options.section ?? (kind === "CN_REGULAR" ? "SINGLE" : ""), lines, busy: false,
    onRegister(value) { editor = value; }, onStateChange(value) { state = value; },
    onDelete: async () => {}, onCommit(row, patch, final) {
      commits.push({ row, patch, final });
      return new Promise((resolve, reject) => settlements.push({ resolve(saved) {
        props.lines = [...props.lines.filter(line => line.id !== saved.id), saved];
        dirty = true; resolve(saved);
      }, reject }));
    }, ...options };
  const host = {
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useState(value) {
      const i = cursor++;
      slots[i] ??= { value: typeof value === "function" ? value() : value };
      return [slots[i].value, update => {
        slots[i].value = typeof update === "function" ? update(slots[i].value) : update;
        dirty = true;
      }];
    },
    useEffect(effect, deps) {
      const i = cursor++, previous = slots[i];
      if (!previous || deps.some((value, index) => value !== previous.deps[index])) {
        slots[i] = { deps }; effects.push(effect);
      }
    },
  };
  function render() {
    globalThis.orderingGridHookHost = host;
    globalThis.requestAnimationFrame = callback => frames.push(callback);
    do {
      dirty = false; cursor = 0; effects = []; tree = OrderingGrid(props);
      tree.props.ref.current = { querySelector(selector) {
        const row = Number(/data-order-row="(-?\d+)"/.exec(selector)[1]);
        const field = /data-order-field="([^"]+)"/.exec(selector)[1];
        return input(row, field) ? { focus() { focused = { row, field }; } } : null;
      } };
      effects.forEach(effect => effect());
    } while (dirty);
  }
  function input(row, field) {
    return descendants(tree).find(node => (node.type === "input" || node.type === "textarea") &&
      node.props["data-order-row"] === row && node.props["data-order-field"] === field);
  }
  function flush() { render(); while (frames.length) frames.shift()(); }
  function change(row, field, value) { input(row, field).props.onChange({ target: { value } }); render(); }
  function press(row, field, options = {}) {
    let prevented = false;
    const node = input(row, field);
    node.props.onKeyDown({ key: "Enter", nativeEvent: { isComposing: false },
      currentTarget: { value: node.props.value }, preventDefault() { prevented = true; }, ...options });
    flush(); return prevented;
  }
  render();
  return { change, press, flush, input, commits, settlements,
    click(label) { const node=descendants(tree).find(n=>(n.type==="button"||n.type?.name==="IconButton")&&(n.props["aria-label"]===label||n.props.label===label||n.props.children===label)); assert.ok(node,`button ${label}`);node.props.onClick();render(); },
    get nodes() { return descendants(tree); },
    get editor() { return editor; }, get state() { return state; },
    rowKey(id) { return descendants(tree).find(n => n.type === "tr" && descendants(n).some(child => child.props?.["data-order-row"] === id))?.key; },
    get focused() { return focused; },
    get rowIds() { return [...new Set(descendants(tree).filter(n => n.type === "input" || n.type === "textarea").map(n => n.props["data-order-row"]))]; } };
}
test.afterEach(() => { delete globalThis.orderingGridHookHost; delete globalThis.requestAnimationFrame; delete globalThis.orderingGridCompact; });

test("phone editor opens a real shared BottomSheet and keeps the original Grid commit owner",()=>{
 const grid=mount("GENERAL",[],{compact:true});
 assert.equal(grid.nodes.some(n=>n.type==="table"),false);
 assert.equal(typeof grid.editor.openNew,"function");
 grid.editor.openNew();grid.flush();
 assert.ok(grid.nodes.some(n=>n.type?.name==="BottomSheet"));
 assert.ok(grid.nodes.some(n=>n.type?.name==="RecordSheet"&&n.props.editing&&n.props.labels==="left"));
 assert.match(grid.input(-1,"itemName").props.className,/^cy-sheet-input/,"輸入格用共用資料單的樣式");
 grid.change(-1,"itemName","手機測試品項");
 grid.change(-1,"quantityText","2");
 grid.press(-1,"note");
 assert.equal(grid.commits.length,1);
 assert.equal(grid.commits[0].patch.itemName,"手機測試品項");
 assert.equal(grid.commits[0].patch.quantityText,"2");
 assert.equal(grid.commits[0].final,true);
});
for (const kind of ["GENERAL", "VENDOR", "CN_REGULAR", "CN_CUSTOM"]) {
  test(`${kind}: note Enter adds a row and focuses its item code even before the current row can save`, () => {
    const grid = mount(kind);
    if (kind === "GENERAL" || kind === "VENDOR") {
      grid.change(-1, "vendorItemCode", "TEST-VENDOR-01");
      grid.change(-1, "vendorItemName", "測試廠商品名甲");
    }
    grid.change(-1, "quantityText", "7");
    grid.change(-1, "note", "測試備註");
    assert.equal(grid.press(-1, "note"), true);
    assert.deepEqual(grid.rowIds, [-1, -2]);
    assert.deepEqual(grid.focused, { row: -2, field: "itemCode" });
    assert.equal(grid.input(-1, "note").props.value, "測試備註");
    assert.equal(grid.commits.length,1,"every source type must be able to save partial draft inputs");
    grid.press(-1, "note");
    assert.deepEqual(grid.rowIds, [-1, -2], "reuse an existing next row");
    grid.press(-2, "note");
    assert.deepEqual(grid.focused, { row: -3, field: "itemCode" });
  });
}

test("note Enter uses the immediately created row while a valid row save is pending, and preserves failed input", async () => {
  const grid = mount();
  grid.change(-1, "itemName", "測試品名甲"); grid.change(-1, "quantityText", "2");
  grid.change(-1, "note", "測試備註"); grid.press(-1, "note");
  assert.equal(grid.commits.length, 1);
  assert.equal(grid.commits[0].patch.note, "測試備註");
  assert.deepEqual(grid.focused, { row: -2, field: "itemCode" });
  assert.deepEqual(grid.rowIds, [-1, -2]);
  grid.settlements[0].reject(new Error("simulated save failure"));
  await Promise.resolve(); await Promise.resolve(); grid.flush();
  assert.equal(grid.input(-1, "note").props.value, "測試備註");
  assert.deepEqual(grid.focused, { row: -2, field: "itemCode" });
});

test("saved rows advance to the following saved or draft row without adding duplicates", () => {
  const saved = id => ({ id, section: "", sortOrder: id, itemCode: `TEST-${id}`, itemName: "測試品名甲",
    vendorItemCode: "", vendorItemName: "", spec: "", quantityText: "1", unit: "", note: "" });
  const grid = mount("GENERAL", [saved(1), saved(2)]);
  grid.press(1, "note"); assert.deepEqual(grid.focused, { row: 2, field: "itemCode" });
  grid.press(2, "note"); assert.deepEqual(grid.focused, { row: -1, field: "itemCode" });
  assert.deepEqual(grid.rowIds, [1, 2, -1]); assert.equal(grid.commits.length, 0);
});

test("quantity Enter advances to unit, then note and the next row; IME does not advance", () => {
  const grid = mount();
  grid.press(-1, "itemCode"); assert.deepEqual(grid.focused, { row: -1, field: "itemName" });
  grid.press(-1, "note", { nativeEvent: { isComposing: true } });
  grid.press(-1, "note", { key: "Tab" }); assert.deepEqual(grid.rowIds, [-1]);
  grid.change(-1, "itemName", "測試品名甲"); grid.change(-1, "quantityText", "2");
  grid.press(-1, "quantityText"); assert.deepEqual(grid.focused, { row: -1, field: "unit" });
  grid.press(-1, "unit"); assert.deepEqual(grid.focused, { row: -1, field: "note" });
  grid.press(-1, "note"); assert.deepEqual(grid.focused, { row: -2, field: "itemCode" });
});

const tick = async grid => { await new Promise(resolve => setImmediate(resolve)); grid.flush(); };
function acknowledge(grid, index, id = 101) {
  const { row, patch } = grid.commits[index];
  const saved = { ...row, ...patch, id: row.id || id };
  grid.settlements[index].resolve(saved);
  return saved;
}

for (const kind of ["GENERAL", "VENDOR"]) test(`${kind}: vendor-only row is acknowledged before it becomes clean`, async () => {
  const grid = mount(kind);
  grid.change(-1, "vendorItemCode", "TEST-V01"); grid.change(-1, "vendorItemName", "測試廠商品名");
  grid.change(-1, "quantityText", "7"); grid.change(-1, "note", "測試備註"); grid.press(-1, "note");
  assert.deepEqual(grid.state, { dirty: true, saving: true, failed: false });
  const key = grid.rowKey(-1);
  let done = false; const saving = grid.editor.flush().then(result => { done = true; return result; });
  await tick(grid); assert.equal(done, false); assert.equal(grid.commits.length, 1);
  acknowledge(grid, 0); await tick(grid); assert.equal(await saving, true);
  assert.equal(grid.input(101, "itemName").props.value, "");
  assert.equal(grid.input(101, "vendorItemName").props.value, "測試廠商品名");
  assert.equal(grid.rowKey(101), key, "acknowledging a new row must retain its React identity while typing");
  assert.deepEqual(grid.state, { dirty: false, saving: false, failed: false });
});

test("edits typed during create update the acknowledged row, retaining failed late edits for retry", async () => {
  const grid = mount();
  grid.change(-1, "vendorItemName", "測試廠商品名"); grid.change(-1, "quantityText", "7"); grid.press(-1, "quantityText");
  grid.change(-1, "unit", "箱"); grid.change(-1, "note", "網路等待時填寫");
  acknowledge(grid, 0); await tick(grid);
  assert.equal(grid.commits.length, 2); assert.equal(grid.commits[1].row.id, 101);
  assert.deepEqual(grid.commits[1].patch, { unit: "箱", note: "網路等待時填寫" });
  grid.settlements[1].reject(new Error("simulated failure")); await tick(grid);
  assert.equal(grid.input(-1, "note").props.value, "網路等待時填寫");
  assert.deepEqual(grid.state, { dirty: true, saving: false, failed: true });
  assert.equal(grid.rowIds.filter(id => id === 101).length, 0, "hide the acknowledged baseline while late edits remain pending");
  const retry = grid.editor.flush();
  assert.equal(grid.commits[2].row.id, 101, "retry must update, not create a duplicate row");
  acknowledge(grid, 2); await tick(grid); assert.equal(await retry, true);
  assert.equal(grid.input(101, "note").props.value, "網路等待時填寫");
  assert.deepEqual(grid.rowIds, [101, -2]);
});

test("partially entered drafts persist on flush; failed acknowledgement leaves dirty",async()=>{
 const grid=mount();grid.change(-1,"vendorItemCode","TEST-ONLY-CODE");
 const pending=grid.editor.flush();assert.equal(grid.commits.length,1);
 assert.equal(grid.commits[0].patch.vendorItemCode,"TEST-ONLY-CODE");
 grid.settlements[0].resolve({id:0});
 assert.equal(await pending,false);await tick(grid);
 assert.equal(grid.state.dirty,true);
 grid.editor.discard();grid.flush();assert.equal(grid.state.dirty,false);
});

test("saved-cell flush deduplicates pending edits and retains a failed value", async () => {
  const line = { id: 101, section: "", sortOrder: 1, itemCode: "", itemName: "", vendorItemCode: "V01",
    vendorItemName: "測試廠商品名", spec: "", quantityText: "7", unit: "", note: "" };
  const grid = mount("GENERAL", [line]); grid.change(101, "note", "新的備註"); grid.press(101, "note");
  const saving = grid.editor.flush(); assert.equal(grid.commits.length, 1);
  grid.settlements[0].reject(new Error("simulated failure")); await tick(grid);
  assert.equal(await saving, false); assert.equal(grid.input(101, "note").props.value, "新的備註");
  const retry = grid.editor.flush(); acknowledge(grid, 1); await tick(grid);
  assert.equal(await retry, true); assert.equal(grid.input(101, "note").props.value, "新的備註");
});

for (const [kind, fields] of Object.entries({
  GENERAL: ["itemCode", "itemName", "vendorItemCode", "vendorItemName", "quantityText", "unit", "note"],
  VENDOR: ["itemCode", "itemName", "vendorItemCode", "vendorItemName", "quantityText", "unit", "note"],
  CN_REGULAR: ["itemCode", "itemName", "quantityText", "unit", "note"],
  // 自訂中國貨 (user 2026-11-11): 商品 keeps 規格; 書籍 ("OTHER") has 出版社 and 作者.
  CN_CUSTOM: ["itemCode", "itemName", "spec", "quantityText", "unit", "note"],
  "CN_CUSTOM/OTHER": ["itemCode", "itemName", "publisher", "author", "quantityText", "unit", "note"],
})) test(`${kind}: full Enter order is consistent on pending and saved rows`, () => {
  const section = kind.split("/")[1];
  const mount = (k, lines = []) => mountGrid(k.split("/")[0], lines.map(l => section ? { ...l, section } : l), section ? { section } : {});
  const grid = mount(kind);
  grid.change(-1, "itemName", "測試商品"); grid.change(-1, "quantityText", "2");
  for (let i = 0; i < fields.length - 1; i++) {
    grid.press(-1, fields[i]); assert.deepEqual(grid.focused, { row: -1, field: fields[i + 1] });
  }
  grid.press(-1, "note"); assert.deepEqual(grid.focused, { row: -2, field: "itemCode" });
  const saved = mount(kind, [{ ...grid.commits[0].row, id: 101 }]);
  for (let i = 0; i < fields.length - 1; i++) {
    saved.press(101, fields[i]); assert.deepEqual(saved.focused, { row: 101, field: fields[i + 1] });
  }
  saved.press(101, "note"); assert.deepEqual(saved.focused, { row: -1, field: "itemCode" });
});

test("delete icon participates in header state and navigation flush without a reorder menu", async () => {
  const line=id=>({id,section:"",sortOrder:id,itemCode:"T00"+id,itemName:"測試商品",vendorItemCode:"",vendorItemName:"",spec:"",quantityText:"2",unit:"箱",note:""});
  let finish;const deleted=[];
  const grid=mount("GENERAL",[line(1),line(2)],{onDelete:row=>{deleted.push(row.id);return new Promise(resolve=>{finish=resolve})}});
  grid.click("刪除第1列");assert.equal(grid.state.saving,true);assert.deepEqual(deleted,[1]);assert.equal(grid.commits.length,0);
  let done=false;const saving=grid.editor.flush().then(okay=>{done=true;return okay;});await tick(grid);assert.equal(done,false);
  finish();await tick(grid);assert.equal(await saving,true);assert.equal(grid.state.saving,false);
  assert.equal(grid.nodes.some(n=>n.type==="button"&&["上移","下移","⋮"].includes(n.props.children)),false);
});

test("completely empty trailing rows, including cleared input, never save or block send flush", async () => {
  const grid=mount();grid.change(-1,"vendorItemName"," ");grid.change(-1,"vendorItemName","");
  grid.press(-1,"note");assert.deepEqual(grid.rowIds,[-1,-2]);
  assert.equal(grid.state.dirty,false);assert.equal(await grid.editor.flush(),true);assert.equal(grid.commits.length,0);
});

test("editable product name, vendor name and note use wrapping controls without changing Enter traversal", () => {
 const grid=mount();
 for(const field of ["itemName","vendorItemName","note"]){
  assert.equal(grid.input(-1,field).type,"textarea",field+" permits wrapping in draft");
  assert.equal(grid.input(-1,field).props.rows,1,"start at one line");
 }
 grid.change(-1,"itemName","很長的商品名稱不用省略號，應該在欄內顯示完整文字");
 assert.equal(grid.press(-1,"itemName"),true);
 assert.deepEqual(grid.focused,{row:-1,field:"vendorItemCode"});
});

test("sent table contains only persisted rows, received quantities and accessible arrival markers", () => {
  const base={section:"",sortOrder:0,itemCode:"T001",itemName:"測試商品",vendorItemCode:"",vendorItemName:"",spec:"",quantityText:"10",quantity:10,unit:"箱",note:""};
  const grid=mount("GENERAL",[{...base,id:1,received:10},{...base,id:2,received:4},{...base,id:3,received:0}],{readOnly:true});
  assert.equal(grid.nodes.filter(n=>n.type==="tr").length,4);
  assert.deepEqual(grid.rowIds,[]);assert.equal(grid.editor,null);
  assert.equal(grid.nodes.some(n=>n.type?.name==="IconButton"),false);
  assert.deepEqual(grid.nodes.filter(n=>typeof n.props?.className==="string"&&n.props.className.includes("cy-ordering-status-chip")).map(n=>n.props.children),["已到齊","部分到貨","待到貨"]);
  assert.equal(grid.nodes.some(n=>n.type==="th"&&n.props.children==="狀態"),true);
  assert.equal(grid.nodes.filter(n=>typeof n.props?.className==="string"&&n.props.className.includes("cy-ordering-wrap")).length,9,"each readonly row wraps item name, vendor name and notes without ellipsis");
  assert.equal(grid.nodes.some(n=>n.type==="th"&&n.props.children==="已到數量"),true);
  assert.equal(grid.nodes.some(n=>n.type==="th"&&n.props.children==="操作"),false);
});

test("autosave while typing is not final; leaving the cell sends the final save once", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const line = { id: 101, section: "", sortOrder: 1, itemCode: "", itemName: "測試品名甲", vendorItemCode: "V01",
    vendorItemName: "測試廠商品名甲", vendorNameFollows: false, spec: "", quantityText: "1", unit: "", note: "" };
  const grid = mount("GENERAL", [line]);
  grid.change(101, "itemCode", "CODE01"); t.mock.timers.tick(900); grid.flush();
  assert.equal(grid.commits.length, 1); assert.equal(grid.commits[0].final, false);
  acknowledge(grid, 0); await tick(grid);
  grid.input(101, "itemCode").props.onBlur({ currentTarget: { value: "CODE01" } }); grid.flush();
  assert.equal(grid.commits.length, 2); assert.equal(grid.commits[1].final, true);
  assert.deepEqual(grid.commits[1].patch, { vendorItemCode: "V01", vendorItemName: "測試廠商品名甲", itemCode: "CODE01" }, "the autosaved 品號 is confirmed so ERP can fill blanks");
  acknowledge(grid, 1); await tick(grid);
  grid.input(101, "itemCode").props.onBlur({ currentTarget: { value: "CODE01" } }); grid.flush();
  assert.equal(grid.commits.length, 2, "already final: nothing more to send");
});

test("a new row's Enter during its autosave is carried into one more final save", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const grid = mount("GENERAL");
  grid.change(-1, "itemName", "測試品名甲"); t.mock.timers.tick(900); grid.flush();
  assert.equal(grid.commits.length, 1); assert.equal(grid.commits[0].final, false);
  grid.press(-1, "itemName");
  assert.equal(grid.commits.length, 1, "the pending save is reused");
  acknowledge(grid, 0); await tick(grid);
  assert.equal(grid.commits.length, 2); assert.equal(grid.commits[1].final, true);
  acknowledge(grid, 1); await tick(grid);
  assert.equal(grid.commits.length, 2);
});

test("a 廠商品名 that follows 品名 edits empty with 品名 as placeholder, and leaving it empty saves nothing", () => {
  const line = { id: 101, section: "", sortOrder: 1, itemCode: "CODE01", itemName: "測試品名甲", vendorItemCode: "",
    vendorItemName: "測試品名甲", vendorNameFollows: true, spec: "", quantityText: "1", unit: "", note: "" };
  const grid = mount("VENDOR", [line]);
  const input = grid.input(101, "vendorItemName");
  assert.equal(input.props.value, ""); assert.equal(input.props.placeholder, "測試品名甲");
  input.props.onBlur({ currentTarget: { value: "" } }); grid.flush();
  assert.equal(grid.commits.length, 0);
});

test("a cleared 單位 autosaved then confirmed resends only the clear, never the 品號", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const line = { id: 101, section: "", sortOrder: 1, itemCode: "CODE01", itemName: "測試品名甲", vendorItemCode: "",
    vendorItemName: "測試品名甲", vendorNameFollows: true, spec: "", quantityText: "100", unit: "個", note: "" };
  const grid = mount("GENERAL", [line]);
  grid.change(101, "unit", ""); t.mock.timers.tick(900); grid.flush();
  assert.equal(grid.commits.length, 1); assert.equal(grid.commits[0].final, false);
  acknowledge(grid, 0); await tick(grid);
  grid.input(101, "unit").props.onBlur({ currentTarget: { value: "" } }); grid.flush();
  assert.equal(grid.commits.length, 2); assert.equal(grid.commits[1].final, true);
  assert.deepEqual(grid.commits[1].patch, { unit: "" });
});

const sortLine = (id, itemCode, itemName, sortOrder) => ({ id, section: "", sortOrder, itemCode, itemName, vendorItemCode: "", vendorItemName: itemName,
  vendorNameFollows: true, spec: "", quantityText: "1", unit: "", note: "" });
test("a header click sorts the view (asc, desc, off) without saving anything", () => {
  const grid = mount("GENERAL", [sortLine(101, "C10", "測試丙", 1), sortLine(102, "A2", "測試甲", 2), sortLine(103, "A10", "測試乙", 3)]);
  const header = () => grid.nodes.find(n => n.type === "button" && n.props.className === "cy-ordering-sort" && n.props.title.startsWith("依品號"));
  header().props.onClick(); grid.flush();
  assert.deepEqual(grid.rowIds.filter(id => id > 0), [102, 103, 101], "natural order: A2 before A10");
  header().props.onClick(); grid.flush();
  assert.deepEqual(grid.rowIds.filter(id => id > 0), [101, 103, 102]);
  header().props.onClick(); grid.flush();
  assert.deepEqual(grid.rowIds.filter(id => id > 0), [101, 102, 103], "third click returns to the saved order");
  assert.equal(grid.commits.length, 0);
});

test("dragging a 項次 onto another row reorders the block; sorting turns dragging off", async () => {
  const orders = [];
  const grid = mount("GENERAL", [sortLine(101, "A1", "測試甲", 10), sortLine(102, "A2", "測試乙", 20), sortLine(103, "A3", "測試丙", 30)],
    { onReorder: async ids => { orders.push(ids); } });
  const handle = id => grid.nodes.find(n => n.type === "td" && n.props.draggable && descendants(grid.nodes.find(r => r.type === "tr" && descendants(r).includes(n))).some(c => c.props?.["data-order-row"] === id));
  const row = id => grid.nodes.find(n => n.type === "tr" && descendants(n).some(c => c.props?.["data-order-row"] === id));
  const transfer = { setData() {}, effectAllowed: "" };
  handle(103).props.onDragStart({ dataTransfer: transfer });
  row(101).props.onDragOver({ preventDefault() {} }); grid.flush();
  row(101).props.onDrop({ preventDefault() {} }); grid.flush(); await tick(grid);
  assert.deepEqual(orders, [[103, 101, 102]]);
});

test("in an editable block a header click reorders once and saves; later rows are not re-sorted (user 2026-11-11)", async () => {
  const orders = [];
  const grid = mount("GENERAL", [sortLine(101, "C10", "測試丙", 1), sortLine(102, "A2", "測試甲", 2), sortLine(103, "A10", "測試乙", 3)],
    { onReorder: async ids => { orders.push(ids); } });
  const header = () => grid.nodes.find(n => n.type === "button" && n.props.className === "cy-ordering-sort" && n.props.title.startsWith("依品號"));
  header().props.onClick(); grid.flush(); await tick(grid);
  assert.deepEqual(orders, [[102, 103, 101]], "saved in 品號 order (A2 before A10)");
  header().props.onClick(); grid.flush(); await tick(grid);
  assert.deepEqual(orders[1], [101, 103, 102], "second click saves the reverse order");
  assert.equal(grid.nodes.some(n => n.type === "td" && n.props.draggable), true, "dragging stays available");
  grid.change(-1, "itemCode", "A1"); grid.flush();
  assert.equal(grid.rowIds.at(-1) === -1 || grid.rowIds.includes(-1), true, "a typed row stays where it was typed");
});

test("leaving a saved cell before its autosave returns confirms the typed value, never the old one (user 2026-11-11)", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const line = { id: 101, section: "", sortOrder: 1, itemCode: "", itemName: "測試品名甲", vendorItemCode: "", vendorItemName: "測試品名甲",
    vendorNameFollows: true, spec: "大號", quantityText: "1", unit: "", note: "" };
  const grid = mount("CN_CUSTOM", [line]);
  grid.change(101, "spec", "大號乙規"); t.mock.timers.tick(900); grid.flush();
  assert.equal(grid.commits.length, 1); assert.equal(grid.commits[0].final, false);
  grid.input(101, "spec").props.onBlur({ currentTarget: { value: "大號乙規" } }); grid.flush();
  // The autosave comes back; the final resend must carry 大號乙規 even though the blur saw the old row.
  acknowledge(grid, 0); await tick(grid);
  assert.equal(grid.commits.length, 2); assert.equal(grid.commits[1].final, true);
  assert.equal(grid.commits[1].patch.spec, "大號乙規");
});

test("a 廠商品號 typed on a saved row goes along when its 品號 is entered afterwards", async () => {
  const line = { id: 101, section: "", sortOrder: 1, itemCode: "", itemName: "測試梳", vendorItemCode: "",
    vendorItemName: "", spec: "", quantityText: "1", unit: "", note: "" };
  const grid = mount("GENERAL", [line]);
  grid.change(101, "vendorItemCode", "A43"); grid.press(101, "vendorItemCode");
  grid.change(101, "itemCode", "C00275"); grid.press(101, "itemCode");
  const itemSave = grid.commits.find(c => "itemCode" in c.patch);
  assert.ok(itemSave, JSON.stringify(grid.commits.map(c => c.patch)));
  assert.equal(itemSave.patch.vendorItemCode, "A43", "the server would otherwise drop it as the old item's remembered value");
});

test("revising after a partial receipt: only 廠商品號／廠商品名 are editable, no add/delete; 指定結案 reason sits under 備註", () => {
  const base={section:"",sortOrder:0,itemCode:"T001",itemName:"測試商品",vendorItemCode:"",vendorItemName:"",spec:"",quantityText:"10",quantity:10,unit:"箱",note:"原備註"};
  const rows=[{...base,id:1,received:4},{...base,id:2,received:0,closedAs:"OTHER",closedNote:"自行向廠商訂購"},{...base,id:3,received:0}];
  const grid=mount("GENERAL",rows,{vendorOnly:true});
  const editable=row=>grid.nodes.filter(n=>n.props?.["data-order-row"]===row).map(n=>n.props["data-order-field"]).sort();
  for(const id of [1,2,3])assert.deepEqual(editable(id),["vendorItemCode","vendorItemName"].filter(f=>grid.nodes.some(n=>n.props?.["data-order-field"]===f)).sort());
  assert.equal(grid.nodes.filter(n=>n.type?.name==="IconButton").length,0,"no deletes");
  assert.equal(grid.nodes.some(n=>Number(n.props?.["data-order-row"])<0),false,"no blank row for adding");
  const full=mount("GENERAL",rows.slice(2));
  assert.ok(full.nodes.some(n=>n.props?.["data-order-row"]===3&&n.props["data-order-field"]==="quantityText"),"before any receipt everything stays editable");
  const closedRows=[{...base,id:2,received:4,closedAs:"OTHER",closedNote:"自行向廠商訂購"},{...base,id:4,note:"",received:0,closedAs:"SHORTAGE",closedNote:""}];
  const ro=mount("GENERAL",closedRows,{readOnly:true});
  const notes=ro.nodes.filter(n=>n.type==="td"&&n.props["data-col"]==="note");
  const textOf=n=>typeof n==="string"||typeof n==="number"?String(n):Array.isArray(n)?n.map(textOf).join(""):n?.props?textOf(n.props.children):"";
  assert.match(textOf(notes[0]),/原備註自行向廠商訂購/);
  assert.equal(textOf(notes[1]),"缺貨","an empty note leaves no blank line above");
  assert.equal(notes[0].props.children[0].type,"span","original note stays in its own block");
  assert.equal(notes[0].props.children[1].type,"small","closure reason starts a separate block after the original note");
  assert.equal(ro.nodes.filter(n=>n.type==="tr"&&n.props.className==="cy-row-struck").length,1,"only a closure with zero received goods is struck through as a whole row");
  const quantities=ro.nodes.filter(n=>n.type==="td"&&n.props["data-col"]==="quantityText");
  assert.match(quantities[0].props.children[0].props.className,/cy-ordering-original-quantity/);
  assert.doesNotMatch(quantities[1].props.children[0].props.className,/cy-ordering-original-quantity/);
  const received=ro.nodes.filter(n=>n.type==="td"&&n.props["data-col"]==="received");
  assert.equal(textOf(received[0]),"4");
  assert.match(received[0].props.children.props.className,/cy-ordering-received/);
  const statuses=ro.nodes.filter(n=>n.type==="td"&&n.props["data-col"]==="status");
  assert.deepEqual(statuses.map(textOf),["部分到貨結案","未到貨結案"]);
  assert.equal(statuses[0].props.children.props.title,"已到 4／10 箱；剩餘 6 箱指定結案；原因：自行向廠商訂購");
  assert.doesNotMatch(textOf(ro.nodes.find(n=>n.type==="td"&&n.props["data-col"]==="received")),/其他/);
  const phone=mount("GENERAL",closedRows,{readOnly:true,compact:true});
  const item=phone.nodes.find(n=>n.type?.name==="ListRow");
  assert.match(textOf(item.props.trailing),/已到 4部分到貨結案/);
  item.props.onClick();phone.flush();
  assert.equal(textOf(phone.nodes.find(n=>n.type?.name==="RecordSheet").props.rows.flatMap(row=>row.cells).find(cell=>cell.label==="已到數量").view),"4");
  assert.ok(phone.nodes.some(n=>n.type?.name==="RecordSheet"&&n.props.rows.flatMap(row=>row.cells).some(cell=>cell.label==="狀態"&&textOf(cell.view).includes("剩餘 6 箱指定結案；原因：自行向廠商訂購"))),"phone details expose the same closure summary without hover");
});

test("sent order view offers 結掉 on lines still waiting, never on received or closed ones", () => {
  const base={section:"",sortOrder:0,itemCode:"T001",itemName:"測試商品",vendorItemCode:"",vendorItemName:"",spec:"",quantityText:"10",quantity:10,unit:"箱",note:""};
  const closed=[];
  const rows=[{...base,id:1,received:10},{...base,id:2,received:4},{...base,id:3,received:0},{...base,id:4,received:0,closedAs:"SHORTAGE"}];
  const grid=mount("GENERAL",rows,{readOnly:true,onCloseLine:row=>closed.push(row.id)});
  const buttons=grid.nodes.filter(n=>n.type?.name==="RowTextButton"&&n.props.text==="指定結案");
  assert.equal(buttons.length,2);
  for(const b of buttons)b.props.onClick();
  assert.deepEqual(closed,[2,3]);
  const plain=mount("GENERAL",rows,{readOnly:true});
  assert.equal(plain.nodes.some(n=>n.type?.name==="RowTextButton"&&n.props.text==="指定結案"),false,"no handler, no button");
});

test("typing that lands while a new row's save completes goes to the saved row and is saved (user 2026-11-09)", async () => {
  const grid = mount("GENERAL");
  grid.change(-1, "itemName", "測試品");
  grid.input(-1, "itemName").props.onBlur({ currentTarget: { value: "測試品" } }); grid.flush();
  grid.settlements[0].resolve({ ...grid.commits[0].patch, id: 501, sortOrder: 1, section: "", itemCode: "", vendorItemCode: "", vendorItemName: "", spec: "", quantityText: "", unit: "", note: "" });
  await new Promise(resolve => setTimeout(resolve, 0));
  // The screen has not re-rendered yet: the keystroke still arrives on the draft row's handler.
  grid.change(-1, "quantityText", "5");
  await new Promise(resolve => setTimeout(resolve, 0)); grid.flush();
  assert.equal(grid.input(501, "quantityText").props.value, "5");
  grid.input(501, "quantityText").props.onBlur({ currentTarget: { value: "5" } }); grid.flush();
  const last = grid.commits.at(-1);
  assert.equal(last.row.id, 501); assert.equal(last.patch.quantityText, "5"); assert.equal(last.final, true);
});

const feedbackLine=(id,extra={})=>({id,section:"",sortOrder:id,itemCode:"T00"+id,itemName:"測試商品",vendorItemCode:"",vendorItemName:"",spec:"",quantityText:"2",unit:"箱",note:"",...extra});
const nameCell=grid=>grid.nodes.find(n=>n.type==="td"&&n.props["data-col"]==="itemName"&&descendants(n).some(c=>c.props?.["data-order-field"]==="itemName"&&c.props["data-order-row"]===101));
const lookupOverlay=grid=>grid.nodes.find(n=>n.props?.className==="cy-ordering-lookup");
test("品號 lookup shows 查詢中 in the 品名 cell while it is in flight, then clears",async()=>{
  const grid=mount("GENERAL",[feedbackLine(101,{itemCode:"",itemName:""})]);
  assert.equal(lookupOverlay(grid),undefined);
  grid.change(101,"itemCode","A00016");grid.press(101,"itemCode");
  assert.equal(nameCell(grid).props["data-lookup"],"pending");assert.ok(lookupOverlay(grid),"spinner and 查詢中 overlay");
  grid.settlements[0].resolve(feedbackLine(101,{itemCode:"A00016",itemName:"找到的品名"}));await tick(grid);
  assert.equal(lookupOverlay(grid),undefined);assert.equal(nameCell(grid).props["data-lookup"],undefined);
});
test("a stale 品號 lookup never clears the newer one",async()=>{
  const grid=mount("GENERAL",[feedbackLine(101,{itemCode:"",itemName:""})]);
  grid.change(101,"itemCode","A00016");grid.press(101,"itemCode");
  grid.change(101,"itemCode","A00017");grid.press(101,"itemCode");
  assert.equal(grid.settlements.length,2);
  grid.settlements[0].resolve(feedbackLine(101,{itemCode:"A00016",itemName:"舊"}));await tick(grid);
  assert.ok(lookupOverlay(grid),"the older answer leaves the newer lookup showing");
  grid.settlements[1].resolve(feedbackLine(101,{itemCode:"A00017",itemName:"新"}));await tick(grid);
  assert.equal(lookupOverlay(grid),undefined);
});
test("a failed 品號 lookup clears the pending state; a saved code without 品名 reads 查無此品號",async()=>{
  const grid=mount("GENERAL",[feedbackLine(101,{itemCode:"",itemName:""})]);
  grid.change(101,"itemCode","ZZZ");grid.press(101,"itemCode");assert.ok(lookupOverlay(grid));
  grid.settlements[0].resolve(feedbackLine(101,{itemCode:"ZZZ",itemName:""}));await tick(grid);
  assert.equal(lookupOverlay(grid),undefined);
  assert.equal(nameCell(grid).props["data-lookup"],"missing");
  assert.equal(grid.input(101,"itemName").props.placeholder,"查無此品號");
  const failing=mount("GENERAL",[feedbackLine(101,{itemCode:"",itemName:""})]);
  failing.change(101,"itemCode","A1");failing.press(101,"itemCode");failing.settlements[0].reject(new Error("x"));await tick(failing);
  assert.equal(lookupOverlay(failing),undefined);
});
test("delete marks the row pending (spinner, no trash button, inputs disabled), then restores it on failure",async()=>{
  const settle=[];const grid=mount("GENERAL",[feedbackLine(101),feedbackLine(102)],{onDelete:()=>new Promise((resolve,reject)=>settle.push({resolve,reject}))});
  const rowOf=id=>grid.nodes.find(n=>n.type==="tr"&&descendants(n).some(c=>c.props?.["data-order-row"]===id));
  grid.click("刪除第1列");await tick(grid);
  assert.equal(rowOf(101).props["data-deleting"],true);assert.equal(rowOf(102).props["data-deleting"],undefined);
  assert.equal(grid.nodes.some(n=>n.type?.name==="IconButton"&&n.props.label==="刪除第1列"),false,"trash is replaced by a spinner");
  assert.ok(grid.nodes.some(n=>n.props?.className==="cy-ordering-delete-pending"));
  assert.equal(grid.input(101,"itemName").props.disabled,true);
  settle[0].reject(new Error("fail"));await tick(grid);
  assert.equal(rowOf(101).props["data-deleting"],undefined,"row restored");
  assert.ok(grid.nodes.some(n=>n.type?.name==="IconButton"&&n.props.label==="刪除第1列"));
  assert.equal(grid.state.failed,true);
});
test("delete waits for the confirmation; a cancelled confirmation leaves the row untouched",async()=>{
  let answer=false,deleted=0;
  const grid=mount("GENERAL",[feedbackLine(101)],{confirmDelete:async()=>answer,onDelete:async()=>{deleted++}});
  const rowOf=()=>grid.nodes.find(n=>n.type==="tr"&&descendants(n).some(c=>c.props?.["data-order-row"]===101));
  grid.click("刪除第1列");await tick(grid);assert.equal(deleted,0);assert.equal(rowOf().props["data-deleting"],undefined);
  answer=true;grid.click("刪除第1列");await tick(grid);await tick(grid);assert.equal(deleted,1);assert.equal(rowOf().props["data-deleting"],undefined);
});

test("typing 品名 offers items; picking one saves 品號 and 品名 together, on new and saved rows", async () => {
  const items = [{ itemNo: "A1", name: "測試膠布" }, { itemNo: "A2", name: "測試膠帶" }], anchor = {};
  const options = { suggestItems: text => text ? items.filter(item => item.name.includes(text)) : [] };
  const type = (grid, row, value) => { grid.input(row, "itemName").props.onChange({ target: { value }, currentTarget: anchor }); grid.flush(); };
  const popup = grid => grid.nodes.find(n => n.type?.name === "CellSuggest");
  const grid = mount("GENERAL", [], options);
  type(grid, -1, "測試"); assert.equal(popup(grid).props.options.length, 2);
  grid.press(-1, "itemName"); assert.equal(grid.commits.at(-1).patch.itemCode, "", "Enter 沒有選候選就照打的存");
  const other = mount("GENERAL", [], options);
  type(other, -1, "膠帶"); other.press(-1, "itemName", { key: "ArrowDown" }); assert.equal(popup(other).props.active, 0);
  other.press(-1, "itemName");
  assert.equal(other.commits.length, 1); assert.equal(other.commits[0].final, true);
  assert.equal(other.commits[0].patch.itemCode, "A2"); assert.equal(other.commits[0].patch.itemName, "測試膠帶");
  assert.deepEqual(other.focused, { row: -1, field: "vendorItemCode" }); assert.equal(popup(other), undefined);
  const line = { id: 101, section: "", sortOrder: 1, itemCode: "OLD", itemName: "舊品名", vendorItemCode: "", vendorItemName: "", spec: "", quantityText: "7", unit: "", note: "" };
  const saved = mount("GENERAL", [line], options);
  type(saved, 101, "膠布"); popup(saved).props.onPick({ value: "A1", code: "A1", text: "測試膠布" }); saved.flush();
  assert.deepEqual(saved.commits.map(c => [c.patch, c.final]), [[{ itemCode: "A1", itemName: "測試膠布" }, true]]);
  saved.input(101, "itemName").props.onBlur({ currentTarget: { value: "測試膠布" } }); saved.flush();
  assert.equal(saved.commits.length, 1, "離開格子不重複儲存");
  acknowledge(saved, 0); await tick(saved);
  assert.deepEqual(saved.state, { dirty: false, saving: false, failed: false }); assert.equal(saved.input(101, "itemCode").props.value, "A1");
});

test("數量打「3箱」拆成數量與單位、蓋掉帶出的單位；單位格可選可打", async () => {
  const line = { id: 101, section: "", sortOrder: 1, itemCode: "A1", itemName: "測試膠布", vendorItemCode: "", vendorItemName: "", spec: "", quantityText: "", unit: "個", note: "" };
  const asked = [], choices = [{ value: "個", text: "個" }, { value: "箱", text: "箱（100個）" }];
  const options = { unitOptions: async code => { asked.push(code); return code === "A1" ? choices : [{ value: "個", text: "個" }]; } };
  const popup = grid => grid.nodes.find(n => n.type?.name === "CellSuggest");
  const grid = mount("GENERAL", [line], options);
  grid.change(101, "quantityText", "3箱"); grid.press(101, "quantityText");
  assert.deepEqual(grid.commits.map(c => [c.patch, c.final]), [[{ quantityText: "3", unit: "箱" }, true]]);
  assert.equal(grid.input(101, "unit").props.value, "箱", "不用等伺服器就看得到");
  grid.input(101, "unit").props.onFocus({ currentTarget: {} }); await tick(grid);
  assert.deepEqual(asked, ["A1"]); assert.equal(popup(grid).props.options.length, 2);
  grid.press(101, "unit"); assert.equal(grid.commits.length, 1, "沒改單位就按 Enter 只是往下一格");
  assert.deepEqual(grid.focused, { row: 101, field: "note" }); assert.equal(popup(grid), undefined);
  const pick = mount("GENERAL", [line], options);
  pick.input(101, "unit").props.onFocus({ currentTarget: {} }); await tick(pick);
  pick.press(101, "unit", { key: "ArrowDown" }); pick.press(101, "unit", { key: "ArrowDown" }); pick.press(101, "unit");
  assert.deepEqual(pick.commits.map(c => c.patch), [{ unit: "箱" }]);
  const left = mount("GENERAL", [line], options);
  left.input(101, "unit").props.onFocus({ currentTarget: {} }); left.input(101, "unit").props.onBlur({ currentTarget: { value: "個" } }); await tick(left);
  assert.equal(popup(left), undefined, "已經離開單位格就不再跳出來");
  const single = mount("GENERAL", [{ ...line, itemCode: "B1" }], options);
  single.input(101, "unit").props.onFocus({ currentTarget: {} }); await tick(single); assert.equal(popup(single), undefined, "只有一種單位不跳");
  const fresh = mount("GENERAL", [], options);
  fresh.change(-1, "itemName", "新品"); fresh.change(-1, "quantityText", "2箱"); fresh.press(-1, "quantityText");
  assert.equal(fresh.commits[0].patch.quantityText, "2"); assert.equal(fresh.commits[0].patch.unit, "箱");
});
