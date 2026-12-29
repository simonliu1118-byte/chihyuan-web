import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';import {createHash} from 'node:crypto';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {compiled,Host,walk,plugin} from './test-support/hr-ui-fixture.mjs';
const {emptyHrEmployeeProfile}=await compiled('shared/hr-employee-profile.ts');
const {HrService}=await compiled('worker/hr/hr-service.ts');
const {HrSelfService}=await compiled('worker/hr/hr-self-service.ts');
const {HrEmployeeSheet}=await compiled('src/runtime/modules/HrEmployeeSheet.tsx',[plugin]);
const {exportPortableBackup,restoreIntoEmptyDatabase,CURRENT_MIGRATION}=await compiled('scripts/test-support/portable-backup.ts');
const ctx={actor:1,now:new Date().toISOString(),requestId:'synthetic-ui-fixes'};
const day=n=>new Date(Date.now()+8*3600_000+n*86400_000).toISOString().slice(0,10);
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const profile=(no,over={})=>({employeeNo:no,name:'合成員工'+no,nationalId:'A123456789',birthDate:'1990-01-01',gender:'F',mobile:'0900000000',mailingAddress:'合成地址',registeredAddress:'合成地址',hireDate:'2025-03-01',storeId:1,jobTitleId:1,employmentType:'full',scheduleMode:'shift',status:'active',contacts:[{name:'合成聯絡人',phone:'0911111111'}],education:[],workHistory:[],...over});
async function created(f,over={},no='SYNTH-UI'){const service=new HrService(f.db);const e=await service.create(profile(no,over),ctx);return {service,id:e.id,e};}

