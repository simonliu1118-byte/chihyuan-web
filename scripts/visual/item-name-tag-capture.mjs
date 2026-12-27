import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/item-name-tag";
const port=Number(process.env.PORT??4412),origin="http://127.0.0.1:"+port;
const stamp="2026-12-12T03:30:00Z";
const item=(id,itemNo,name)=>({id,itemNo,name,spec:null,baseUnit:"盒",plannedItemNo:null,erpCategoryName:"示範分類",category:null,cost:null,costTaxMode:null,
  storePrice:"330",clinicPrice:null,isActive:true,revision:1,updatedAt:stamp});
const items=[item(1,"A0001","<停售>勤達 PVC無粉手套(M)"),item(2,"A0002","<最後一批>精油禮盒"),item(3,"A0003","<缺書特價>針灸經絡圖"),
  item(4,"A0004","<輔行訣五臟用藥法要>解讀"),item(5,"A0005","<特訂>針灸針"),item(6,"A0006","<改版>經絡圖"),item(7,"A00007-LONG","<最後一批>示範品名很長的商品用來確認標題會完整換行顯示不會被截斷變成刪節號(大)100入")];
// 品名標籤：缺書特價 is still pending, so item A0003 shows as plain text; 輔行訣五臟用藥法要 is 不是標籤.
const seed=()=>[
  {tag:"缺書特價",kind:"outOfStock",status:"pending",suggestedKind:"outOfStock",itemCount:1},
  {tag:"新品",kind:"notTag",status:"pending",suggestedKind:null,itemCount:3},
  {tag:"停售",kind:"ended",status:"confirmed",suggestedKind:null,itemCount:128},
  {tag:"最後一批",kind:"lastFew",status:"confirmed",suggestedKind:null,itemCount:12},
  {tag:"改版",kind:"changed",status:"confirmed",suggestedKind:null,itemCount:9},
  {tag:"特訂",kind:"special",status:"confirmed",suggestedKind:null,itemCount:4},
  {tag:"輔行訣五臟用藥法要",kind:"notTag",status:"confirmed",suggestedKind:null,itemCount:1},
];
let tags=seed();
const listCalls=[];
// 正式環境的標籤數量，確認篩選清單放得下。
const moreTags={絕版:"ended",停產:"ended",無代理:"ended",無經銷:"ended",無生產:"ended",缺書:"outOfStock",缺貨:"outOfStock",無貨:"outOfStock",再版中:"outOfStock",未出版:"outOfStock",
  最後1本:"lastFew",最後1個:"lastFew",最後1片:"lastFew",最後2片:"lastFew",最後2尊:"lastFew",舊價最後1本:"lastFew","最後1支/暫缺":"lastFew",改款:"changed",升級8冊版:"changed",改艾功夫:"changed",需確認:"special"};
const nameTags={停售:"ended",最後一批:"lastFew",改版:"changed",特訂:"special"};
const reminders={items:[{tier:-1,kind:"nameTag",id:"pending",title:"品名標籤待確認 2 個",sortAt:"",subtitle:"<缺書特價>、<新品>"}],nextCursor:null,more:false,
  counts:{overdue:0,today:0,personal:0,company:0,bot:0,botOverdue:0,botBlocked:0,nameTags:2,total:2}};
