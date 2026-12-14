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
let ItemMarginPanel,ItemSheet,OnlineMarginTables,feeBreakdown;
try{
 await build({entryPoints:['src/runtime/modules/item/ItemMarginPanel.tsx','src/runtime/modules/item/ItemSheet.tsx','src/runtime/modules/item/OnlineMarginTables.tsx'],outdir:folder,bundle:true,platform:'node',format:'esm',outExtension:{'.js':'.mjs'},packages:'external',loader:{'.css':'empty'},plugins:[{name:'margin-ui-boundaries',setup(b){b.onResolve({filter:/.*/},a=>a.path in stubs?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path]}));}}]});
 ({ItemMarginPanel}=await import(pathToFileURL(process.cwd()+'/'+folder+'/ItemMarginPanel.mjs')));
 ({ItemSheet}=await import(pathToFileURL(process.cwd()+'/'+folder+'/ItemSheet.mjs')));
 ({OnlineMarginTables,feeBreakdown}=await import(pathToFileURL(process.cwd()+'/'+folder+'/OnlineMarginTables.mjs')));
}finally{rmSync(folder,{recursive:true,force:true})}
const walk=n=>Array.isArray(n)?n.flatMap(walk):!n||typeof n!=='object'?[]:[n,...walk(n.props?.children)];
const result=(id,revision=1)=>({itemId:id,revision,baseUnit:'個',originalCost:'100',costTaxMode:'exclusive',payment:'105.00',inputTax:'5.00',netCost:'100.00',costStatus:null,rows:[]});

// Like walk, but pure function components (the platform cards) are expanded; dialog buttons stay as they are.
const deep=n=>Array.isArray(n)?n.flatMap(deep):!n||typeof n!=='object'?[]:typeof n.type==='function'&&n.type.name!=='MarginDialogButton'?deep(n.type(n.props)):[n,...deep(n.props?.children)];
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

test('網路平台毛利：每個有售價的平台一張卡片，3×2 毛利表；沒售價的平台只列「不比價」一行（V0.33.37）',()=>{
 const pt=(amount,pct)=>({netSales:'200.00',contributionAmount:amount,contributionMarginPercent:pct,negative:amount.startsWith('-')});
 const ep=(amount,pct)=>({coupon:'券',orderAmount:'600',discountRatio:'3.33',itemDiscount:'10.00',theoretical:false,result:pt(amount,pct)});
 const tier=(quantity,discount,only,lo,hi)=>({quantity,discount,tierOnly:pt(...only),minimum:ep(...lo),maximum:ep(...hi),coupons:[{name:'600折20',minimum:ep(...lo),maximum:ep(...hi)}]});
 const t2=tier(2,'9.5',['90.00','45.00'],['80.00','40.00'],['88.00','44.00']),t3=tier(3,'9',['70.00','35.00'],['-5.10','-4.20'],['60.00','30.00']);
 const only=tier(1,'10',['100.00','50.00'],['95.00','47.00'],['0.85','0.70']);
 const coupon={name:'600折20',method:'fixed',value:'20',threshold:'600',cap:null};
 const rules={basicFees:[{name:'金流服務費',method:'percent',value:'2.5',minimum:null,maximum:null},{name:'免運計畫',method:'percent',value:'6.5',minimum:null,maximum:null}],activityFees:[{name:'促銷檔期',method:'percent',value:'4',minimum:null,maximum:null}],shipping:{enabled:false,carrier:'',amount:'0'},tiers:[{quantity:2,discount:'9.5'},{quantity:3,discount:'9'}],coupons:[coupon]};
 const categoryFee={id:'c',name:'保健›個人照護›維他命補給品',method:'percent',value:'6.6',minimum:null,maximum:null};
 const p={platformId:3,name:'合成平台',price:'300',status:null,categoryFee,rules,basic:pt('130.00','65.00'),activity:pt('120.00','60.00'),basicShipping:null,shipping:null,
  basicTiers:[t2,t3],tiers:[t2,t3],couponOnlyBasic:only,couponOnly:only};
 const catalog=[{id:3,name:'合成平台',isActive:true},{id:4,name:'酷',isActive:true},{id:5,name:'iOPEN',isActive:true}];
 const tree=OnlineMarginTables({platforms:[p],catalog});
 const cards=deep(tree).filter(n=>n.props?.className==='cy-margin-cards');assert.equal(cards.length,1);
 assert.equal(deep(tree).filter(n=>n.type==='table'&&n.props?.['aria-label']==='合成平台毛利').length,1,'只有一張卡片');
 const text=flat(tree);
 assert.ok(text.includes('售價 $300')&&text.includes('品類：保健›個人照護›維他命補給品'),text);
 assert.ok(text.includes('基本：金流服務費 2.5%、免運計畫 6.5%、品類 保健›個人照護›維他命補給品 6.6%，基本合計 15.6%'),text);
 assert.ok(text.includes('活動：促銷檔期 4%，活動合計 4%'),text);
 const table=deep(tree).find(n=>n.type==='table'&&n.props['aria-label']==='合成平台毛利');
 const rows=deep(table).filter(n=>n.type==='tr').map(tr=>walk(tr.props.children).filter(n=>n.type==='th'||n.type==='td').map(flat));
 assert.deepEqual(rows[0],['條件','扣基本','扣基本＋活動']);
 assert.deepEqual(rows.slice(1),[['無折扣','$130.00（65.00%）','$120.00（60.00%）'],['最大滿件折扣','$70.00（35.00%）','$70.00（35.00%）'],['滿件＋優惠券','−$5.10（−4.20%）～$88.00（44.00%）','−$5.10（−4.20%）～$88.00（44.00%）']]);
 assert.ok(text.includes('不比價：酷、iOPEN'));assert.ok(!text.includes('不比價：合成平台'));
 assert.ok(text.includes('[合成平台毛利明細]'));
 assert.equal(deep(tree).filter(n=>n.props?.title!=null&&typeof n.type==='string').length,0);
 // 沒有任何有售價的平台：沒有卡片，只有提示與不比價一行
 const none=flat(OnlineMarginTables({platforms:[],catalog}));assert.ok(none.includes('尚未設定商品網路售價')&&none.includes('不比價：合成平台、酷、iOPEN'));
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
 const text=flat(tree);assert.ok(text.includes('請先選擇品類'));assert.ok(text.includes('$100.00（50.00%）'));
 assert.ok(!text.includes('[蝦皮毛利明細]'),'unusable platform has no 明細 button');
});

