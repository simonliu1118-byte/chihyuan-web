import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { build } from "esbuild";

const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/item-price";
const origin=process.env.ITEM_PRICE_VISUAL_ORIGIN??"http://127.0.0.1:4211";
const stamp="2026-12-09T03:30:00Z";
const run={id:"demo-full",kind:"ITEM_SYNC",trigger_type:"scheduled",started_at:"2026-12-08T18:30:00Z",completed_at:"2026-12-08T18:39:41Z",
  status:"succeeded",read_count:3000,added_count:6,updated_count:37,retired_count:1,restored_count:2,failed_count:0,error_message:null};
const summary={id:1,itemNo:"DEMO-001",name:"示範醫療用品",spec:"標準型",baseUnit:"盒",plannedItemNo:"A00001",erpCategoryName:"示範分類",
  category:null,cost:"120.25",costTaxMode:"exclusive",storePrice:"330",clinicPrice:"250",isActive:true,revision:1,updatedAt:stamp};
const detail={...summary,createdAt:stamp,erpSyncedAt:stamp,erpLatestSuccessfulSyncAt:stamp,notes:"示範網站備註",
  erpProfile:{version:1,fields:{
    品號:summary.itemNo,品名:summary.name,規格:summary.spec,單位:summary.baseUnit,商品描述:"台中 K0413020-7\n天德\n--\n衛署醫器製壹字第000292號\n成份:水針不織布30%、格拉辛離形紙45%、醫療用黏膠25%\n有效期限:3年\n一件3箱,裁片最少出貨量3箱\n--\n原$55/支(外加稅=$57.75)\n2026/04調漲為$61/支(外加稅=$64.05)\n以下為測試用的較長說明，用來確認描述過長時只在欄位內捲動而不會撐高左側列。\n第十三行\n第十四行",
    條碼編號:"000012349870",庫存數量:"182",會計分類:"A",會計分類名稱:"商品",POS分類:"P01",POS分類名稱:"零售",商品分類:"D01",商品分類名稱:"示範分類",
    庫存管理:"Y",品號屬性:{raw:"P:採購件",code:"P",label:"採購件"},批號管理:{raw:"N:不需要",code:"N",label:"不需要"},
    有效天數:"0",複檢天數:"0",應稅否:{raw:"1.應稅",code:"1",label:"應稅"},採購人員:"DE01",採購人員名稱:"示範採購",
    主供應商:"D0007",主供應商名稱:"示範廠商",補貨政策:{raw:"R:依補貨點",code:"R",label:"依補貨點"},最低補量:"10",
    補貨倍量:"5",領料碼:"1:逐批領料",檢驗方式:"0:免檢",標準售價:"350",售價定價一:"330",售價定價二:"320",售價定價三:"315",
    售價定價四:"310",售價定價五:"300",售價定價六:"290",零售價:"350",零售價含稅:"Y",關稅率:"0.00%",貨物稅率:"0.00%",
    標準進價:"120.2500",最近進價幣別:"TWD",最近進價原幣單價:"120.25",最近進價本國幣:"120.25",單位標準材料成本:"120",
    單位標準人工成本:"0",單位標準製造費用:"0",單位標準加工費用:"0",標準成本合計:"120",本階人工:"0",本階製費:"0",
    本階加工:"0",本階成本合計:"120",
  }},
  erpWarehouses:[{warehouse_code:"D01",warehouse_name:"示範倉",warehouse_kind:"1:存貨倉",location:"A-01",
    safety_stock:"12",reorder_point:"20",economic_quantity:"24",read_at:stamp}],
  unitConversions:[{id:1,fromUnit:"箱",toUnit:"盒",quantity:"12",sortOrder:0}],platformFeeCategories:[{platformId:1,categoryId:"c1"}],
  wholesalePrices:[{unit:"箱",price:"2400",sortOrder:0},{unit:"盒",price:"110",sortOrder:1}],
  onlinePrices:[{platformId:1,price:"139"},{platformId:2,price:"145"}],
  mainSupplierId:7,vendorCodes:[{supplierId:7,sourceId:1,sourceName:"示範廠商甲",code:"C001",name:"透氣紙膠帶 1 吋（12 入）"},{sourceId:2,sourceName:"示範廠商乙",code:"P502",name:""},
    {sourceId:3,sourceName:"名稱比較長的示範廠商丙",code:"KS-2026-000123",name:"醫療用透氣膠帶加長型，廠商自己的品名寫得很長時換行的樣子"}],
};
const platforms=[{id:1,name:"蝦皮",sortOrder:1,isActive:true,updatedAt:stamp,feeCategories:[{id:"c1",name:"保健"}]},
  {id:2,name:"MO店+",sortOrder:2,isActive:true,updatedAt:stamp,feeCategories:[{id:"m1",name:"3C 配件"}]},
  {id:3,name:"酷澎",sortOrder:3,isActive:true,updatedAt:stamp,feeCategories:[]},
  {id:4,name:"露天",sortOrder:4,isActive:true,updatedAt:stamp,feeCategories:[]}];
