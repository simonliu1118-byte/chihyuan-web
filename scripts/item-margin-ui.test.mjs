import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,rmSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const folder=mkdtempSync('node_modules/.margin-ui-');
const stubs={
 react:'export const cloneElement=(node,props)=>({...node,props:{...node.props,...props}});export const isValidElement=node=>!!node?.props;export const useState=(...a)=>globalThis.marginHost.useState(...a);export const useEffect=(...a)=>globalThis.marginHost.useEffect(...a);export const useLayoutEffect=()=>{};export const useId=()=>0;export const useRef=()=>({current:null});',
 '../../api/item-runtime-client':'export const loadItemMargin=(...a)=>globalThis.marginLoad(...a);',
 '../../../ui/feedback/FeedbackProvider':'export const FeedbackBanner=()=>null;export const useFeedbackMessage=()=>[null,()=>{},()=>{},"danger"];',
};
let ItemMarginPanel,ItemSheet,OnlineMarginTables,activityFeeText;
try{
 await build({entryPoints:['src/runtime/modules/item/ItemMarginPanel.tsx','src/runtime/modules/item/ItemSheet.tsx','src/runtime/modules/item/OnlineMarginTables.tsx'],outdir:folder,bundle:true,platform:'node',format:'esm',outExtension:{'.js':'.mjs'},packages:'external',loader:{'.css':'empty'},plugins:[{name:'margin-ui-boundaries',setup(b){b.onResolve({filter:/.*/},a=>a.path in stubs?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path]}));}}]});
 ({ItemMarginPanel}=await import(pathToFileURL(process.cwd()+'/'+folder+'/ItemMarginPanel.mjs')));
 ({ItemSheet}=await import(pathToFileURL(process.cwd()+'/'+folder+'/ItemSheet.mjs')));
 ({OnlineMarginTables,activityFeeText}=await import(pathToFileURL(process.cwd()+'/'+folder+'/OnlineMarginTables.mjs')));
}finally{rmSync(folder,{recursive:true,force:true})}
const walk=n=>Array.isArray(n)?n.flatMap(walk):!n||typeof n!=='object'?[]:[n,...walk(n.props?.children)];
const result=(id,revision=1)=>({itemId:id,revision,baseUnit:'個',originalCost:'100',costTaxMode:'exclusive',payment:'105.00',inputTax:'5.00',netCost:'100.00',costStatus:null,rows:[]});

// Text of a rendered node; pure function components are expanded, dialog buttons stay as [label].
const flat=n=>{if(n==null||n===false||n===true)return '';if(typeof n==='string'||typeof n==='number')return String(n);if(Array.isArray(n))return n.map(flat).join('');
 if(typeof n.type==='function'){return n.type.name==='MarginDialogButton'?'['+n.props.label+']':flat(n.type(n.props))}return flat(n.props?.children)};

test('margin panel renders the parent saved-item response without another transport or editable inputs',()=>{
 globalThis.marginLoad=()=>{throw Error('duplicate product read')};
 try {
  const tree=ItemMarginPanel({result:{...result(2,2),netCost:'150.00',rows:[{channel:'wholesale',unit:'盒',price:'110',netCost:'120.25',status:null,exclusive:{netSales:'110.00',grossProfit:'-10.25',grossMarginPercent:'-9.32',negative:true},inclusive:null},{channel:'clinic',unit:'盒',price:null,netCost:'120.25',status:'未設定售價',exclusive:null,inclusive:null}]}});
 const card=walk(tree).find(n=>n.props['aria-label']==='毛利計算成本');
  assert.match(flat(card),/毛利計算成本\$150\.00/);assert.ok(!/原始進價|成本稅別/.test(flat(card)));
  const text=flat(tree);
  assert.ok(text.includes('批發（盒）'));assert.ok(text.includes('−$10.25（−9.32%）'));assert.ok(text.includes('未設定售價'));assert.ok(!text.includes('完整'));
  assert.ok(text.includes('[毛利計算說明]'));
  assert.equal(walk(tree).filter(n=>['input','select','textarea'].includes(n.type)).length,0);
  assert.equal(walk(tree).filter(n=>n.props?.title!=null&&typeof n.type==='string').length,0,'no hover titles');
 } finally {delete globalThis.marginLoad;}
});