// ---- 1. profile sheet layout ----
const sheetProps=(over={})=>({value:{profileDetails:emptyHrEmployeeProfile(),pendingFiles:{},birthDate:'1990-01-01',employeeNo:'S',name:'合成',status:'active',storeId:'1',jobTitleId:'1',employmentType:'full',scheduleMode:'shift',contacts:[{name:'甲',relationship:'乙',phone:'0900'}],education:[{school:'合成大學',department:'合成系',startMonth:'2010-09',endMonth:'2014-06',note:'學士'}],workHistory:[{company:'合成公司',jobTitle:'職',startMonth:'2015-01',endMonth:'2016-01',salary:'3',leaveReason:'因'}],mobile:'',phone:'',mailingAddress:'',registeredAddress:'',nationalId:'',hireDate:'',seniorityStartDate:'',note:'合成備註'},detail:null,editing:true,creating:false,busy:false,members:[],stores:[],jobTitles:[],patch(){},onReveal(){},...over});
test('profile sheet: portrait spans three rows, notes stay with the emergency contact, and every row shares the column lines',()=>{
 const host=new Host();try{
  const tree=host.render(HrEmployeeSheet,sheetProps());const rows=walk(tree).find(n=>n.type?.name==='RecordSheet').props.rows;
  assert.equal(walk(tree).find(n=>n.type?.name==='RecordSheet').props.side.rowCount,3);
  const last=rows.at(-1);
  assert.deepEqual(last.cells.map(c=>c.label),['緊急聯絡人姓名','關係','緊急聯絡人電話','備註']);
  // Rows under the photo keep the six column lines and run their last cell on under the photo (user 2026-12-10).
  assert.deepEqual(last.cells.map(c=>c.span??1),[2,1,1,3]);
  rows.forEach((row,i)=>{
    assert.equal(row.cells.reduce((n,c)=>n+(c.span??1),0),i<3?6:7);
    if(i>=3)assert.ok(row.columns.startsWith(rows[0].columns+" "),"same six columns plus the photo column");
  });
  assert.match(rows[0].cells.find(c=>c.label==='出生日期').view,/^1990\/01\/01 \(\d+歲\)$/);
  assert.equal(rows.flatMap(r=>r.cells).filter(c=>c.label==='備註').length,1);
  assert.equal(last.cells.at(-1).edit.type,'input','single-line input in edit');
  const viewTree=host.render(HrEmployeeSheet,sheetProps({editing:false}));
  const view=walk(viewTree).find(n=>n.type?.name==='RecordSheet').props.rows.at(-1).cells.at(-1).view;
  assert.equal(view.props.className,'cy-hr-oneline');assert.equal(view.props.title,'合成備註');
 }finally{host.close();delete globalThis.hrHost}
});
test('學歷 and 工作經歷 align school, department, period, graduation and notes across the shared widths',()=>{
 const host=new Host();try{
  const tables=walk(host.render(HrEmployeeSheet,sheetProps())).filter(n=>n.type?.name==='RecordRows');
  const edu=tables.find(n=>n.props.title==='學歷').props,work=tables.find(n=>n.props.title==='工作經歷').props;
  assert.ok(edu.grid&&edu.grid===work.grid||JSON.stringify(edu.grid)===JSON.stringify(work.grid),'same colgroup widths');
  const starts=cols=>{let at=0;return Object.fromEntries(cols.map(c=>{const s=at;at+=c.span??1;return [c.label,[s,at]]}))};
  const e=starts(edu.columns),w=starts(work.columns);
  assert.deepEqual(edu.columns.map(c=>c.label),['學校','科系','在校期間','畢肄業','備註']);
  assert.deepEqual(e['學校'],w['公司']);
  assert.deepEqual(e['科系'],w['單位/職稱']);
  assert.deepEqual(e['在校期間'],w['在職期間']);
  assert.deepEqual(e['畢肄業'],w['薪資待遇']);assert.deepEqual(e['備註'],w['離職原因']);
  assert.equal(edu.grid.length,5);
 }finally{host.close();delete globalThis.hrHost}
});
test('RecordRows honours the shared grid and column spans',()=>{
 const src=read('src/ui/forms/RecordSheet.tsx');
 assert.match(src,/grid\.map\(\(width, i\) => <col/);assert.match(src,/colSpan=\{grid \? column\.span : undefined\}/);
});

// ---- 2. education 備註 ----
test('education 備註: migration 0084, saved and returned, 200-character limit, optional',async t=>{
 const names=readdirSync(new URL('../migrations/',import.meta.url));assert.ok(names.includes('0084_hr_education_note.sql'));
 assert.match(read('migrations/0084_hr_education_note.sql'),/ALTER TABLE hr_education ADD COLUMN note TEXT;/);
 assert.equal(CURRENT_MIGRATION,'0126_erp_missing_reviews_finance_settings');
 const f=botCenterFixture();t.after(()=>f.sql.close());
 assert.ok(f.sql.prepare('PRAGMA table_info(hr_education)').all().some(c=>c.name==='note'&&c.notnull===0));
 const edu=[{school:'合成大學',department:'合成系',startMonth:'2010/09',endMonth:'2014/06',note:'學士，輔系'},{school:'合成高中',department:'',startMonth:'',endMonth:''}];
 const {service,id,e}=await created(f,{education:edu});
 assert.deepEqual(e.education.map(r=>r.note),['學士，輔系',null]);
 await assert.rejects(service.update(id,profile('SYNTH-UI',{education:[{school:'甲',note:'字'.repeat(201)}],revision:e.revision}),ctx),/格式不正確/);
 const ok=await service.update(id,profile('SYNTH-UI',{education:[{school:'甲',note:'字'.repeat(200)}],revision:e.revision}),ctx);
 assert.equal(ok.education[0].note.length,200);
 const me=await new HrSelfService(f.db).profile(id,day(0));
 assert.equal(me.education,undefined,'V0.29.2: 我的資料 no longer shows or receives 學歷');
});
test('education 備註 survives backup and restore; a pre-0084 backup (no note column) restores with NULL notes',async t=>{
 const f=botCenterFixture(),target=botCenterFixture('SUPER_ADMIN',false,{seedMember:false}),older=botCenterFixture('SUPER_ADMIN',false,{seedMember:false});t.after(()=>{f.sql.close();target.sql.close();older.sql.close()});
 const {id}=await created(f,{education:[{school:'合成大學',department:'合成系',startMonth:'2010/09',endMonth:'2014/06',note:'學士'}]});
 const bundle=await exportPortableBackup(f.db,{workspaceScope:'synthetic',appVersion:'0.29.2'});
 assert.equal(JSON.parse(new TextDecoder().decode(bundle.manifestBytes)).schemaMigration,'0126_erp_missing_reviews_finance_settings');
 await restoreIntoEmptyDatabase(target.db,bundle,'synthetic');
 assert.deepEqual(target.sql.prepare('SELECT * FROM hr_education').all(),f.sql.prepare('SELECT * FROM hr_education').all());
 assert.equal(target.sql.prepare('SELECT note FROM hr_education WHERE employee_id=?').get(id).note,'學士');
 const data=JSON.parse(new TextDecoder().decode(bundle.dataBytes));const t0=data.tables.hr_education,at=t0.columns.indexOf('note');
 t0.columns.splice(at,1);t0.rows.forEach(r=>r.splice(at,1));
 const dataBytes=new TextEncoder().encode(JSON.stringify(data)),manifest=JSON.parse(new TextDecoder().decode(bundle.manifestBytes));
 manifest.schemaMigration='0083_hr_current_values';manifest.dataByteLength=dataBytes.length;manifest.dataSha256=createHash('sha256').update(dataBytes).digest('hex');
 manifest.recordCounts=Object.fromEntries(Object.entries(data.tables).map(([k,v])=>[k,v.rows.length]));manifest.totalRecordCount=Object.values(manifest.recordCounts).reduce((x,y)=>x+y,0);
 await restoreIntoEmptyDatabase(older.db,{dataBytes,manifestBytes:new TextEncoder().encode(JSON.stringify(manifest))},'synthetic');
 const row=older.sql.prepare('SELECT school,note FROM hr_education').get();assert.equal(row.school,'合成大學');assert.equal(row.note,null);
});

// ---- 3. 建檔 records are not 異動 ----
test('建檔 records are flagged is_creation and hidden from lists; the first real change still shows the 建檔 value as its previous value',async t=>{
 const f=botCenterFixture();t.after(()=>f.sql.close());
 f.sql.prepare("INSERT INTO hr_stores(name,cycle_anchor_date,created_at,updated_at) VALUES('合成第二門市','2026-01-05',?,?)").run(ctx.now,ctx.now);
 const {service,id}=await created(f);
 let d=await service.get(id);
 assert.ok(d.statusChanges.length===1&&d.statusChanges.every(r=>r.is_creation===true));
 assert.ok(d.assignmentChanges.length===4&&d.assignmentChanges.every(r=>r.is_creation===true));
 await service.statusChange(id,{reason:'支援第二門市',effectiveDate:day(-3),storeId:2},ctx);
 await service.statusChange(id,{reason:'留停',effectiveDate:day(-2),nextStatus:'leave'},ctx);
 d=await service.get(id);
 const real=d.assignmentChanges.filter(r=>!r.is_creation);assert.equal(real.length,1);
 assert.equal(real[0].field,'store_id');assert.equal(real[0].previous_value,'1','previous value comes from the 建檔 record');assert.equal(real[0].next_value,'2');
 const realStatus=d.statusChanges.filter(r=>!r.is_creation);assert.equal(realStatus.length,1);assert.equal(realStatus[0].previous_status,'active');
 assert.equal(d.assignmentChanges.filter(r=>r.is_creation).length,4,'建檔 records stay in the database and the response');
 // The self-service profile never lists 建檔.
 const self=await new HrSelfService(f.db).profile(id,day(0));
 assert.deepEqual(self.statusChanges.map(r=>[r.previous_status,r.next_status]),[['active','leave']]);
 // A change a user typed with the reason 建檔 is still a change (it has a previous value).
 await service.statusChange(id,{reason:'建檔',effectiveDate:day(-1),jobTitleId:2},ctx);
 d=await service.get(id);assert.equal(d.assignmentChanges.filter(r=>!r.is_creation&&r.field==='job_title_id').length,1);
});
test('the UI lists only real changes: filter, count and full list use personnelChanges',()=>{
 const src=read('src/runtime/modules/HrOperationalPage.tsx');
 assert.match(src,/employee\.statusChanges\.filter\(r=>r\.is_creation!==true\)/);
 assert.match(src,/employee\.assignmentChanges\?\?\[\]\)\.filter\(r=>r\.is_creation!==true\)/);
 assert.match(src,/count=\{personnelChanges\(detail\)\.length\}/);
 const my=read('src/runtime/modules/MyProfilePage.tsx');assert.doesNotMatch(my,/建檔（/);
});