test('費用明細：各項照設定名稱列出，合計換成 %；品類有活動時費率時另列並取代品類費率（V0.33.35、V0.33.37）',()=>{
 const rules={basicFees:[{name:'金流',method:'percent',value:'2',minimum:null,maximum:null}],activityFees:[{name:'活動B',method:'percent',value:'2',minimum:null,maximum:null}]};
 const fee={id:'c',name:'保健用品',method:'percent',value:'12',minimum:null,maximum:null};
 const f=categoryFee=>feeBreakdown({price:'100',rules,categoryFee});
 assert.deepEqual(f(fee),{basic:[{label:'金流',value:'2%'},{label:'品類 保健用品',value:'12%'}],basicTotal:'14%',activity:[{label:'活動B',value:'2%'}],activityTotal:'2%'});
 const d=f({...fee,activityValue:'13'});
 assert.deepEqual(d.activity.map(x=>x.label),['活動B','品類活動時 保健用品']);assert.equal(d.activityTotal,'3%','活動合計＝活動費 2% ＋ 品類多出的 1%');
 assert.equal(f({...fee,activityValue:'12'}).activity.length,1);assert.equal(f({...fee,activityValue:null}).activity.length,1);
 // 固定金額換成 % 、最低收費生效
 const g=feeBreakdown({price:'200',rules:{basicFees:[{name:'手續',method:'fixed',value:'10',minimum:null,maximum:null},{name:'下限',method:'percent',value:'1',minimum:'4',maximum:null}],activityFees:[]},categoryFee:null});
 assert.equal(g.basicTotal,'7%');
});

test('有出貨方式時格子顯示最差～最好，賣家運費列寫出貨方式，卡片內另有各出貨方式毛利表（V0.33.36、V0.33.37）',()=>{
 const pt=(amount,pct,by)=>({netSales:'285.71',contributionAmount:amount,contributionMarginPercent:pct,negative:false,...(by?{byDelivery:by}:{})});
 const by=(a,b)=>[{name:'超商取貨',netSales:'285.71',contributionAmount:a,contributionMarginPercent:'10.00',negative:false},{name:'宅配',netSales:'285.71',contributionAmount:b,contributionMarginPercent:'20.00',negative:false}];
 const rules={basicFees:[],activityFees:[],shipping:{enabled:false,carrier:'',amount:'0'},deliveryMethods:[{name:'超商取貨',feePercent:'6',shippingFee:'0',freeThreshold:null},{name:'宅配',feePercent:'0',shippingFee:'65',freeThreshold:'490'}],tiers:[],coupons:[]};
 const only={quantity:1,discount:'10',tierOnly:pt('107.71','10.00',by('107.71','130.92')),minimum:null,maximum:null,coupons:[]};
 const p={platformId:2,name:'Mo+',price:'300',status:null,categoryFee:null,rules,basic:pt('107.71','10.00',by('107.71','130.92')),activity:pt('100.00','10.00',by('100.00','120.00')),basicShipping:null,shipping:null,basicTiers:[only],tiers:[only]};
 const tree=OnlineMarginTables({platforms:[p]});const text=flat(tree);
 assert.ok(text.includes('$107.71（10.00%）～$130.92（20.00%）'),text);
 assert.ok(text.includes('賣家運費：超商取貨 抽 6%；宅配 滿 $490 付運費 $65'),'賣家運費列');
 const delivery=deep(tree).find(n=>n.type==='table'&&n.props['aria-label']==='各出貨方式毛利');
 const dt=flat(delivery);
 for(const t of ['超商取貨','宅配','無折扣・扣基本','無折扣・扣基本＋活動','$130.92（20.00%）','$120.00（20.00%）'])assert.ok(dt.includes(t),t);
 // 沒有出貨方式的平台沒有這顆按鈕、格子是單一數字
 const plain={...p,rules:{...rules,deliveryMethods:[]},basic:pt('130.00','65.00'),activity:pt('120.00','60.00')};
 const t2=OnlineMarginTables({platforms:[plain]});assert.ok(!deep(t2).some(n=>n.props?.['aria-label']==='各出貨方式毛利'));assert.ok(flat(t2).includes('不負擔'));
});

