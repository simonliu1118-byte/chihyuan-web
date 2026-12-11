import test from 'node:test';
import assert from 'node:assert/strict';
import {compiled} from './test-support/hr-ui-fixture.mjs';
const {salaryDiff,salaryDiffs,salarySummary,salaryHeadline,salaryContent}=await compiled('src/runtime/modules/hr-salary-diff.ts');
const {salaryAmendmentDraft,salaryEditDraft}=await compiled('src/runtime/modules/hr-salary-draft.ts');
const rec=(patch={})=>({effective_date:'2026-01-01',payment_type:'monthly',base_amount:60000,net_guaranteed:0,attendance_amount:0,allowances:[],...patch});
const allowance=(id,name,amount,regular=1)=>({item_type_id:id,item_name:name,amount,is_regular:regular});
test('異動內容: 起薪、本薪、全勤、津貼、實領、時薪與無變動',()=>{
 assert.equal(salaryDiff(null,rec({base_amount:30000})),'起薪 月薪 30,000');
 assert.equal(salaryDiff(rec(),rec({base_amount:70000})),'本薪 60,000 → 70,000');
 assert.equal(salaryDiff(rec(),rec({attendance_amount:2000})),'全勤 新增 2,000');
 assert.equal(salaryDiff(rec({attendance_amount:2000}),rec()),'全勤 取消');
 assert.equal(salaryDiff(rec({attendance_amount:2000}),rec({attendance_amount:3000})),'全勤 2,000 → 3,000');
 assert.equal(salaryDiff(rec(),rec({allowances:[allowance(1,'職務津貼',3513)]})),'職務津貼 新增 3,513');
 assert.equal(salaryDiff(rec({allowances:[allowance(1,'職務津貼',3513)]}),rec()),'職務津貼 取消');
 assert.equal(salaryDiff(rec({allowances:[allowance(1,'職務津貼',3468)]}),rec({allowances:[allowance(1,'職務津貼',3513)]})),'職務津貼 3,468 → 3,513');
 assert.equal(salaryDiff(rec(),rec({net_guaranteed:1})),'改為實領');assert.equal(salaryDiff(rec({net_guaranteed:1}),rec()),'取消實領');
 assert.equal(salaryDiff(rec(),rec({payment_type:'hourly',base_amount:200})),'改為時薪 200');
 assert.equal(salaryDiff(rec({payment_type:'hourly',base_amount:200}),rec({payment_type:'hourly',base_amount:220})),'時薪 200 → 220');
 assert.equal(salaryDiff(rec(),rec()),'無變動');
 assert.equal(salaryDiff(rec({allowances:[allowance(1,'職務津貼',500,0)]}),rec({allowances:[allowance(1,'職務津貼',500,1)]})),'職務津貼 改為經常性');
 assert.equal(salaryDiff(rec({net_guaranteed:1}),rec({payment_type:'hourly',base_amount:200})),'改為時薪 200、取消實領');
});
test('多項異動以「、」串接，舊資料沒有全勤／實領欄位也能比較，清單由新到舊',()=>{
 assert.equal(salaryDiff(rec({base_amount:60000,attendance_amount:2000}),rec({base_amount:70000,attendance_amount:3000,allowances:[allowance(2,'伙食津貼',2400)],net_guaranteed:1})),'本薪 60,000 → 70,000、全勤 2,000 → 3,000、伙食津貼 新增 2,400、改為實領');
 assert.equal(salaryDiff({effective_date:'x',payment_type:'monthly',base_amount:1,allowances:[]},{effective_date:'y',payment_type:'monthly',base_amount:1,allowances:[]}),'無變動');
 assert.deepEqual(salaryDiffs([rec({effective_date:'2026-06-01',base_amount:70000}),rec({effective_date:'2026-01-01'})]),['本薪 60,000 → 70,000','起薪 月薪 60,000']);
});
test('摘要與完整內容：零的部分省略，非經常性津貼與實領在完整內容',()=>{
 assert.equal(salarySummary(rec({base_amount:70000,attendance_amount:2000,allowances:[allowance(1,'職務津貼',3513),allowance(2,'獎勵',100,0)]})),'月薪 70,000 元＋全勤 2,000 元＋經常性津貼 3,513 元');
 assert.equal(salarySummary(rec({payment_type:'hourly',base_amount:200})),'時薪 200 元');
 assert.equal(salaryContent(rec({base_amount:70000,net_guaranteed:1,allowances:[allowance(2,'獎勵',100,0)]})),'月薪 70,000 元＋非經常性津貼 100 元・實領');
});
test('卡片摘要：無「元」、津貼不分經常性字樣、時薪',()=>{
 assert.equal(salaryHeadline(rec({base_amount:70000,attendance_amount:2000,allowances:[allowance(1,'職務津貼',3513)]})),'月薪 70,000＋全勤 2,000＋津貼 3,513');
 assert.equal(salaryHeadline(rec({payment_type:'hourly',base_amount:200})),'時薪 200');
});
test('新增預填目前生效紀錄（含全勤與實領），修改預填該筆，皆不改動原紀錄',()=>{
 const records=[rec({effective_date:'2027-01-01',base_amount:90000}),rec({effective_date:'2026-01-01',attendance_amount:2000,net_guaranteed:1,allowances:[{item_type_id:7,item_name:'職務津貼',amount:300,is_regular:1}]})];
 const before=JSON.stringify(records),draft=salaryAmendmentDraft(records,'2026-11-15');
 assert.deepEqual(draft.form,{effectiveDate:'2026-11-15',paymentType:'monthly',baseAmount:'60000',attendanceAmount:'2000',netGuaranteed:true});
 assert.deepEqual(draft.allowances,[{itemTypeId:'7',amount:'300',isRegular:true}]);
 const edit=salaryEditDraft(records[1]);assert.equal(edit.form.effectiveDate,'2026-01-01');assert.equal(edit.form.attendanceAmount,'2000');
 assert.equal(JSON.stringify(records),before);
 assert.equal(salaryAmendmentDraft([],'2026-11-15').form.netGuaranteed,false);
 assert.equal(salaryAmendmentDraft([rec({payment_type:'hourly',base_amount:200,net_guaranteed:1})],'2026-11-15').form.netGuaranteed,false);
});