// ---- 4. status table columns ----
test('status table: 生效日期 | 異動日期 | 異動內容 | 原因, dates nowrap, 待生效 stays with 生效日期, normal font size',()=>{
 const src=read('src/runtime/modules/HrOperationalPage.tsx');
 assert.match(src,/<thead><tr><th>生效日期<\/th><th>異動日期<\/th><th>異動內容<\/th><th>原因<\/th><\/tr><\/thead>/);
 assert.doesNotMatch(src,/生效／異動日期/);
 assert.match(src,/data-label="生效日期"[^>]*className="nowrap">\{date\(row\.effective_date\)\}\{row\.effective_date>taipeiToday\(\)\?<small className="cy-hr-pending">待生效<\/small>/);
 assert.match(src,/data-label="異動日期" className="nowrap"/);
 const css=read('src/runtime/modules/hr-operational.css');
 const block=css.slice(css.indexOf('.cy-hr-status-table{'),css.indexOf('/* 狀態異動：勾選才異動'));
 assert.match(block,/td\.nowrap\{white-space:nowrap/);
 assert.doesNotMatch(css,/\.cy-hr-status-table\s*\{[^}]*font-size/);
});

// ---- 5. shared UI ----
test('focus ring is one complete inset ring; search is compact; year picker shares MonthPicker; roster boundary and borders',()=>{
 const forms=read('src/ui/forms.css');const focus=forms.slice(forms.indexOf('.cy-input:focus'),forms.indexOf('.cy-input:disabled'));
 assert.match(focus,/outline: 2px solid var\(--cy-accent\)/);assert.match(focus,/outline-offset: -2px/);assert.doesNotMatch(focus,/box-shadow: 0 0 0 3px/);
 assert.match(read('src/ui/data/data-view.css'),/\.cy-data-search \{[^}]*max-width: 280px/);
 const picker=read('src/ui/forms/MonthPicker.tsx');assert.match(picker,/precision === "year"/);assert.match(picker,/cy-year-grid/);
 for(const f of ['HrLeavePanel','HrBonusPanel','MyProfilePage','HrPhase2aSettings']){const s=read('src/runtime/modules/'+f+'.tsx');assert.doesNotMatch(s,/>上一年<|>下一年<|>上個月<|>下個月</,f);assert.match(s,/precision="year"/,f)}
 const roster=read('src/runtime/modules/HrRosterPanel.tsx');
 assert.equal((roster.match(/dayClass\(d\)/g)||[]).length,4,'header day, weekday, every cell and 每日人力 share one class function');
 const css=read('src/runtime/modules/hr-phase2a.css');assert.doesNotMatch(css,/hr-group-start/);assert.doesNotMatch(css,/font-size:11px/);
 assert.match(read('src/app.css'),/tbody:last-of-type > tr:last-child > td \{ border-bottom: 0; \}/);
});

// ---- 6. review round (V0.29.1 follow-up) ----
test('roster: uniform fixed day columns that fit a 31-day month, 每日人力 wraps instead of widening',()=>{
 const css=read('src/runtime/modules/hr-phase2a.css'),tsx=read('src/runtime/modules/HrRosterPanel.tsx');
 const block=css.slice(css.indexOf('.hr-roster-table{--cy-roster-holiday'),css.indexOf('/* 國定假日／週末底色'));
 assert.match(block,/table-layout:fixed;width:100%;min-width:1100px/);
 assert.doesNotMatch(block,/min-width:38px|width:max-content/);
 assert.match(block,/\.hr-staffing td\{font-size:14px;[^}]*white-space:normal/);
 assert.match(tsx,/<colgroup><col className="hr-col-title"\/><col className="hr-col-name"\/>\{dates\.map\(d=><col key=\{d\}\/>\)\}<col className="hr-col-note"\/><\/colgroup>/);
 assert.match(block,/height:40px;font-size:15px/);
});
test('money: a zero deduction is 0, never −0 or $-0, in every HR formatter',()=>{
 for(const f of ['HrOperationalPage','MyProfilePage','HrPayrollDetail','HrBonusPanel','HrSalaryOverview','HrPayrollMonthly']){
  const src=read('src/runtime/modules/'+f+'.tsx');const line=src.split('\n').find(l=>/^const money\s*=/.test(l));
  assert.match(line,/\(\w+\|\|0\)\.toLocaleString/,f+' normalises -0');
 }
 for(const f of ['HrPayrollMonthly','HrPayrollDetail']){const src=read('src/runtime/modules/'+f+'.tsx');assert.match(src,/const minus=\(v:number\)=>v\?'−'\+money\(v\)\.slice\(1\):'0'/,f);assert.doesNotMatch(src,/'−'\+money\(run\.deductions\)|−\{money\(summary/,f)}
 assert.equal((-0||0).toLocaleString('zh-TW'),'0');
});
test('salary dialog: no grey notice, comparison table with highlight, 實領 checkbox, 刪除此筆 only when editing',()=>{
 const src=read('src/runtime/modules/HrSalaryDialog.tsx'),page=read('src/runtime/modules/HrOperationalPage.tsx');
 assert.doesNotMatch(src+page,/本視窗為薪資設定異動/);assert.doesNotMatch(src,/cy-hr-salary-current/);
 assert.match(src,/showCloseButton=\{false\}/);assert.match(src,/＋ 新增津貼/);assert.match(src,/約定實領（勞保、就保、健保自付額由公司負擔，系統每月自動計算）/);
 assert.match(src,/\{edit\?<button type="button" className="cy-op-button danger cy-hr-salary-delete"[\s\S]*?刪除此筆<\/button>:null\}/);
 assert.match(src,/cy-hr-salary-changed/);assert.match(read('src/runtime/modules/hr-operational.css'),/\.cy-hr-salary-changed\{background:var\(--cy-warning-soft\)\}/);
 assert.match(page,/\['生效日','異動內容','薪資內容','原因','操作'\]/);
});
test('settings, attendance, leave and phone fixes are in place',()=>{
 const s=read('src/runtime/modules/HrPayrollSettings.tsx');assert.equal((s.match(/empty=\{loaded&&/g)||[]).length,1,'法定級距 is one table (V0.33.21), one empty message');
 assert.match(read('src/runtime/modules/HrAttendancePanel.tsx'),/<option value="">無員工<\/option>/);
 const roster=read('src/runtime/modules/HrRosterPanel.tsx');
 assert.match(roster,/\.name\?\?"無門市"/);
assert.match(roster,/beforeSearch=\{<div className="hr-roster-heading">[\s\S]*?<MonthPicker variant="title"[\s\S]*?before=\{[\s\S]*?<OverflowMenu[\s\S]*?triggerText=\{storeName\}[\s\S]*?after=\{<><span className="hr-roster-heading-text">班表<\/span>/);
 assert.match(roster,/<th rowSpan=\{2\}>人員姓名<\/th>/);
 const leave=read('src/runtime/modules/HrLeavePanel.tsx');assert.doesNotMatch(leave,/"／"\+period/);assert.match(leave,/" "\+period/);
 const op=read('src/runtime/modules/HrOperationalPage.tsx');assert.equal((op.match(/data-label="異動日期" className="nowrap" data-priority="wide"/g)||[]).length,2,'日期 cell spans the card so no blank block appears beside it');
 const flow=read('src/runtime/modules/hr-payroll-flow.css');assert.match(flow,/\.cy-hr-profile-form \.cy-entry-table td\[data-entry-label\]\{grid-template-columns:minmax\(0,1fr\)\}/);assert.match(flow,/grid-template-areas:"d b" "p p" "a a" "r r"!important/);
 assert.match(read('src/runtime/modules/HrPayrollProfileEditor.tsx'),/cy-hr-profile-form/);
});


test("roster quick picker and staff table use agreed compact controls",()=>{
 const roster=read("src/runtime/modules/HrRosterPanel.tsx"),css=read("src/runtime/modules/hr-phase2a.css");
 const picker=roster.slice(roster.indexOf('<Dialog open={cell!==null}'),roster.indexOf('<Dialog dismissible={false} showCloseButton={false} open={staff'));
 assert.match(picker,/size="small"/);assert.match(picker,/<h3>上班<\/h3>/);assert.match(picker,/<h3>休假<\/h3>/);assert.match(picker,/<h3>請假<\/h3>/);assert.match(picker,/<h3>備註<\/h3>/);assert.match(picker,/例休日/);assert.doesNotMatch(picker,/例假日|休假日/);assert.match(picker,/<Stepper className="hr-cell-stepper" label="切換日期" previousLabel="前一天" nextLabel="後一天"/);assert.doesNotMatch(picker,/<MonthPicker/);assert.match(picker,/aria-pressed=\{showAllLeave\}[\s\S]*?>其他假別</);assert.match(picker,/className="hr-cell-actions"/);assert.match(picker,/套用並下一格/);assert.match(picker,/aria-label="備註"/);assert.doesNotMatch(picker,/註記|EntryFields/);
 assert.match(roster,/<th aria-label="拖拉排序"><\/th><th className="hr-staff-center">項次<\/th><th className="hr-staff-center">員工編號<\/th><th>姓名<\/th><th>職稱<\/th>/);
 assert.match(roster,/title="門市人員設定" size="medium"/);
 assert.match(roster,/const movable=staff\.length>1/);
 assert.doesNotMatch(roster,/sameGroup|old\[from\]\.job_title_id/);
 assert.match(roster,/<td className="hr-staff-center">\{i\+1\}<\/td>/);
 assert.match(css,/vertical-align:middle;text-align:left;padding:6px 8px/);
});


test("roster draft off classification and repeat choice retain existing next cells",()=>{
 const roster=read("src/runtime/modules/HrRosterPanel.tsx"),css=read("src/runtime/modules/hr-phase2a.css");
 assert.match(roster,/if\(!existing\)\{setChoice\(choice\);if\(choice.kind==="hours"\)setHours\(hours\);\}/);
 assert.match(roster,/classifyRoster\(input,context.previousRegular/);
 assert.match(roster,/if\(staff.skip_roster_checks===1\)return ""/);
 assert.match(roster,/classified==="regular_off"\?"例":classified==="rest_day"\?"休":""/);
 assert.match(roster,/classificationMonth:data.month/);
 assert.match(roster,/value\?\.kind==="leave"\|\|value\?\.kind==="off"&&value.off_mark!=="x"\?"hr-roster-off"/);
 assert.match(css,/\.hr-cell-actions\{display:flex;justify-content:flex-end/);
 assert.match(css,/\.hr-cell-grid\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);assert.match(css,/@media \(max-width:640px\)\{\.hr-cell-grid\{grid-template-columns:repeat\(3,/);
 assert.match(css,/td\.hr-roster-off::before\{[^}]*pointer-events:none;[^}]*clip-path:polygon\(0 0,/);
});

test("roster heading, name column and staffing row have stronger section dividers",()=>{
 const css=read("src/runtime/modules/hr-phase2a.css");
 assert.ok(css.includes('thead tr:first-child>th[rowspan]'));
 assert.ok(css.includes('thead tr:last-child>th'));
 assert.ok(css.includes('tbody>tr>th[scope="row"]'));
 assert.ok(css.includes('tbody>tr>th[colspan="2"]'));
 assert.ok(css.includes('tbody>tr.hr-staffing>*{border-top:var(--hr-roster-divider)}'));
 assert.ok(css.includes('tbody>tr.hr-staffing>*{border-bottom:var(--hr-roster-divider)}'));
});

test("roster holiday columns, center alignment and settings shortcut",()=>{
 const roster=read("src/runtime/modules/HrRosterPanel.tsx"),css=read("src/runtime/modules/hr-phase2a.css");
 assert.match(roster+read("src/runtime/modules/hr-roster-view.ts"),/holidays.has\(d\)\?"hr-national-holiday "/);
 assert.doesNotMatch(roster,/每日人力為全門市|<small>\{holidays.get\(d\)\}/);
 assert.match(roster,/<HrSettingsButton holidayYear=/);
 assert.match(css,/td.hr-national-holiday\{background-color:/);
 assert.match(css,/td\.hr-roster-leave-pending\{background-color:var\(--cy-warning-soft\)\}/);
 assert.match(css,/\.hr-roster-cell\.hr-leave-pending\{background:transparent;/);
 assert.match(css,/align-items:center;justify-content:center;text-align:center/);
 const settings=read("src/runtime/modules/HrPhase2aSettings.tsx");
 assert.match(settings,/\["","項次","名稱",/);
 assert.match(settings,/method:"PUT",json:\{ids:next.map/);
 assert.doesNotMatch(settings,/<Field label="排序"/);
 assert.match(settings,/<ReorderHandle/);
 assert.match(settings,/<th className="cy-hrs-seq">項次<\/th><th>名稱<\/th><th className="cy-hrs-date">日期<\/th><th>備註<\/th>/);
 assert.match(read("src/runtime/modules/HrPayrollSettings.tsx"),/formatDateTime\(r\.state\.success_at\)/);
});

test("roster text settings, monthly notes and every leave diagonal",()=>{
 const ui=read("src/runtime/modules/HrRosterPanel.tsx"),css=read("src/runtime/modules/hr-phase2a.css");
 assert.match(ui,/value\?\.kind==="leave"\|\|value\?\.kind==="off"&&value.off_mark!=="x"/);
 assert.match(ui,/"國":"國定假日"/);
 assert.ok(ui.indexOf('<section aria-label="休假">')<ui.indexOf(">不用來</button>")&&ui.indexOf(">不用來</button>")<ui.indexOf('<section aria-label="請假">'));
 assert.match(ui,/noteItems.length<MAX_ROSTER_NOTES/);
 assert.match(ui,/item.prefix===null&&!locked\?<span className="no-print hr-roster-note-del"><IconButton variant="table" tone="danger" icon=\{Icons.remove\}/);
 assert.match(ui,/className="hr-roster-rules">\{rules\}/);
 assert.match(ui,/staff.name\+"本月備註"/);
 assert.match(css,/\.hr-roster-note-item\{display:grid/);
 assert.match(read("src/runtime/modules/HrSettingsButton.tsx"),/label:"預設文字"/);
 assert.match(read("src/runtime/modules/HrRosterTextSettings.tsx"),/storeIds.includes\(s.id\)/);
});

test("roster autosave serializes and acknowledges only submitted revisions; staffing and notes layout",()=>{
 const ui=read("src/runtime/modules/HrRosterPanel.tsx"),css=read("src/runtime/modules/hr-phase2a.css");
 assert.match(ui,/sentChanges\[key\]!==value/);
 assert.match(ui,/current.noteItems===sentNotes\?next.noteItems:current.noteItems/);
 assert.match(ui,/if\(saveLane.current\)\{saveAgain.current=true/);
 assert.match(ui,/onBlur=\{\(\)=>void submit\(\)\}/);
 assert.match(ui,/className="hr-roster-text-grid"/);assert.match(css,/grid-template-columns:minmax\(0,1fr\) minmax\(0,2fr\)/);
 assert.match(ui,/className="hr-staffing-line"/);
 assert.match(read("src/runtime/modules/hr-roster-print.ts"),/hr-roster-blank/);
 const save=ui.slice(ui.indexOf(" async function saveSnapshot"),ui.indexOf(" async function chooseMonth"));
 assert.doesNotMatch(save,/await reload\(|setLoading\(true\)|setData\(null\)/);
});
test('roster: 每日門市人力 counts only 店長 and 門市',()=>{
 const roster=read('src/runtime/modules/HrRosterPanel.tsx');
 assert.match(roster,/<th colSpan=\{2\}>每日門市人力<\/th>/);
 assert.match(roster,/STORE_STAFF_TITLES=new Set\(\["店長","門市"\]\)/);
 assert.match(roster,/STORE_STAFF_TITLES\.has\(e\.job_title_name\?\?""\)\|\|x\.store_support===1/);
 assert.match(roster,/<small className="hr-store-support">門<\/small>/);
 assert.equal((roster.match(/hr-store-support/g)||[]).length,2,'badge on screen and in the print copy');
 assert.match(roster,/label="支援門市"/);
 assert.match(roster,/hr-cell-grid/);assert.match(roster,/aria-pressed=\{showAllLeave\}/);
 assert.doesNotMatch(roster,/ExpandToggle|precision="day"/);
});
test('法定級距: one table, one row per item (status and current version together)',()=>{
 const s=read('src/runtime/modules/HrPayrollSettings.tsx');
 assert.match(s,/<SettingsTable stacked label="法定級距" head=/);
 assert.doesNotMatch(s,/法定級距更新狀態|法定級距版本/);
 assert.match(s,/rows\.map\(r=><tr key=\{r\.kind\}>/);
});

test('列印班表的注意事項跟螢幕同字級同斷行，員工簽名橫排在下面（使用者 2026-12-28）',()=>{
 const print=readFileSync(new URL('../src/runtime/modules/hr-roster-print.ts',import.meta.url),'utf8'),css=readFileSync(new URL('../src/runtime/modules/hr-phase2a.css',import.meta.url),'utf8');
 assert.match(print,/rules\.scrollWidth/);assert.match(print,/RULES_SIZE = 14, RULES_MIN_SIZE = 13/);assert.match(css,/hr-roster-sign-block\{grid-column:1\/-1/);
 assert.match(css,/\.hr-roster-rules\{display:block;font-size:calc\(var\(--hr-roster-print-rules,14px\)/);
});