const margin={platformId:1,revision:3,basicFees:[{name:"成交手續費",method:"percent",value:"5.5",minimum:null,maximum:"300"}],
  categoryFees:[{id:"c1",name:"保健",method:"percent",value:"2",minimum:null,maximum:null}],
  activityFees:[{name:"金流費",method:"percent",value:"2",minimum:null,maximum:null}],shipping:{enabled:true,carrier:"7-11",amount:"60"},
  tiers:[{quantity:2,discount:"9.5"},{quantity:3,discount:"9"},{quantity:5,discount:"8.5"}],
  coupons:[{name:"滿300折20",method:"fixed",value:"20",threshold:"300",cap:null},{name:"滿600折50",method:"fixed",value:"50",threshold:"600",cap:null},
    {name:"滿800折80",method:"fixed",value:"80",threshold:"800",cap:null},{name:"滿1200折100",method:"fixed",value:"100",threshold:"1200",cap:null}]};
const moRules={platformId:2,revision:1,basicFees:[{name:"成交手續費",method:"percent",value:"4",minimum:null,maximum:null}],
  categoryFees:[{id:"m1",name:"3C 配件",method:"percent",value:"0",minimum:null,maximum:null}],
  activityFees:[{name:"金流費",method:"percent",value:"1.5",minimum:null,maximum:null}],shipping:{enabled:true,carrier:"7-11",amount:"60"},tiers:[],coupons:[]};
// Real margin output (the same calculators the worker uses) so the mock layout matches production data.
const compiled=async path=>{const r=await build({entryPoints:[path],bundle:true,write:false,platform:"node",format:"esm"});
  return import("data:text/javascript;base64,"+Buffer.from(r.outputFiles[0].text).toString("base64"));};
const {calculateItemMargin}=await compiled("worker/item/item-margin-service.ts");
const {onlineMargins}=await compiled("worker/item/item-online-margin.ts");
detail.onlinePrices=[{platformId:1,price:"359"},{platformId:2,price:"375"},{platformId:4,price:"390"}];
detail.platformFeeCategories=[{platformId:1,categoryId:"c1"},{platformId:2,categoryId:"m1"}];
detail.margin={};

