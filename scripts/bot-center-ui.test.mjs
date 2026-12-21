import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const page=readFileSync("src/runtime/modules/BotCenterPage.tsx","utf8");
const dialog=readFileSync("src/runtime/modules/BotPushSettingsDialog.tsx","utf8");
const css=readFileSync("src/runtime/modules/bot-center.css","utf8");
const cards=readFileSync("src/runtime/modules/BotWorkCards.tsx","utf8");

test("dashboard top shows only BOTs needing attention, without old aggregate chips or BOT filter",()=>{
 assert.match(page,/aria-label="今日工作總覽"/);
 assert.match(page,/aria-label="BOT 狀態（只列需要注意的 BOT）"/);
 assert.match(page,/botAttention\(state\.bots,nowMs\)/);
 assert.match(page,/其餘 \$\{attention\.normal\} 個 BOT 正常/);
 assert.match(page,/全部 BOT 正常/);
 assert.match(page,/<button key=\{item\.code\} type="button" className="cy-bot-attention" onClick=\{\(\)=>setAttentionBot\(item\)\}>/);
 assert.doesNotMatch(page,/進行中 \{state\.bots\.filter|受阻 \{state\.bots\.filter|待命 \{state\.bots\.filter/);
 assert.doesNotMatch(page,/BOT 當日摘要|cy-bot-cards|今日尚無回報/);
 assert.doesNotMatch(page,/<p className="cy-bot-date">/);
 assert.doesNotMatch(page.split('return <div className="cy-bot-center">')[1],/<h2>BOT 管理中心<\/h2>/);
 assert.doesNotMatch(page,/<StatusFilter label="選擇 BOT"/);
});
test("five latest events use grouped minute markers; full modal keeps cursor",()=>{
 assert.match(page,/state\.timeline\.slice\(0,5\)/);
 assert.match(page,/const last=groups\.at\(-1\)/);
 assert.match(page,/if\(last\?\.minute===minute\)last\.items\.push\(item\)/);
 assert.match(page,/<li key=\{group\.minute\} className="cy-bot-timeline-group"/);
 assert.match(page,/<time dateTime=\{group\.items\[0\]\.completedAt\}>\{group\.clock\}<\/time>/);
 assert.match(page,/<ul className="cy-bot-timeline-events">/);
 assert.match(page,/timelineOpen\?<Dialog open title="今日完成時間軸－全部"/);
 assert.match(page,/<TimelineList items=\{state\.timeline\}/);
 assert.match(page,/void loadMore\("timeline"\)/);
 assert.match(css,/\.cy-bot-timeline-group::before\{content:""/);
});
test("push settings use shared table cells only and keep enabled flag unchanged",()=>{
 assert.match(dialog,/<EntryTable label="推播設定" className="cy-bot-form-table">/);
 assert.match(dialog,/<th scope="row"><EntryHeading required=\{!configured\}>Webhook 網址/);
 assert.match(dialog,/<th scope="row"><EntryHeading required=\{!configured\}>Webhook 密鑰/);
 assert.match(dialog,/onSave\(\{url,key:secret,enabled\}\)/);
 assert.doesNotMatch(dialog,/CheckField|setActive|啟用推播/);
 assert.match(page,/saveBotPush\(code,\{enabled:!setting\.enabled\}\)/);
 assert.match(page,/if\(setting\.enabled&&!await confirm/);
 assert.match(page,/!state\.canManageCredentials\)return/);
 assert.match(page,/<StatusToggle checked=\{state\.pushReady&&!!push\?\.enabled\}[\s\S]*?disabled=\{busy\|\|!state\.canManageCredentials\|\|!state\.pushReady\|\|!push\?\.configured\}/);
});
test("settings expose existing credentials without a dynamic BOT creation form",()=>{assert.doesNotMatch(page,/新增 BOT|createBot|addOpen/);assert.doesNotMatch(page,/BOT 當日摘要/);assert.match(page,/togglePush/)});

test("timeline rows collapse to one line and reveal shared expand toggle only for overflow",()=>{
 assert.match(page,/function TimelineEvent\(\{item\}/);
 assert.match(page,/preview\.scrollWidth>preview\.clientWidth\+1/);
 assert.match(page,/new ResizeObserver\(measure\)/);
 assert.match(page,/<TimelineEvent key=\{item\.id\} item=\{item\}\/>/);
 assert.match(page,/<ExpandToggle variant="text" expanded=\{expanded\} label=\{item\.title\}/);
 assert.match(css,/\.cy-bot-timeline-preview\{[^}]*white-space:nowrap/);
 assert.match(css,/\.cy-bot-timeline-preview\.is-expanded\{[^}]*white-space:pre-wrap/);
});
test("targeted dialogs have narrower widths and the Threads card shows one row per session",()=>{
 assert.doesNotMatch(page,/state\.workSummary\.patrols\.latest\?\.detail/);
 assert.match(cards,/count=\{summary\.patrols\.sentToday\} unit="則・今日送出留言"/);
 assert.match(cards,/sessions\.map\(session=><button key=\{`\$\{session\.id\}\$\{session\.late/);
 assert.doesNotMatch(dialog,/className="cy-bot-push-dialog"/);
 assert.match(page,/className="cy-bot-settings-dialog"/);
 assert.match(dialog,/<Dialog open[^>]*size="small"/);
 assert.doesNotMatch(css,/cy-bot-push-dialog > \.cy-dialog-surface\{width/);
 assert.match(page,/size="medium" className="cy-bot-settings-dialog"/);
 assert.doesNotMatch(css,/cy-bot-(?:settings|review)-dialog > \.cy-dialog-surface\{[^}]*\bwidth:/);
 assert.match(css,/\.cy-bot-credential-table\{width:100%;min-width:0;table-layout:fixed\}/);
});
test("the four summary cards share one structure and order; the timeline sits below them",()=>{
 const order=[...cards.matchAll(/<WorkCard label="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(order,["新文章通知","Threads 巡視回報","待核准","拍板結案"]);
 assert.equal((cards.match(/<WorkCard /g)??[]).length,4);
 assert.match(cards,/<div className="cy-bot-work-head"><h3>\{title\}<\/h3><button type="button" className="cy-bot-work-link"/);
 assert.match(cards,/<div className="cy-bot-work-count"><strong/);
 assert.match(cards,/<div className="cy-bot-work-rows">/);
 assert.match(cards,/const MAX_ROWS=3/);
 assert.match(cards,/link="全部" onLink=\{onAllPosts\}/);
 assert.match(cards,/link="全部" onLink=\{onAllPatrol\}/);
 assert.equal((cards.match(/link="前往" onLink=\{onReviewTable\}/g)??[]).length,2);
 assert.match(cards,/貼文<\/span>[\s\S]*Threads 留言[\s\S]*pending\.other>0/);
 assert.match(cards,/等你決定/);
 assert.doesNotMatch(css,/\.cy-bot-work-row[^{]*\{[^}]*border-(top|bottom)/,"rows have no divider line");
 assert.ok(page.indexOf("<BotWorkCards")<page.indexOf('aria-label="今日完成時間軸"'));
 assert.ok(page.indexOf('aria-label="今日完成時間軸"')<page.indexOf('id="bot-review"'));
 assert.match(css,/\.cy-bot-work-cards\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\);gap:12px;align-items:stretch\}/);
 assert.match(page,/ref=\{reviewRef\}/);assert.match(page,/scrollIntoView\(\{behavior:"smooth",block:"start"\}\)/);
});
test("review list numbers rows continuously, shows 期限, and renders decisions as 拍板 rows",()=>{
 assert.match(page,/<th className="is-center">項次<\/th><th>版本<\/th>/);
 assert.match(page,/<th>期限<\/th>/);
 assert.match(page,/state\.drafts\.map\(\(draft,index\)=>/);
 assert.match(page,/<td data-label="項次" className="is-center">\{index\+1\}<\/td>/);
 assert.match(page,/<span className="cy-bot-mobile-no">\{index\+1\}<\/span>/);
 assert.match(page,/<StatusChip tone="info">拍板<\/StatusChip><span className="cy-bot-decision-category">［\{draft\.decision\.category\}］<\/span>/);
 assert.match(page,/\{open\?\(draft\.decision\?"決定":"審閱"\):"查看"\}/);
 assert.match(page,/colSpan=\{columns\}/);assert.match(page,/draftStatus==="pending"\?9:11/);
 assert.match(page,/\.\.\.previous\.drafts,\.\.\.page\.drafts\.filter/);
 assert.match(page,/ids:contentIds/,"the content review dialog never pages into a decision");
});
test("decision dialog uses the shared Dialog footer without a top-right X, radio options and a required note for 不同意",()=>{
 const decision=readFileSync("src/runtime/modules/BotDecisionDialog.tsx","utf8");
 assert.match(decision,/showCloseButton=\{false\}/);assert.match(decision,/dismissible=\{false\}/);
 assert.match(decision,/footer=\{footer\}/);
 assert.match(decision,/>不同意<\/button>/);assert.match(decision,/>同意<\/button>/);
 assert.match(decision,/type="radio"/);
 assert.match(decision,/備註（不同意時必填）/);
 assert.match(decision,/不同意時請填寫備註/);
 assert.match(decision,/類別：\{decision\.category\}（BOT 填寫）/);
 assert.doesNotMatch(decision,/<form\b/);
});
test("platform pills use the existing token palette per platform",()=>{
 for(const [name,token] of [["fb","info"],["ig","copper"],["threads","accent"]])assert.match(css,new RegExp("\\.cy-bot-platform-"+name+"\\{background:var\\(--cy-"+token+"-soft\\);color:var\\(--cy-"+token+"\\)"));
 assert.doesNotMatch(css,/\.cy-bot-platform[^{]*\{[^}]*#[0-9a-fA-F]{3,6}/,"no inline colours");
});

test("review dialog: 不採用｜退回…｜通過 per item and per draft, no batch buttons, no 上一篇／下一篇, select switcher, auto-advance",()=>{
 const review=readFileSync("src/runtime/modules/BotReviewDialog.tsx","utf8");
 const shared=readFileSync("shared/bot-center.ts","utf8");
 const css=readFileSync("src/runtime/modules/bot-center.css","utf8");
 assert.doesNotMatch(review,/全部通過|全部退回|批次審核|OverflowMenu|上一篇|下一篇|篇/);
 assert.match(shared,/export const BOT_SKIP_REASON = "不採用"/);
 assert.match(review,/BOT_SKIP_REASON/);
 const order=(from)=>{const a=review.indexOf(">不採用</button>",from),b=review.indexOf(">退回…</button>",a),c=review.indexOf(">通過</button>",b);assert.ok(a>=0&&b>a&&c>b,"不採用 → 退回… → 通過");return c};
 order(review.indexOf("cy-bot-review-item-actions"));order(review.indexOf("const decisionButtons="));
 // footer holds only the three decisions: no close button; header × stays, backdrop does not close
 assert.doesNotMatch(review.slice(review.indexOf("const footer="),review.indexOf("const switcher=")),/關閉/);
 assert.doesNotMatch(review.slice(review.indexOf("<Dialog open size=\"large\" className=\"cy-bot-review-dialog\"")).split("\n")[0],/showCloseButton=\{false\}|dismissible=\{false\}|closeOnBackdrop/);
 assert.doesNotMatch(review.split("\n").filter(l=>l.includes(">不採用</button>")).join(""),/danger|primary/);
 // switcher: native select under the title with 第 i／N 件, pending counts
 assert.match(review,/<select className="cy-op-input cy-bot-review-switch"/);assert.match(review,/description=\{switcher\}/);
 assert.match(review,/halfwidth\(`\$\{i\+1\}\/\$\{ids\.length\}件 /);assert.match(review,/ \(待審\$\{waiting\}則\)/);
 assert.match(readFileSync('src/runtime/modules/bot-center.css','utf8'),/@media\(max-width:640px\)\{\.cy-bot-review-switch\{font-size:var\(--cy-fs-sm\)/);
 // item arrows are icon-only; phone footer buttons share the width
 assert.match(review,/<Stepper className="cy-bot-item-stepper" label="逐則切換" previousLabel="上一則" nextLabel="下一則"/);
 // V0.34.5: 切換膠囊是共用元件，月份選擇器的外側箭頭也用同一組樣式。
 const picker=readFileSync("src/ui/forms/MonthPicker.tsx","utf8");
 assert.equal((picker.match(/className="cy-month-picker cy-stepper"/g)??[]).length,3);
 assert.equal((picker.match(/className="cy-stepper-arrow"/g)??[]).length,6);
 assert.match(readFileSync("src/ui/actions/Stepper.tsx","utf8"),/export function Stepper\(/);
 for(const f of ["src/runtime/modules/HrRosterPanel.tsx","src/runtime/modules/item/ItemPhotos.tsx","src/ui/data/DataPagination.tsx"])assert.match(readFileSync(f,"utf8"),/<Stepper /,f);
 assert.match(css,/\.cy-bot-review-footer>button\{flex:1/);
 // auto-advance after every decision
 assert.match(review,/function advance\(/);assert.match(review,/if\(next\)advance\(next,fromSeq\)/);
});

test("V0.34.8: 回報紀錄 is a high-density table with a 查看內容 icon opening a nested standard dialog; no chevron cards",()=>{
 const dlg=page.slice(page.indexOf('{reportsOpen?<Dialog'),page.indexOf('{settingsOpen?<Dialog'));
 assert.match(dlg,/<table className="cy-op-table cy-bot-report-table"/);
 assert.match(dlg,/<th>時間<\/th><th>BOT<\/th><th>標題<\/th><th className="is-center">操作<\/th>/);
 assert.match(dlg,/<IconButton variant="table" icon=\{Icons\.eye\} label="查看內容" onClick=\{\(\)=>setOpenReport\(report\.id\)\}\/>/);
 assert.match(dlg,/載入更多回報/);
 assert.doesNotMatch(dlg,/ExpandToggle|cy-bot-report-list|cy-rt/);
 const nested=dlg.slice(dlg.indexOf('{reportsOpen&&openReportRow'));
 assert.match(nested,/<Dialog open title=\{openReportRow\.title\} size="small" onClose=\{\(\)=>setOpenReport\(null\)\}>/);
 assert.doesNotMatch(nested,/footer=|showCloseButton=\{false\}/);
 assert.match(css,/\.cy-bot-report-table\{table-layout:fixed/);assert.match(css,/@media\(max-width:820px\)\{\.cy-bot-report-table/);
});
test("V0.34.8: attention list has no 無回報／status chips; shows blocked reason and last activity",()=>{
 assert.doesNotMatch(page,/小時無回報|最後回報|N 小時無回報/);
 assert.match(page,/botActivityText\(attentionBot\)/);assert.match(page,/受阻/);
 assert.match(page,/（BOT 沒有說明原因，請直接聯絡 BOT）/);
});

test("V0.34.10: everything between the stepper arrows is vertically centred regardless of stylesheet order", () => {
  const css = readFileSync("src/ui/actions/stepper.css", "utf8");
  assert.match(css, /\.cy-stepper > :not\(\.cy-stepper-arrow\)[^{]*\{ align-self: center; \}/);
});