const rowOf=(tree,label)=>walk(tree).find(n=>n.props?.label===label);
test('website tax field retains three explicit choices and allows old missing tax to stay blank',()=>{
 const draft={itemNo:'TEST',name:'合成',baseUnit:'個',cost:'100',costTaxMode:null,unitConversions:[],wholesalePrices:[],onlinePrices:[]};
 const sheet=ItemSheet({item:draft,draft,editing:true,busy:false,canViewCost:true,platforms:[],onPatch:()=>{}});
 const row=rowOf(sheet,'成本稅別');assert.ok(row);
 const select=walk(row.props.children).find(n=>n.type==='select');
 assert.equal(select.props.value,'');
 const options=walk(select).filter(n=>n.type==='option');assert.deepEqual(options.map(n=>n.props.value),['','inclusive','exclusive','no_tax']);assert.equal(options[0].props.disabled,true);
 assert.deepEqual(options.slice(1).map(n=>n.props.children),['含稅','未稅（外加）','不計稅']);
});

test('without cost permissions both master cost cells are excluded',()=>{
 const item={itemNo:'TEST',name:'合成',baseUnit:'個',cost:'987.65',costTaxMode:'exclusive',unitConversions:[],wholesalePrices:[],onlinePrices:[]};
 for (const editing of [false,true]) {
  const sheet=ItemSheet({item,draft:item,editing,creating:false,busy:false,canViewCost:false,categories:[],platforms:[],onPatch:()=>{}});
  assert.ok(!rowOf(sheet,'標準進價')&&!rowOf(sheet,'成本稅別'));
 }
});

test('comparison is one matrix with a two-level row header; tier-only and tier+coupon rows come from the worker output',()=>{
 const pt=(amount,pct)=>({netSales:'200.00',contributionAmount:amount,contributionMarginPercent:pct,negative:amount.startsWith('-')});
 const ep=(amount,pct)=>({coupon:'券',orderAmount:'600',discountRatio:'3.33',itemDiscount:'10.00',theoretical:false,result:pt(amount,pct)});
 const tier=(quantity,discount,only,lo,hi)=>({quantity,discount,tierOnly:pt(...only),minimum:ep(...lo),maximum:ep(...hi),coupons:[{name:'600折20',minimum:ep(...lo),maximum:ep(...hi)}]});
 const t2=tier(2,'9.5',['90.00','45.00'],['80.00','40.00'],['88.00','44.00']),t3=tier(3,'9',['70.00','35.00'],['-5.10','-4.20'],['60.00','30.00']);
 const only=tier(1,'10',['100.00','50.00'],['95.00','47.00'],['0.85','0.70']);
 const coupon={name:'600折20',method:'fixed',value:'20',threshold:'600',cap:null};
 const rules={basicFees:[],activityFees:[],shipping:{enabled:false,carrier:'',amount:'0'},tiers:[{quantity:2,discount:'9.5'},{quantity:3,discount:'9'}],coupons:[coupon]};
 const p={platformId:3,name:'合成平台',price:'300',status:null,categoryFee:null,rules,basic:pt('130.00','65.00'),activity:pt('120.00','60.00'),basicShipping:null,shipping:null,
  basicTiers:[t2,t3],tiers:[t2,t3],couponOnlyBasic:only,couponOnly:only};
 const tree=OnlineMarginTables({platforms:[p]});const matrix=walk(tree).find(n=>n.type==='table'&&n.props['aria-label']==='網路平台毛利比較');assert.ok(matrix);
 const rows=walk(matrix).filter(n=>n.type==='tr').map(tr=>walk(tr.props.children).filter(n=>n.type==='th'||n.type==='td').map(flat));
 const labels=rows.flat();
 for(const l of ['商品','平台費用','折扣','毛利','售價','品類','基本費率','活動費率','賣家運費','滿件折扣','優惠券','無折扣','最大滿件折扣','滿件＋優惠券'])assert.ok(labels.includes(l),l);
 assert.equal(labels.filter(l=>l==='扣基本').length,3);assert.equal(labels.filter(l=>l==='扣基本＋活動').length,3);
 const groupCells=walk(matrix).filter(n=>n.type==='th'&&n.props.rowSpan);assert.deepEqual(groupCells.map(n=>[flat(n),n.props.rowSpan]),[['商品',2],['平台費用',3],['折扣',2],['毛利',6],['無折扣',2],['最大滿件折扣',2],['滿件＋優惠券',2]]);
 const line=label=>rows.filter(r=>r.includes(label)).map(r=>r.at(-1));
 assert.deepEqual(line('扣基本'),['$130.00（65.00%）','$70.00（35.00%）','−$5.10（−4.20%）～$88.00（44.00%）']);
 assert.deepEqual(line('扣基本＋活動'),['$120.00（60.00%）','$70.00（35.00%）','−$5.10（−4.20%）～$88.00（44.00%）']);
 assert.ok(flat(tree).includes('2 段（9.5 折～9 折）'));assert.ok(flat(tree).includes('滿 $600 折 $20'),'single coupon text is shown inline');
 assert.ok(flat(tree).includes('[合成平台毛利明細]')&&flat(tree).includes('[合成平台滿件折扣清單]'));
 assert.equal(walk(tree).filter(n=>n.props?.title!=null&&typeof n.type==='string').length,0);
});

