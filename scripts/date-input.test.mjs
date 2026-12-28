import {readFileSync} from "node:fs";
import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const pure=await build({entryPoints:['shared/date-input.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const dates=await import('data:text/javascript;base64,'+Buffer.from(pure.outputFiles[0].text).toString('base64'));
let drafts=[];
const code=await build({entryPoints:['src/ui/forms/DateInput.tsx'],bundle:true,write:false,format:'esm',platform:'node',loader:{'.css':'empty'},plugins:[{name:'date-field-boundary',setup(b){b.onResolve({filter:/^react(?:\/jsx-runtime)?$/},a=>({path:a.path,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:a.path==='react'?'export const useRef=v=>({current:v});export const useId=()=>"date";export const useEffect=()=>{};export const useLayoutEffect=()=>{};export const useState=v=>[v,x=>globalThis.dateDrafts.push(x)];':'export const jsx=(type,props)=>({type,props});export const jsxs=jsx;export const Fragment="fragment";'}))}}]});
const {DateInput}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].text).toString('base64'));
function field(){const changes=[];drafts=[];globalThis.dateDrafts=drafts;const root=DateInput({value:'2026-04-01',onChange:v=>changes.push(v)});return {root,input:root.props.children[0],changes}}
test('numeric date masks put separators back after a year-prefixed month/day replacement',()=>{
 assert.equal(dates.dateInputDisplay('20260424'),'2026/04/24');assert.equal(dates.dateInputDisplay('0424',true,'2026-11-01'),'2026/04/24');assert.equal(dates.dateInputDisplay('2026042',false),'2026/04/2');
});
test('real date input handlers normalize the reported 2026/0424 case immediately',()=>{
 const {input,changes}=field();input.props.onChange({currentTarget:{value:'2026/0424',selectionStart:9},nativeEvent:{inputType:'insertText'}});assert.equal(drafts.at(-1),'2026/04/24');assert.equal(changes.at(-1),'2026-04-24');
 input.props.onChange({currentTarget:{value:'２０２６０４２４',selectionStart:8},nativeEvent:{inputType:'insertText'}});assert.equal(changes.at(-1),'2026-04-24');
});
test('date copy/cut use selected digits and Backspace skips a separator instead of erasing it',()=>{
 const {input}=field();const node={value:'2026/04/24',selectionStart:5,selectionEnd:10};let copied;const e={currentTarget:node,clipboardData:{setData:(t,v)=>copied=v},preventDefault(){}};input.props.onCopy(e);assert.equal(copied,'0424');input.props.onCut(e);assert.equal(drafts.at(-1),'2026');
 node.selectionStart=8;node.selectionEnd=8;input.props.onKeyDown({...e,key:'Backspace',nativeEvent:{isComposing:false}});assert.equal(drafts.at(-1),'2026/02/4');
});
test('invalid numeric days do not become a valid saved value and density is configurable',()=>{
 const {input,changes,root}=field();input.props.onChange({currentTarget:{value:'20260230',selectionStart:8},nativeEvent:{inputType:'insertText'}});assert.equal(changes.at(-1),'');assert.equal(root.props['data-density'],'compact');assert.equal(DateInput({value:'',onChange(){},density:'regular'}).props['data-density'],'regular');
});


test('date validation prevents the native invalid bubble while marking its controlled invalid state',()=>{const {input}=field();let prevented=false;input.props.onInvalid({preventDefault(){prevented=true}});assert.equal(prevented,true);assert.equal(drafts.at(-1),true)});

test('shared year/month DateInput displays YYYY/MM and emits normalized calendar month',()=>{
 assert.equal(dates.parseMonthInput('2024/08'),'2024-08');
 assert.equal(dates.parseMonthInput('2024/13'),'');
 assert.equal(dates.monthInputDisplay('202408'),'2024/08');
 assert.equal(dates.shiftMonthInput('2024-12',1),'2025-01');
 const changes=[];globalThis.dateDrafts=[];
 const root=DateInput({value:'2024-05',precision:'month',onChange:v=>changes.push(v)});
 assert.equal(root.props['data-precision'],'month');
 const input=root.props.children[0];
 assert.equal(input.props.value,'2024/05');
 assert.equal(input.props.placeholder,'YYYY/MM');
 input.props.onChange({currentTarget:{value:'2024/08',selectionStart:7},nativeEvent:{inputType:'insertText'}});
 assert.equal(changes.at(-1),'2024-08');
 input.props.onChange({currentTarget:{value:'2024/13',selectionStart:7},nativeEvent:{inputType:'insertText'}});
 assert.equal(changes.at(-1),'');
});
test('year-or-month accepts a bare year for 學歷／工作經歷 periods',()=>{
 assert.equal(dates.parseYearOrMonthInput('2020'),'2020');assert.equal(dates.parseYearOrMonthInput('2020/05'),'2020-05');
 assert.equal(dates.parseYearOrMonthInput('2020/13'),'');assert.equal(dates.parseYearOrMonthInput('202'),'');
});

test("放日曆的表單，按鈕樣式不可套到日曆裡的每一天",()=>{
 const css=readFileSync("src/runtime/modules/erp-item-query.css","utf8");
 assert.doesNotMatch(css,/\.cy-erp-(dialog-dates|history-options) button/);
});