test('售價卡批發價：檢視每筆一列（條件換行、金額靠右），無資料一列「—」；編輯是「批發條件｜金額」小表格，可新增移除（V0.33.37）',()=>{
 globalThis.marginHost={useState:v=>[v,()=>{}],useEffect:()=>{}};
 const base={itemNo:'T',name:'合成',baseUnit:'個',cost:'100',costTaxMode:'exclusive',unitConversions:[],onlinePrices:[],platformFeeCategories:[]};
 const view=ws=>{const it={...base,wholesalePrices:ws};return ItemSheet({item:it,draft:it,editing:false,busy:false,canViewCost:true,platforms:[],onPatch:()=>{}})};
 const t=flat(view([{unit:'300個以上，且同一張訂單同一個出貨地點',price:'95',sortOrder:0},{unit:'1000個以上',price:'90',sortOrder:1}]));
 assert.ok(t.includes('批發價')&&t.includes('300個以上，且同一張訂單同一個出貨地點95')&&t.includes('1000個以上90'),t);
 const empty=deep(view([])).filter(n=>n.props?.className==='cy-item-wrow');assert.equal(empty.length,1);assert.equal(flat(empty[0]),'—');
 let patch;const it={...base,wholesalePrices:[{unit:'300個以上',price:'95',sortOrder:0}]};
 const edit=ItemSheet({item:it,draft:it,editing:true,busy:false,canViewCost:true,platforms:[],onPatch:v=>{patch=v}});
 const table=deep(edit).find(n=>n.type==='table'&&n.props['aria-label']==='批發價');assert.ok(table);
 assert.deepEqual(deep(table).filter(n=>n.type==='th').map(flat),['批發條件','金額','移除']);
 const add=deep(edit).find(n=>n.type==='button'&&flat(n)==='＋ 批發價');add.props.onClick();assert.equal(patch.wholesalePrices.length,2);
 const remove=walk(table).find(n=>n.props?.label==='移除批發價');remove.props.onClick();assert.deepEqual(patch.wholesalePrices,[]);
});

test('網路價卡：檢視只列有售價的平台（兩列：名稱＋售價、品類全名），沒售價的合併成「不比價」一行；編輯列出全部平台（V0.33.37）',()=>{
 globalThis.marginHost={useState:v=>[v,()=>{}],useEffect:()=>{}};
 const platforms=[{id:1,name:'蝦',isActive:true,feeCategories:[{id:'a',name:'保健›個人照護›維他命補給品與其他很長的品類名稱'}]},{id:2,name:'MO',isActive:true,feeCategories:[]},{id:3,name:'酷',isActive:true,feeCategories:[]},{id:4,name:'露',isActive:true,feeCategories:[]}];
 const it={itemNo:'T',name:'合成',baseUnit:'個',cost:'100',costTaxMode:'exclusive',unitConversions:[],wholesalePrices:[],onlinePrices:[{platformId:1,price:'399'},{platformId:2,price:'0'}],platformFeeCategories:[{platformId:1,categoryId:'a'}]};
 const view=ItemSheet({item:it,draft:it,editing:false,busy:false,platforms,onPatch:()=>{}});
 const rows=deep(view).filter(n=>(n.props?.className??'').split(' ').includes('cy-item-plat'));
 assert.equal(rows.length,2);
 assert.equal(flat(rows[0]),'蝦399品類：保健›個人照護›維他命補給品與其他很長的品類名稱');
 assert.equal(flat(rows[1]),'不比價：MO、酷、露');
 const edit=ItemSheet({item:it,draft:it,editing:true,busy:false,platforms,onPatch:()=>{}});
 const table=deep(edit).find(n=>n.type==='table'&&n.props['aria-label']==='網路價');
 assert.deepEqual(deep(table).filter(n=>n.type==='th'&&n.props.scope==='col').map(flat),['平台','售價','品類']);
 assert.equal(deep(table).filter(n=>n.type==='tr').length,5,'表頭＋4 個平台');
});
