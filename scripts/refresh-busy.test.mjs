import test from "node:test";import assert from "node:assert/strict";import {readFileSync} from "node:fs";
const read=f=>readFileSync(f,"utf8");
test("立即更新 buttons show a spinner and 更新中… while running",()=>{
 const pane=read("src/runtime/modules/HrSettingsPane.tsx");
 assert.match(pane,/aria-busy=\{running \|\| undefined\}/);
 assert.match(pane,/running && busyLabel \? busyLabel : actionLabel/);
 for(const [f,fn] of [["HrBankDirectorySettings","update"],["HrPayrollSettings","sync"],["HrPhase2aSettings","update"],["HrLegalWatchSettings","update"]])
  assert.ok(read(`src/runtime/modules/${f}.tsx`).includes(`actionLabel="立即更新" busyLabel="更新中…" onAction={${fn}}`),f);
 assert.match(read("src/runtime/modules/ItemOperationalPage.tsx"),/aria-busy=\{refreshing\|\|undefined\}[\s\S]{0,80}refreshing\?"更新中…":"立即更新"/);
 assert.match(read("src/identity/CloudflareUsagePanel.tsx"),/aria-busy=\{refreshing\|\|undefined\}/);
});