test('Shopee and Mo+ dropdowns are optional, isolated and unavailable before category settings; one missing category hides only its platform',()=>{
 const item={itemNo:'TEST',name:'合成',baseUnit:'個',cost:'100',costTaxMode:'exclusive',unitConversions:[],wholesalePrices:[],onlinePrices:[],platformFeeCategories:[{platformId:2,categoryId:'mo-only'}]};
 const platforms=[{id:1,name:'可改名的平台',isActive:true,feeCategories:[]},{id:2,name:'MO',isActive:true,feeCategories:[{id:'mo-only',name:'Mo+專屬'}]},{id:3,name:'酷澎',isActive:true,feeCategories:[]}];
 let patch;const sheet=ItemSheet({item,draft:item,editing:true,creating:false,busy:false,canViewCost:true,categories:[],platforms,onPatch:v=>{patch=v}});
 const shopee=rowOf(sheet,'蝦皮品類'),mo=rowOf(sheet,'Mo+品類');
 const selectOf=field=>walk(field.props.children).find(n=>n.type==='select');
 assert.ok(!shopee.props.required&&!mo.props.required);assert.equal(selectOf(shopee).props.disabled,true);assert.equal(selectOf(mo).props.disabled,false);
 assert.deepEqual(walk(selectOf(mo)).filter(n=>n.type==='option').map(n=>n.props.value),['','mo-only']);
 assert.equal(rowOf(sheet,'酷澎品類'),undefined);
 selectOf(mo).props.onChange({target:{value:''}});assert.deepEqual(patch.platformFeeCategories,[]);
const point={netSales:'200.00',contributionAmount:'100.00',contributionMarginPercent:'50.00',negative:false};
 const tree=OnlineMarginTables({platforms:[{platformId:1,name:'蝦皮',price:'300',status:'請先選擇品類',rules:{},tiers:[]},{platformId:2,name:'Mo+',price:'300',status:null,rules:{basicFees:[],activityFees:[],shipping:{enabled:false},tiers:[],coupons:[]},basic:point,activity:point,tiers:[]}]});
 const matrix=walk(tree).filter(n=>n.type==='table'&&n.props['aria-label']==='網路平台毛利比較');assert.equal(matrix.length,1);
 const rows=walk(matrix[0]).filter(n=>n.type==='tr').map(tr=>walk(tr.props.children).filter(n=>n.type==='th'||n.type==='td').map(flat));
 const rowOfLabel=l=>rows.find(r=>r.includes(l));
 const base=rowOfLabel('扣基本'),at=base.indexOf('扣基本');
 assert.equal(rowOfLabel('品類')[1],'請先選擇品類');assert.equal(base[at+1],'—');assert.equal(base[at+2],'$100.00（50.00%）');
 assert.ok(!flat(tree).includes('蝦皮[')&&!flat(tree).includes('[蝦皮毛利明細]'),'unusable platform has no 明細 button');
});

