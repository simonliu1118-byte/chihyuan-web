// OrderingSourceChips (加入叫貨單 / 進貨輔助): only the 8 most recent vendors are chips, the selected one always shows,
// search covers every vendor, and the 全部廠商 list holds them all (user 2026-12-21).
import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
const out=await build({entryPoints:["src/ui/OrderingSourceChips.tsx"],bundle:true,write:false,platform:"node",format:"esm",tsconfigRaw:"{}",jsx:"transform",jsxFactory:"__jsx",banner:{js:"const __jsx=(type,props,...children)=>({type,props:{...props,children}});"},packages:"external",plugins:[{name:"stub",setup(b){
 b.onResolve({filter:/^react$/},()=>({path:"react",namespace:"stub"}));b.onLoad({filter:/.*/,namespace:"stub"},()=>({contents:"export const useState=v=>globalThis.__h.useState(v);export const useMemo=f=>f();export const useEffect=()=>{};export const useRef=current=>({current});"}));
 b.onLoad({filter:/\.css$/},()=>({contents:"",loader:"js"}));}}]});
const {OrderingSourceChips,VENDOR_CHIP_LIMIT}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const walk=n=>!n||typeof n!=="object"?[]:[n,...[n.props?.children].flat(Infinity).flatMap(walk)];
const text=n=>typeof n==="string"||typeof n==="number"?String(n):Array.isArray(n)?n.map(text).join(""):text(n?.props?.children??"");
const S=(id,name,kind="VENDOR",sortOrder=id)=>({id,name,kind,sortOrder,isActive:true,conditions:"",paymentTerms:"",note:""});
const vendors=Array.from({length:26},(_,i)=>S(100+i,"廠商"+String(i+1).padStart(2,"0")));
const sources=[S(1,"台北","GENERAL"),S(2,"定期中國貨","CN_REGULAR"),S(3,"自訂中國貨","CN_CUSTOM"),...vendors,{...S(999,"停用廠商"),isActive:false}];
function render(props,query=""){let state=query;globalThis.__h={useState:()=>[state,v=>{state=v}]};
 const tree=OrderingSourceChips({sources,value:0,onChange(){},...props});return {tree,nodes:walk(tree)}}
const chips=r=>r.nodes.filter(n=>n.type==="button").map(text);
test("without a search only the 8 most recent vendors are chips; company sources including 中國貨 stay",()=>{
 assert.equal(VENDOR_CHIP_LIMIT,8);
 const order=[125,124,110,111,112,113,114,115,116];
 const r=render({vendorOrder:order});
 assert.deepEqual(chips(r),["台北","定期中國貨","自訂中國貨",...order.slice(0,8).map(id=>sources.find(s=>s.id===id).name)]);
 assert.deepEqual(chips(render({})).slice(3),vendors.slice(0,8).map(v=>v.name),"empty vendorOrder falls back to sortOrder");
});
test("the selected vendor is always shown as a chip, even beyond the top 8",()=>{
 const r=render({value:120});const names=chips(r);
 assert.equal(names.length,3+8+1);assert.equal(names.at(-1),"廠商21");
});
test("search filters over all vendors and Enter picks the single match",()=>{
 const picked=[];const r=render({onChange:v=>picked.push(v)},"廠商2");
 assert.deepEqual(chips(r).slice(3),vendors.filter(v=>v.name.includes("廠商2")).map(v=>v.name));
 const one=render({onChange:v=>picked.push(v)},"26"),input=one.nodes.find(n=>n.props?.["aria-label"]==="搜尋廠商");
 input.props.onKeyDown({key:"Enter",preventDefault(){},stopPropagation(){}});assert.deepEqual(picked,[125]);
});
test("全部廠商 select lists every active vendor by name, placeholder first, and selects",()=>{
 const picked=[];const r=render({onChange:v=>picked.push(v),value:105});
 const select=r.nodes.find(n=>n.type==="select");assert.equal(select.props.className,"cy-op-input cy-source-chips-all");assert.equal(select.props.value,"105");
 const options=walk(select).filter(n=>n.type==="option");assert.equal(options[0].props.value,"");assert.equal(text(options[0]),"全部廠商");
 assert.equal(options.length,27);assert.equal(options.some(o=>text(o)==="停用廠商"),false);
 select.props.onChange({target:{value:"119"}});assert.deepEqual(picked,[119]);
 select.props.onChange({target:{value:""}});assert.deepEqual(picked,[119]);
});
