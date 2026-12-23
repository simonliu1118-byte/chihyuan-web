// PROJECT_RULES §4：手機禁止一筆一張大卡片。`cy-rt`（非 cy-rt-list）在手機會把每列變成一張卡片，
// 只能放在 compact 三元式的桌機分支；手機請用 CompactTable、ListRow、輸入區塊或兩欄表格。
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
const root=new URL("../src/",import.meta.url);
// 已確認的例外：LineTable 先以 compact 提早 return；SettingsTable 是元件本體（呼叫端另外檢查）；日誌計分是核准的格線輸入區塊。
const allowed=[["runtime/modules/BackupOperationalPage.tsx","cy-backup-table"],["runtime/modules/HrSettingsPane.tsx","cy-hrs-table"],["runtime/modules/WorkLogOperationalPage.tsx","wl-review"]];
/** 找出不在「compact?手機:桌機」桌機分支內的卡片表格。 */
export function cardTables(source,file=""){
 const found=[];
 for(const match of source.matchAll(/<table\b[^>]*\bcy-rt\b[^>]*>|<SettingsTable\b[^>]*\bstacked\b/g)){
  const tag=match[0];
  if(/\bcy-rt-list\b/.test(tag)||allowed.some(([f,c])=>f===file&&tag.includes(c)))continue;
  const before=source.slice(0,match.index).replace(/<div\b[^<]*>\s*$/,"").trimEnd();
  if(!before.endsWith(":"))found.push(file+":"+source.slice(0,match.index).split("\n").length);
 }
 return found;
}
test("手機不得出現一筆一張大卡片的表格",()=>{
 const found=readdirSync(root,{recursive:true}).filter(f=>f.endsWith(".tsx")).flatMap(f=>cardTables(readFileSync(new URL(f,root),"utf8"),f.replaceAll("\\","/")));
 assert.deepEqual(found,[],"改用 CompactTable 等版面，見 PROJECT_RULES.md §4");
});
test("檢查會抓到新的卡片表格，並放行桌機分支",()=>{
 assert.equal(cardTables('return <div className="cy-op-table-wrap"><table className="cy-op-table cy-rt">').length,1);
 assert.equal(cardTables('return <SettingsTable stacked label="x">').length,1);
 assert.equal(cardTables('{compact?<CompactTable/>\n :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt">').length,0);
});