test('活動費率列：品類有活動時費率時寫出活動時改用的費率，留空或相同時只列活動費用（V0.33.35）',()=>{
 const rules={activityFees:[{name:'活動B',method:'percent',value:'2',minimum:null,maximum:null}]};
 const fee={id:'c',name:'保健用品',method:'percent',value:'12',minimum:null,maximum:null};
 assert.equal(activityFeeText({rules,categoryFee:{...fee,activityValue:'13'}}),'保健用品活動時改 13% ＋ 活動B 2%');
 assert.equal(activityFeeText({rules,categoryFee:fee}),'活動B 2%');
 assert.equal(activityFeeText({rules,categoryFee:{...fee,activityValue:null}}),'活動B 2%');
 assert.equal(activityFeeText({rules,categoryFee:{...fee,activityValue:'12'}}),'活動B 2%');
});

test('有出貨方式時格子顯示最差～最好，賣家運費列寫出貨方式，平台名稱旁有「出貨」按鈕（V0.33.36）',()=>{
 const pt=(amount,pct,by)=>({netSales:'285.71',contributionAmount:amount,contributionMarginPercent:pct,negative:false,...(by?{byDelivery:by}:{})});
 const by=(a,b)=>[{name:'超商取貨',netSales:'285.71',contributionAmount:a,contributionMarginPercent:'10.00',negative:false},{name:'宅配',netSales:'285.71',contributionAmount:b,contributionMarginPercent:'20.00',negative:false}];
 const rules={basicFees:[],activityFees:[],shipping:{enabled:false,carrier:'',amount:'0'},deliveryMethods:[{name:'超商取貨',feePercent:'6',shippingFee:'45',freeThreshold:null},{name:'宅配',feePercent:'0',shippingFee:'65',freeThreshold:'490'}],tiers:[],coupons:[]};
 const only={quantity:1,discount:'10',tierOnly:pt('107.71','10.00',by('107.71','130.92')),minimum:null,maximum:null,coupons:[]};
 const p={platformId:2,name:'Mo+',price:'300',status:null,categoryFee:null,rules,basic:pt('107.71','10.00',by('107.71','130.92')),activity:pt('100.00','10.00',by('100.00','120.00')),basicShipping:null,shipping:null,basicTiers:[only],tiers:[only]};
 const tree=OnlineMarginTables({platforms:[p]});const text=flat(tree);
 assert.ok(text.includes('$107.71（10.00%）～$130.92（20.00%）'),text);
 assert.ok(text.includes('超商取貨 抽 6%、運費 $45；宅配 滿 $490 付運費 $65'),'賣家運費列');
 const deep=n=>Array.isArray(n)?n.flatMap(deep):!n||typeof n!=='object'?[]:typeof n.type==='function'&&n.type.name!=='MarginDialogButton'?deep(n.type(n.props)):[n,...deep(n.props?.children)];
 assert.ok(text.includes('[Mo+出貨方式毛利]'));
 const button=deep(tree).find(n=>n.type?.name==='MarginDialogButton'&&n.props.label==='Mo+出貨方式毛利');assert.ok(button);
 const detail=flat(button.props.children);
 for(const t of ['超商取貨','宅配','無折扣・扣基本','無折扣・扣基本＋活動','$130.92（20.00%）','$120.00（20.00%）','湊單'])assert.ok(detail.includes(t),t);
 // 沒有出貨方式的平台沒有這顆按鈕、格子是單一數字
 const plain={...p,rules:{...rules,deliveryMethods:[]},basic:pt('130.00','65.00'),activity:pt('120.00','60.00')};
 const t2=OnlineMarginTables({platforms:[plain]});assert.ok(!flat(t2).includes('出貨方式毛利'));assert.ok(flat(t2).includes('不負擔'));
});