mkdirSync(out,{recursive:true});
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
  for(let i=0;i<60;i++){try{await fetch(origin);break}catch{await delay(500)}}
  const browser=await chromium.launch(process.env.CY_CHROME?{executablePath:process.env.CY_CHROME}:{});
  for(const width of [1440,390]){
    const page=await browser.newPage({viewport:{width,height:width===1440?1000:844},deviceScaleFactor:Number(process.env.SCALE??1),locale:"zh-TW",timezoneId:"Asia/Taipei"});
    page.setDefaultTimeout(7000);
    tags=seed();
    page.on("pageerror",error=>console.log("E",error.message));
    await page.route("**/*",async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin)return route.abort();
      if(!url.pathname.startsWith("/api/"))return route.continue();
      let data;
      switch(url.pathname){
        case "/api/business/items": {const picked=url.searchParams.getAll("nameTag");listCalls.push(picked);
          const shown=n=>Object.keys(nameTags).find(tag=>n.startsWith("<"+tag+">"))??"";
          data={items:picked.length?items.filter(i=>picked.includes(shown(i.name))):items,nextCursor:null}; break;}
        case "/api/business/items/lookups": data={itemCategories:[],erpCategories:[{code:"A",name:"針灸器材"}],nameTags:{...nameTags,...moreTags,已不用的標籤:"ended"},nameTagsInUse:Object.keys({...nameTags,...moreTags})}; break;
        case "/api/business/items/platforms": data=[]; break;
        case "/api/hub/reminders": data=reminders; break;
        case "/api/admin/settings": data={departments:[],customerCategories:[],customerStatuses:[],regions:[],itemCategories:[],itemPlatforms:[],appTags:[],
          workLogCategories:[],workLogPlatforms:[],workLogScoringRows:[],workLogScoringConfig:null}; break;
        case "/api/business/items/erp-sync": data={settings:{detailLimit:300,detailTime:"03:30"},oldestCheckedAt:"2026-12-04",latestFull:null,runs:[]}; break;
        case "/api/business/items/category-groups": data={groups:[["A","醫療器材","醫療儀器 醫療器材 針灸針 其他針具 拔罐器材 放血器材 其他器材 一般耗材 埋線耗材 傷科耗材 電極線/貼片 藥膏 藥布 床/椅 枕頭 護具"],["B","書籍","本版書 外版書 簡體書"],["C","保健用品","艾條 艾絨 溫灸器"],["D","模型掛圖","穴位模型 掛圖"],["E","其他","文具 清潔用品"],["F","零配件","拔罐槍零件 拔罐杯零件 銅人配件 噴霧架/腳架零件 整脊床/摺疊床零配件 魔可舒配件 封口機配件 薰蒸機零配件 電療機配件 粉碎機零件 其他"],["G","維修訂製","維修 訂製"],["H",null,"新分類"]].map(([prefix,name,list])=>({prefix,name,categories:list.split(" ")}))}; break;
        case "/api/business/items/name-tags":
          if(request.method()==="PUT"){const body=request.postDataJSON();tags=tags.map(row=>row.tag===body.tag?{...row,kind:body.kind,status:"confirmed"}:row);}
          data={tags}; break;
        default:
          if(/\/photos$/.test(url.pathname)){data={photos:[]};break}
          if(/^\/api\/business\/items\/\d+$/.test(url.pathname)){
            const row=items.find(i=>url.pathname.endsWith("/"+i.id))??items[0];
            data={...row,createdAt:stamp,erpSyncedAt:stamp,erpLatestSuccessfulSyncAt:stamp,notes:"",erpProfile:{version:1,fields:{品號:row.itemNo,品名:row.name,單位:"盒"}},
              erpWarehouses:[],unitConversions:[],platformFeeCategories:[],wholesalePrices:[],onlinePrices:[]};
            break;
          }
          throw new Error("示範路由缺漏 "+url.pathname);
      }
      return route.fulfill({json:{ok:true,data,requestId:"synthetic"}});
    });
    const snap=async name=>{
      await page.evaluate(()=>document.fonts.ready);
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth);
      assert.ok(overflow<=width+1,"page scrolls horizontally: "+overflow);
      await page.screenshot({path:`${out}/${name}-${width}.png`,fullPage:true,animations:"disabled"});
      console.log(width,name);
    };
    await page.goto(origin+"/scripts/visual/item-name-tag.html");
    await page.getByRole("button",{name:/A0001/}).waitFor();
    // 清單：已確認的標籤是彩色標籤，待確認的「缺書特價」與「不是標籤」的書名照原樣。
    assert.equal(await page.locator(".cy-op-list .cy-item-name-tag").count(),5);
    assert.ok(await page.getByText("<缺書特價>針灸經絡圖").count()>0);
    assert.ok(await page.getByText("<輔行訣五臟用藥法要>解讀").count()>0);
    await snap("list");
    // 標籤篩選：電腦與手機都是同一個浮動視窗。
    if(width===390){ // 手機明細標題：完整顯示、換行，不截斷。
      await page.getByRole("button",{name:/A00007-LONG/}).click();const title=page.locator(".cy-item-title-text");await title.waitFor();await delay(300);
      const size=await title.evaluate(el=>({cut:el.scrollWidth>el.clientWidth+1&&getComputedStyle(el).overflow==="hidden",lines:Math.round(el.getBoundingClientRect().height/parseFloat(getComputedStyle(el).lineHeight))}));
      assert.equal(size.cut,false);assert.ok(size.lines>=2);await snap("title");await page.getByRole("button",{name:"商品清單"}).click();
    }
    await page.getByRole("button",{name:/^標籤/}).click();
    const filter=page.getByRole("dialog",{name:"標籤"});
    assert.equal(await filter.getByRole("checkbox",{name:"已不用的標籤"}).count(),0);
    await filter.getByRole("checkbox",{name:"ERP 已刪除"}).check();await delay(400);assert.deepEqual(listCalls.at(-1),["<ERP已刪除>"]);await filter.getByRole("button",{name:"清除全部"}).click();
    await filter.getByRole("checkbox",{name:"正常"}).check();await filter.getByRole("checkbox",{name:"停售"}).check();await delay(500);
    assert.deepEqual(listCalls.at(-1),["","停售"]);
    await snap("filter");
    await filter.getByRole("checkbox",{name:"已結束"}).check();await delay(400);assert.equal(listCalls.at(-1).length,7);
    await filter.getByRole("button",{name:"清除全部"}).click();await delay(400);assert.deepEqual(listCalls.at(-1),[]);
    await filter.getByRole("checkbox",{name:"停售"}).check();await delay(400);
    await page.keyboard.press("Escape");
    await delay(300);await snap("filtered");
    await page.getByRole("button",{name:/^標籤/}).click();
    await filter.getByRole("button",{name:"清除全部"}).click();await page.keyboard.press("Escape");await delay(400);
    await page.getByRole("button",{name:"通知提醒，2 件待處理"}).click();
    await page.getByText("商品 · <缺書特價>、<新品>").first().waitFor();
    await snap("bell");
    await page.keyboard.press("Escape");
    await page.getByRole("button",{name:"商品設定"}).click();
    const dialog=page.getByRole("dialog",{name:"商品設定"});
    await dialog.getByRole("radio",{name:"品名標籤"}).click().catch(()=>dialog.getByText("品名標籤",{exact:true}).click());
    await dialog.getByRole("table",{name:"品名標籤"}).waitFor();
    await snap("settings");
    // 確認第一筆待確認（預選建議「暫時沒貨」），畫面就剩一筆待確認。
    await dialog.getByRole("button",{name:"確認「缺書特價」"}).click();
    await dialog.getByText("已確認").nth(0).waitFor();
    assert.equal(await dialog.getByText("待確認",{exact:true}).count(),1);
    await dialog.getByRole("button",{name:"修改「停售」分類"}).click();
    await snap("settings-editing");
    await dialog.getByRole("button",{name:"取消"}).click();
    await dialog.getByRole("radio",{name:"商品大類"}).click().catch(()=>dialog.getByText("商品大類",{exact:true}).click());
    await dialog.getByRole("button",{name:"修改「保健用品」"}).click();await snap("groups");
    await page.close();
  }
  await browser.close();
}finally{vite.kill()}