const longCats=["保健食品›維他命與營養補給›綜合維他命與礦物質（其他很長的品類名稱）","個人清潔›口腔護理›牙膏牙粉","居家生活›收納整理","醫療保健›護具›膝蓋護具與其他很長的名稱","運動戶外›健身器材","美妝保養›臉部保養","家電›小家電›按摩器材與其他很長的名稱"];
platforms[0].feeCategories=longCats.map((name,i)=>({id:"c"+i,name}));
platforms[0].name="蝦皮";
margin.categoryFees=longCats.map((name,i)=>({id:"c"+i,name,method:"percent",value:String(2+i),minimum:null,maximum:null,...(i===0?{activityValue:"7"}:{})}));
margin.basicFees=[{name:"金流服務費",method:"percent",value:"2.5",minimum:null,maximum:null},{name:"免運計畫",method:"percent",value:"6.5",minimum:null,maximum:null}];
margin.activityFees=[{name:"促銷檔期",method:"percent",value:"4",minimum:null,maximum:null}];
margin.shipping={enabled:false,carrier:"",amount:"0"};
moRules.basicFees=[{name:"金流服務費",method:"percent",value:"2",minimum:null,maximum:null}];
moRules.activityFees=[{name:"檔期費率",method:"percent",value:"3",minimum:null,maximum:null}];
moRules.shipping={enabled:false,carrier:"",amount:"0"};
moRules.categoryFees=[{id:"m1",name:"3C 配件›手機周邊›充電線材與轉接頭",method:"percent",value:"8",minimum:null,maximum:null,activityValue:"6"}];
moRules.deliveryMethods=[{name:"超商取貨",feePercent:"6",shippingFee:"0",freeThreshold:null},{name:"宅配",feePercent:"0",shippingFee:"65",freeThreshold:"490"}];
moRules.tiers=[{quantity:2,discount:"9.5"}];moRules.coupons=[{name:"滿300折20",method:"fixed",value:"20",threshold:"300",cap:null}];
detail.wholesalePrices=[{condition:"300個以上",unit:"盒",price:"95",sortOrder:0},{condition:"1000個以上，且同一張訂單同一個出貨地點、同一天出貨",unit:"盒",price:"90",sortOrder:1},{condition:"",unit:"箱",price:"1000",sortOrder:2}];
detail.onlinePrices=[{platformId:1,price:"399"},{platformId:2,price:"375"}];
detail.platformFeeCategories=[{platformId:1,categoryId:"c0"},{platformId:2,categoryId:"m1"}];
platforms[1].feeCategories=[{id:"m1",name:"3C 配件›手機周邊›充電線材與轉接頭"}];
detail.margin={...calculateItemMargin(detail),online:onlineMargins(detail,platforms,[margin,moRules])};
mkdirSync(out,{recursive:true});
const browser=await chromium.launch(process.env.CY_CHROME?{executablePath:process.env.CY_CHROME}:{});
try{
  for(const width of [1440,390]){
    const page=await browser.newPage({viewport:{width,height:width===1440?1000:844},deviceScaleFactor:Number(process.env.SCALE??1),locale:"zh-TW",timezoneId:"Asia/Taipei"});
    page.setDefaultTimeout(7000);
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async route=>{
      const request=route.request(), url=new URL(request.url());
      if(url.origin!==origin)return route.abort();
      if(!url.pathname.startsWith("/api/"))return route.continue();
      if(/^\/api\/business\/items\/\d+\/photos/.test(url.pathname))return route.fulfill({json:{ok:true,data:{photos:[]},requestId:"synthetic"}});
      let data;
      switch(url.pathname){
        case "/api/business/items": data={items:[summary],nextCursor:null}; break;
        case "/api/business/items/1": data=detail; break;
        case "/api/business/ordering/suppliers/7": data={id:7,supplierNo:"D0007",shortName:"示範廠商",fullName:"示範醫療器材股份有限公司",taxId:"12345675",category:null,categoryName:null,
          paymentTerm:"R01",paymentTermName:"月結30天",purchaser:null,purchaserName:null,erpMissingSince:null,erpSyncedAt:stamp,siteNote:"示範備註：週三不出貨",
          ordering:{active:true,conditions:"滿 3,000 元免運",hasHistory:true},revision:1,updatedAt:stamp,updatedBy:null,erpProfile:{version:1,fields:{公司全名:"示範醫療器材股份有限公司",統一編號:"12345675",
          聯絡人:"示範聯絡人",TEL:"07-1234567",行動電話:"0912-345-678",FAXNO:"07-7654321",E_MAIL:"demo@example.com",付款條件:"R01",付款條件名稱:"月結30天","郵遞區號(一)":"802","聯絡地址(一)":"高雄市苓雅區示範路 1 號"}}}; break;
        case "/api/business/items/lookups": data={itemCategories:[],erpCategories:[{code:"D01",name:"示範分類"}]}; break;
        case "/api/business/items/platforms": data=platforms; break;
        case "/api/business/items/vendor-sources": data=[{id:1,name:"示範廠商甲"},{id:2,name:"示範廠商乙"},{id:3,name:"名稱比較長的示範廠商丙"},{id:4,name:"示範廠商丁"}]; break;
        case "/api/admin/settings": data={departments:[],customerCategories:[],customerStatuses:[],regions:[],itemCategories:[],
          itemPlatforms:platforms.map(p=>({id:p.id,code:"",name:p.name,sortOrder:p.sortOrder,isActive:true,updatedAt:stamp})),appTags:[],
          workLogCategories:[],workLogPlatforms:[],workLogScoringRows:[],workLogScoringConfig:null}; break;
        case "/api/business/items/platform-margin-rules/1": data=margin; break;
        case "/api/business/items/platform-margin-rules/2": data=moRules; break;
        default: data={items:[],rows:[],nextCursor:null,total:0,counts:{},groups:[],customerCount:0};break;
      }
      return route.fulfill({json:{ok:true,data,requestId:"synthetic"}});
    });
    const take=async(name,locator)=>{
      await page.evaluate(()=>document.fonts.ready);
      const dims=await page.evaluate(()=>({page:document.documentElement.scrollWidth}));
      assert.ok(dims.page<=width+1,JSON.stringify(dims));
      const path=`${out}/${name}-${width}.png`;
      if(locator)await locator.screenshot({path,animations:"disabled"});else await page.screenshot({path,fullPage:true,animations:"disabled"});
      console.log(width,name);
    };
    await page.goto(origin+"/scripts/visual/item-price.html");
    await page.getByRole("button",{name:/DEMO-001.*示範醫療用品/}).click();
    await page.getByRole("button",{name:"ERP操作",exact:true}).waitFor();
    await page.locator(".cy-supplier-link").first().scrollIntoViewIfNeeded();
    await take("supplier-link",page.locator(".cy-item-erp-sheet"));
    await page.locator(".cy-supplier-link").first().click();
    await page.getByRole("dialog",{name:"供應商資料"}).getByText("滿 3,000 元免運").waitFor();
    await page.screenshot({path:`${out}/supplier-dialog-${width}.png`,animations:"disabled"});
    await page.keyboard.press("Escape");
    const gap=()=>page.evaluate(()=>{const h=document.querySelector(".cy-item-op .cy-record-header").getBoundingClientRect(),t=document.querySelector(".cy-item-erp-sheet .cy-item-section-title").getBoundingClientRect();return Math.round(t.top-h.bottom)});
    console.log(width,"gap 標題列→基本資料 (unscrolled)",await gap());
    await take("detail-top");
    await page.mouse.wheel(0,900);await page.waitForTimeout(300);
    const pos=await page.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect();return {tabs:r(".cy-items-module > .cy-op-tabs").top,header:r(".cy-item-op .cy-record-header").top,headerBottom:r(".cy-item-op .cy-record-header").bottom}});
    console.log(width,"scrolled",JSON.stringify(pos));
    await page.screenshot({path:`${out}/scrolled-view-${width}.png`,animations:"disabled"});
    await page.evaluate(()=>scrollTo(0,0));
    const cards=page.locator(".cy-item-cards");
    await cards.scrollIntoViewIfNeeded();
    await take("price-view",cards);
    const vendors=page.locator('section[aria-label="廠商品號"]');
    await take("vendors-view",vendors);
    const area=page.locator('section[aria-label="商品毛利分析"]');
    await area.screenshot({path:`${out}/margin-${width}.png`,animations:"disabled"});console.log(width,"margin-cards");
    await page.getByRole("button",{name:"修改網站欄位",exact:true}).click();
    await page.getByRole("textbox",{name:"備註",exact:true}).waitFor();
    await page.evaluate(()=>scrollTo(0,0));
    console.log(width,"edit gap",await gap());
    await take("detail-top-edit");
    await cards.scrollIntoViewIfNeeded();
    await take("price-edit",cards);
    await vendors.getByRole("button",{name:"＋ 廠商"}).click();
    await vendors.getByRole("combobox",{name:"廠商 4"}).selectOption({label:"示範廠商丁"});
    await vendors.getByRole("textbox",{name:"廠商品號 4"}).fill("D-88");
    await take("vendors-edit",vendors);
    await page.mouse.wheel(0,900);await page.waitForTimeout(300);
    await page.screenshot({path:`${out}/scrolled-edit-${width}.png`,animations:"disabled"});
    await page.evaluate(()=>scrollTo(0,0));
    await page.getByRole("button",{name:"取消",exact:true}).click();
    await page.getByRole("button",{name:"放棄修改",exact:true}).click().catch(()=>{});
    if(width===390) await page.getByRole("button",{name:/商品清單/}).click();
    await page.getByRole("button",{name:"商品設定",exact:true}).click();
    const dialog=page.getByRole("dialog",{name:"商品設定"});
    await dialog.getByRole("button",{name:"平台費用與優惠",exact:true}).click();
    await dialog.getByText("基本費率").first().waitFor();
    await take("platform-fee-settings");
    await dialog.locator('section[aria-label^="蝦皮"]').scrollIntoViewIfNeeded();
    await dialog.locator('section[aria-label^="蝦皮"] tbody tr').nth(2).scrollIntoViewIfNeeded();
    await take("platform-fee-categories");
    assert.deepEqual(errors,[]);
    await page.close();
  }
}finally{await browser.close();}
