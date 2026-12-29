import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { build } from "esbuild";

const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/item-erp-sync";
const origin=process.env.ITEM_SYNC_VISUAL_ORIGIN??"http://127.0.0.1:4198";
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
};
const platforms=[{id:1,name:"蝦皮",sortOrder:1,isActive:true,updatedAt:stamp,feeCategories:[{id:"c1",name:"保健"}]},
  {id:2,name:"Mo+",sortOrder:2,isActive:true,updatedAt:stamp,feeCategories:[{id:"m1",name:"3C 配件"}]},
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
detail.margin={...calculateItemMargin(detail),online:onlineMargins(detail,platforms,[margin,moRules])};
mkdirSync(out,{recursive:true});
const browser=await chromium.launch(process.env.CY_CHROME?{executablePath:process.env.CY_CHROME}:{});
try{
  for(const width of [1440,390]){
    let started=false, refreshes=0;
    const page=await browser.newPage({viewport:{width,height:width===1440?1000:844},locale:"zh-TW",timezoneId:"Asia/Taipei"});
    page.setDefaultTimeout(7000);
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",async route=>{
      const request=route.request(), url=new URL(request.url());
      if(url.origin!==origin)return route.abort();
      if(!url.pathname.startsWith("/api/"))return route.continue();
      let data;
      switch(url.pathname){
        case "/api/business/items": data={items:[summary],nextCursor:null}; break;
        case "/api/business/items/1": data=detail; break;
        case "/api/business/items/lookups": data={itemCategories:[],erpCategories:[{code:"D01",name:"示範分類"}]}; break;
        case "/api/business/items/platforms": data=platforms; break;
        case "/api/admin/settings": data={departments:[],customerCategories:[],customerStatuses:[],regions:[],itemCategories:[],
          itemPlatforms:platforms.map(p=>({id:p.id,code:"",name:p.name,sortOrder:p.sortOrder,isActive:true,updatedAt:stamp})),appTags:[],
          workLogCategories:[],workLogPlatforms:[],workLogScoringRows:[],workLogScoringConfig:null}; break;
        case "/api/business/items/platform-margin-rules/1": data=margin; break;
        case "/api/business/items/erp-sync":
          if(request.method()==="POST"){started=true;data={id:"demo-running"};break;}
          data={settings:{detailLimit:300,detailTime:"03:30"},oldestCheckedAt:"2026-12-04",latestFull:run,notFound:400,runs:[
            ...(started?[{...run,id:"demo-running",trigger_type:"manual",started_at:stamp,completed_at:null,status:"running",read_count:2000}]:[]),
            run,{...run,id:"demo-warehouse",kind:"ITEM_DETAIL_SYNC",read_count:300,added_count:0,retired_count:0,restored_count:0},
          ]};
          break;
        case "/api/erp/item-queries":
          assert.equal(request.postDataJSON().refreshItemMaster,true);
          refreshes++;
          data={id:"demo-single",status:"QUEUED"};break;
        case "/api/erp/item-queries/demo-single": data={id:"demo-single",status:"RUNNING"};break;
        default: throw new Error("示範路由缺漏 "+url.pathname);
      }
      return route.fulfill({json:{ok:true,data,requestId:"synthetic"}});
    });
    const take=async name=>{
      await page.evaluate(()=>document.fonts.ready);
      const dims=await page.evaluate(()=>{
        const body=document.querySelector("dialog[open] .cy-dialog-body");
        const wide=[...document.querySelectorAll("body *")].filter(el=>el.getBoundingClientRect().right>innerWidth+1&&!el.closest(".cy-margin-scroll,.cy-op-table-wrap")).slice(0,4).map(el=>el.tagName+"."+el.className);
        return {page:document.documentElement.scrollWidth,dialog:body?body.scrollWidth-body.clientWidth:0,wide};
      });
      assert.ok(dims.page<=width+1&&dims.dialog<=1,JSON.stringify(dims));
      await page.screenshot({path:`${out}/${name}-${width}.jpg`,fullPage:true,type:"jpeg",quality:87,animations:"disabled"});
      console.log(width,name);
    };
    await page.goto(origin+"/scripts/visual/item-erp-sync.html");
    try { await page.getByRole("button",{name:/DEMO-001.*示範醫療用品/}).click(); }
    catch(error) { throw new Error(JSON.stringify({caption:await page.locator("body").innerText(),errors}),{cause:error}); }
    await page.getByRole("button",{name:"ERP操作",exact:true}).waitFor();
    await take("item-detail");
    const selected=async locator=>{
      await locator.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);});
      return page.evaluate(()=>getSelection().toString().replace(/\s+/g,""));
    };
    // Thousands separators are drawn by CSS, so copying a price yields plain digits.
    assert.equal(await selected(page.locator(".cy-item-line",{hasText:"批發價（箱）"}).locator(".cy-item-x")),"2400");
    const wholesaleBox=page.locator(".cy-margin-channel-table tbody tr",{hasText:"批發（箱）"}).locator("td");
    assert.equal(await selected(wholesaleBox.nth(0)),"$2400");
    assert.equal(await selected(wholesaleBox.nth(1)),"$1443.00");
    assert.equal(await selected(wholesaleBox.nth(2)),"$957.00（39.88%）");
    const area=page.locator('section[aria-label="商品毛利分析"]');
    await area.scrollIntoViewIfNeeded();
    await area.screenshot({path:`${out}/margin-area-${width}.png`,animations:"disabled"});
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth);
    assert.ok(overflow<=width+1,"page scrolls horizontally: "+overflow);
    const closeDialog=()=>page.getByRole("dialog").getByRole("button",{name:"關閉",exact:true}).click();
    await area.getByRole("button",{name:"毛利計算說明",exact:true}).click();
    await take("margin-dialog-help"); await closeDialog();
    await area.getByRole("button",{name:"蝦皮毛利明細",exact:true}).click();
    await take("margin-dialog-detail"); await closeDialog();
    await area.getByRole("button",{name:"蝦皮滿件折扣清單",exact:true}).click();
    await take("margin-dialog-tiers"); await closeDialog();
    await area.getByRole("button",{name:"蝦皮優惠券清單",exact:true}).click();
    await take("margin-dialog-coupons"); await closeDialog();
    const heights=()=>page.evaluate(()=>[...document.querySelectorAll(".cy-item-master>.cy-item-cell,.cy-result-row")]
      .map(el=>Math.round(el.getBoundingClientRect().height*10)/10));
    const viewHeights=await heights();
    await page.getByText("更多 ERP 資料",{exact:true}).click();
    await page.locator('[data-label="本階成本合計"]').waitFor();
    await take("item-detail-expanded");
    await page.getByRole("button",{name:"修改網站欄位",exact:true}).click();
    assert.equal(await page.getByRole("textbox",{name:"品名",exact:true}).count(),0);
    await page.getByRole("textbox",{name:"備註",exact:true}).waitFor();
    await take("item-website-edit");
    if(width===1440) assert.deepEqual(await heights(),viewHeights,"view/edit row heights differ");
    await page.getByRole("button",{name:"編輯單位換算",exact:true}).click();
    const conversion=page.getByRole("dialog",{name:"單位換算"});
    await conversion.getByRole("button",{name:"確定",exact:true}).waitFor();
    await take("item-conversion-dialog");
    await conversion.getByRole("button",{name:"取消",exact:true}).click();
    await page.getByRole("button",{name:"取消",exact:true}).click();
    await page.getByRole("button",{name:"放棄修改",exact:true}).click();
    await page.getByRole("button",{name:"ERP操作",exact:true}).click();await take("item-erp-menu");await page.getByRole("menuitem",{name:"立即同步"}).click();
    const stock=page.getByRole("button",{name:"即時庫存查詢",exact:true});
    assert.equal(await stock.isDisabled(),true);
    assert.equal(refreshes,1);
    await take("item-single-running");
    if(width===390) await page.getByRole("button",{name:/商品清單/}).click();
    await page.getByRole("button",{name:"商品設定",exact:true}).click();
    const dialog=page.getByRole("dialog",{name:"商品設定"});
    await dialog.getByText("最舊資料",{exact:false}).waitFor();
    await take("item-sync-settings");
    await dialog.getByRole("button",{name:"全系統立即同步"}).click();
    await dialog.getByText("同步中",{exact:true}).first().waitFor();
    await take("item-full-running");
    await dialog.getByText(/最近紀錄/).click();
    await take("item-sync-history");
    await dialog.getByRole("button",{name:"網路平台",exact:true}).click();
    await take("item-settings-platform");
    await dialog.getByRole("button",{name:"平台費用與優惠",exact:true}).click();
    await dialog.getByText("基本費率").first().waitFor();
    await take("item-settings-margin");
    assert.deepEqual(errors,[]);
    await page.close();
  }
}finally{await browser.close();}
