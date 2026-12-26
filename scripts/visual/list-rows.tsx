/** 各模組左側清單並排比較（假資料）：?v=before 為 V0.34.21 的寫法，?v=after 為共用 ResultRow。 */
import {createRoot} from "react-dom/client";
import {useLayoutEffect,useRef,type ReactNode} from "react";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});
import {ResultRow,OutlineTag} from "../../src/ui/data/ResultRow";
import {StatusPill} from "../../src/runtime/modules/customer/StatusName";
import {ListRow} from "../../src/ui/mobile/ListRow";
import {StatusChip} from "../../src/ui/primitives/StatusChip";
import {ItemNameTagsContext,ItemNameWithTag} from "../../src/runtime/modules/item/ItemNameTag";
const after=new URLSearchParams(location.search).get("v")==="after",phone=innerWidth<821,go=()=>{};
const ok=(t:string)=><StatusChip tone="success">{t}</StatusChip>,info=(t:string)=><StatusChip tone="info">{t}</StatusChip>,warn=(t:string)=><StatusChip tone="warning">{t}</StatusChip>,gray=(t:string)=><StatusChip tone="neutral">{t}</StatusChip>;
const N=(p:Parameters<typeof ResultRow>[0])=><ResultRow chevron={phone} {...p}/>;
// 舊寫法（V0.34.21）
const Old2=({cls="",a,b,c,on}:{cls?:string;a:ReactNode;b:ReactNode;c:ReactNode;on?:boolean})=><button className={"cy-op-list-row cy-status-row "+cls+(on?" active":"")}><strong>{a}</strong><span>{b}</span>{c}</button>;
const OldRes=({no,name,tag,status,on}:{no?:ReactNode;name:ReactNode;tag?:ReactNode;status?:ReactNode;on?:boolean})=><button className={"cy-result-row"+(on?" active":"")} style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) auto"}}><span className="cy-result-main"><strong style={{fontSize:13}}>{no?<span className="cy-result-no">{no}</span>:null}{name}</strong>{tag}</span><span className="cy-result-status">{status}</span></button>;
const items:[string,string,string][]=[["A00000","針灸針","針灸針"],["A00001","志遠拔罐杯#1","拔罐器材"],["B01234","<停售>示範手套(M)","耗材"],["C00012","示範品名很長的商品用來看截斷效果","書籍"]];
const S:Record<string,()=>ReactNode>={
"客戶":()=>[["AC0001","高美中醫"],["AC0002","示範中醫診所"]].map(([n,m],i)=>after?<N key={n} no={n} name={m} status={ok("正常")} selected={!i} onClick={go}/>:phone?<ListRow key={n} title={m} subtitle={n} trailing={ok("正常")} selected={!i} onClick={go}/>:<OldRes key={n} no={n} name={m} status={ok("正常")} on={!i}/>),
"商品":()=>items.map(([n,m,c],i)=>after?<N key={n} no={n} name={<ItemNameWithTag name={m}/>} meta={c} selected={!i} onClick={go}/>:phone?<ListRow key={n} title={<>{n} <ItemNameWithTag name={m}/></>} trailing={<small>{c}</small>} selected={!i} onClick={go}/>:<button key={n} className={"cy-op-list-row cy-item-row "+(i?"":"active")} style={{gridTemplateColumns:"minmax(0,1fr) auto",columnGap:8}}><strong style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}><span className="cy-list-row-no">{n}</span><ItemNameWithTag name={m}/></strong><small>{c}</small></button>),
"人事":()=>[["E001","王小明","台中店"],["E002","陳大文",""]].map(([n,m,s],i)=>after?<N key={n} no={n} name={m} tag={s?<OutlineTag>{s}</OutlineTag>:undefined} status={ok("在職")} selected={!i} onClick={go}/>:phone?<ListRow key={n} title={<span className="cy-hr-row-title">{m}{s?<OutlineTag>{s}</OutlineTag>:null}</span>} subtitle={n} trailing={ok("在職")} selected={!i} onClick={go}/>:<OldRes key={n} no={n} name={m} tag={s?<OutlineTag>{s}</OutlineTag>:undefined} status={ok("在職")} on={!i}/>),
"代工單":()=>[["2026/12/20","示範印刷廠"],["2026/12/18","示範包材行・示範成品"]].map(([n,m],i)=>after?<N key={n} no={n} name={m} status={info("生產中")} selected={!i} onClick={go}/>:phone?<ListRow key={n} title={n+" "+m} trailing={info("生產中")} selected={!i} onClick={go}/>:<OldRes key={n} no={n} name={m} status={info("生產中")} on={!i}/>),
"協力廠商":()=>[["示範印刷廠","04-2222-3333","月結"],["示範包材行","0912-345-678","單次"]].map(([m,t,b],i)=>after?<N key={m} name={m} meta={t} status={gray(b)} selected={!i} onClick={go}/>:phone?<ListRow key={m} title={m} trailing={<span className="cy-out-row-end"><span className="cy-out-row-phone">{t}</span>{gray(b)}</span>} selected={!i} onClick={go}/>:<OldRes key={m} name={m} status={<span className="cy-out-row-end"><span className="cy-out-row-phone">{t}</span>{gray(b)}</span>} on={!i}/>),
"叫貨紀錄":()=>[["示範供應商","2026/12/24 送出","待到貨"],["示範書局","2026/12/22 送出","已到貨"]].map(([m,d,s],i)=>after?<N key={m} name={m} meta={d} status={i?ok(s):warn(s)} selected={!i} onClick={go}/>:phone?<ListRow key={m} title={m} subtitle={d} trailing={i?ok(s):warn(s)} selected={!i} onClick={go}/>:<Old2 key={m} cls="cy-ordering-history-row" a={m} b={d} c={i?ok(s):warn(s)} on={!i}/>),
"門市盤點":()=>[["2201-20261201001","2026/12/01"],["2201-20261101001","2026/11/01"]].map(([m,d],i)=>after?<N key={m} name={m} meta={d} status={i?ok("已完成"):info("盤點中")} selected={!i} onClick={go}/>:<Old2 key={m} cls="cy-ordering-history-row cy-stocktake-list-row" a={m} b={d} c={i?ok("已完成"):info("盤點中")} on={!i}/>),
"工作日誌":()=>[["2026/12/24","王小明","美編","12/18~12/24"],["2026/12/23","陳大文","行政","12/17~12/23"]].map(([d,m,t,p],i)=>{const old=<span className="wl-info"><strong>{d}</strong><span>{m}</span><span className="wl-type">{t}</span><small>{p}</small></span>;return after?<N key={d} no={d} name={m} tag={<OutlineTag>{t}</OutlineTag>} sub={"期間 "+p} status={i?ok("已確認"):warn("待確認")} selected={!i} onClick={go}/>:phone?<ListRow key={d} chevron={false} title={old} trailing={i?ok("已確認"):warn("待確認")} selected={!i} onClick={go}/>:<button key={d} className={"cy-op-list-row cy-status-row wl-row"+(i?"":" active")}>{old}{i?ok("已確認"):warn("待確認")}</button>}),
"銷售工單（兩行）":()=>[["高美中醫","ERP 2201-20261224001","2026/12/24"],["示範中醫診所","ERP 2201-20261223002","2026/12/23"]].map(([m,n,d],i)=>after?<N key={n} no={d} name={m} sub={n} status={i?ok("已完成"):info("處理中")} selected={!i} onClick={go}/>:phone?<ListRow key={n} title={m} subtitle={n+" · "+d} trailing={i?ok("已完成"):info("處理中")} selected={!i} onClick={go}/>:<Old2 key={n} a={m} b={<><span className="cy-mono">{n}</span> · {d}</>} c={i?ok("已完成"):info("處理中")} on={!i}/>),
"瑕疵（兩行）":()=>[["高美中醫","#12 · A00001 志遠拔罐杯#1"],["示範中醫診所","#11 · B01234 示範手套(M)"]].map(([m,n],i)=>after?<N key={n} name={m} sub={n} status={i?ok("已結案"):warn("待處理")} selected={!i} onClick={go}/>:phone?<ListRow key={n} title={m} subtitle={n} trailing={i?ok("已結案"):warn("待處理")} selected={!i} onClick={go}/>:<Old2 key={n} a={m} b={n} c={i?ok("已結案"):warn("待處理")} on={!i}/>),
};
const sizes:[string,number,number,number][]=[["A",12,14,12],["B",12,13,12],["C",13,14,12]];
const sample=()=><>{[["A00001","志遠拔罐杯#1","拔罐器材"],["B01234","<停售>示範手套無粉(M)100入","醫療耗材"],["C00012","示範品名很長的商品用來看截斷效果","中醫書籍"]].map(([n,m,c],i)=><N key={n} no={n} name={<ItemNameWithTag name={m!}/>} meta={c} selected={!i} onClick={go}/>)}
 <N no="AC0001" name="高美中醫" status={ok("正常")} onClick={go}/><N no="E001" name="王小明" tag={<OutlineTag>台中店</OutlineTag>} status={ok("在職")} onClick={go}/>
 <N no="2026/12/18" name="示範包材行・示範成品" status={info("生產中")} onClick={go}/><N name="示範供應商" meta="2026/12/24 送出" status={warn("待到貨")} onClick={go}/>
 <N no="2026/12/24" name="高美中醫" sub="ERP 2201-20261224001" status={info("處理中")} onClick={go}/></>;
const only=new URLSearchParams(location.search).get("v");
if(only==="sizes")createRoot(document.getElementById("root")!).render(<ItemNameTagsContext.Provider value={{停售:"ended"}}><div style={{display:"flex",flexWrap:"wrap",gap:16,padding:14,width:phone?390:1090}}>
 {sizes.map(([k,no,name,meta])=><section key={k} className={"size-"+k} style={{width:phone?362:340}}><style>{`.size-${k} .cy-result-no{font-size:${no}px}.size-${k} .cy-result-main strong{font-size:${name}px}.size-${k} .cy-result-meta,.size-${k} .cy-result-sub{font-size:${meta}px}`}</style>
  <h2 style={{margin:"0 0 6px",fontSize:16}}>{k}：編號 {no}、名稱 {name}、右側 {meta}</h2><div className="cy-op-panel cy-md-list" style={{position:"static"}}><div className="cy-op-list">{sample()}</div></div></section>)}</div></ItemNameTagsContext.Provider>);
else if(only==="oneline"){
 const V:[string,string,()=>ReactNode][]=[
 ["銷售工單 1","單號＋客戶（單號已含日期）",()=><><N no="2201-20261224001" name="高美中醫" status={info("處理中")} selected onClick={go}/><N no="2201-20261223002" name="示範中醫聯合診所" status={ok("已完成")} onClick={go}/></>],
 ["銷售工單 2","日期＋客戶（單號點進去看）",()=><><N no="2026/12/24" name="高美中醫" status={info("處理中")} selected onClick={go}/><N no="2026/12/23" name="示範中醫聯合診所" status={ok("已完成")} onClick={go}/></>],
 ["瑕疵 1","客戶＋品名",()=><><N name="高美中醫" meta="志遠拔罐杯#1" status={warn("待處理")} selected onClick={go}/><N name="示範中醫聯合診所" meta="示範手套(M)" status={ok("已結案")} onClick={go}/></>],
 ["瑕疵 2","品號＋品名（客戶點進去看）",()=><><N no="A00001" name="志遠拔罐杯#1" status={warn("待處理")} selected onClick={go}/><N no="B01234" name="示範手套無粉(M)100入" status={ok("已結案")} onClick={go}/></>],
 ["工作日誌 1","期間＋姓名＋類型",()=><><N no="12/18~12/24" name="王小明" tag={<OutlineTag>美編</OutlineTag>} status={warn("待確認")} selected onClick={go}/><N no="12/17~12/23" name="陳大文" tag={<OutlineTag>行政</OutlineTag>} status={ok("已確認")} onClick={go}/></>],
 ["工作日誌 2","填寫日期＋姓名＋類型",()=><><N no="2026/12/24" name="王小明" tag={<OutlineTag>美編</OutlineTag>} status={warn("待確認")} selected onClick={go}/><N no="2026/12/23" name="陳大文" tag={<OutlineTag>行政</OutlineTag>} status={ok("已確認")} onClick={go}/></>],
 ["對帳單 1","月份＋廠商＋金額",()=><><N no="2026/12 月結" name="示範印刷廠" meta="12,345" status={warn("待付款")} selected onClick={go}/><N no="2026/12/18 單次" name="示範包材行" meta="8,600" status={ok("已付款")} onClick={go}/></>],
 ["對帳單 2","月份＋廠商（金額點進去看）",()=><><N no="2026/12 月結" name="示範印刷廠" status={warn("待付款")} selected onClick={go}/><N no="2026/12/18 單次" name="示範包材行" status={ok("已付款")} onClick={go}/></>]];
 createRoot(document.getElementById("root")!).render(<div style={{display:"grid",gridTemplateColumns:phone?"362px":"340px 340px",gap:14,padding:14,width:phone?390:722}}>
 {V.map(([k,d,f])=><section key={k}><div style={{fontSize:14,marginBottom:4}}><b>{k}</b>　{d}</div><div className="cy-op-panel cy-md-list" style={{position:"static"}}><div className="cy-op-list">{f()}</div></div></section>)}</div>);
}
else if(only==="item"){
 const R:[string,string,string,ReactNode?][]=[["A0012","針灸針 0.25x40","針灸針"],["A00001","志遠拔罐杯#1","拔罐器材"],["B012345","<停售>示範手套無粉(M)100入","一般耗材"],["C0123456","示範書名很長的書籍用來確認截斷的樣子(附光碟)","外版書"],["D012345","示範手部穴位模型(左手)","身體部位穴位模型"],["E012345","示範已刪除商品","",gray("ERP 已刪除")]];
 const V:[string,string,string,boolean][]=[["1","照現在排","",true],["2","名稱對齊同一條線","is-al",true],["3","名稱對齊，不放分類","is-al",false]];
 createRoot(document.getElementById("root")!).render(<ItemNameTagsContext.Provider value={{停售:"ended"}}><style>{`.is-al .cy-result-no{display:inline-block;min-width:60px;margin-right:6px}.cy-result-meta{max-width:6em;overflow:hidden;text-overflow:ellipsis}`}</style><div style={{display:"flex",flexWrap:"wrap",gap:14,padding:14,width:phone?390:1090}}>
 {V.map(([k,d,c,m])=><section key={k} className={c} style={{width:phone?362:340}}><div style={{fontSize:14,marginBottom:4}}><b>商品 {k}</b>　{d}</div><div className="cy-op-panel cy-md-list" style={{position:"static"}}><div className="cy-op-list">{R.map(([n,x,g,s],i)=><N key={n} no={n} name={<ItemNameWithTag name={x}/>} meta={m&&!s?g:undefined} status={s} selected={i===1} onClick={go}/>)}</div></div></section>)}</div></ItemNameTagsContext.Provider>);
}
else if(only==="long"){
 /** shrink：14→最小 11 逐級縮；two：放不下改 12 級兩行，列高不變；mix：先縮到 13，還放不下才兩行。 */
 const Fit=({mode,children}:{mode:string;children:ReactNode})=>{const ref=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{for(const el of ref.current!.querySelectorAll<HTMLElement>(".cy-result-main strong")){
   const over=()=>el.scrollWidth>el.clientWidth;
   if(mode==="shrink"||mode==="mix")for(let s=13.5;over()&&s>=(mode==="mix"?13:11);s-=.5)el.style.fontSize=s+"px";
   if((mode!=="shrink")&&over()){el.style.fontSize="";el.closest(".cy-result-row")!.classList.add("is-two")}
  }
  if(mode!=="shrink")for(const el of ref.current!.querySelectorAll<HTMLElement>(".cy-result-meta"))if(el.scrollWidth>el.clientWidth)el.classList.add("is-two-meta");
 },[mode]);return <div ref={ref} className="cy-op-list">{children}</div>};
 const R:[string,string,string][]=[["A00049","示範數位電子秤/2000g","其他器材"],["A00050","Sample手臂式電子血壓計(藍牙款)","醫療儀器"],["A00051","Sample優盛非接觸式紅外線額溫槍","醫療儀器"],["A00052","<特訂>Sample優盛非接觸式紅外線額溫槍","醫療儀器"],["A00053","示範雙孔低周波治療器(含貼片與導線)","醫療儀器"],["D012345","示範手部穴位模型(左手)","身體部位穴位模型"],["D012346","示範零件","整脊床/摺疊床零配件"],["D012347","示範人體骨骼模型真人比例(含支架與底座)","人體骨骼模型(中)"],["C012345","示範零件組","拔罐杯零件"],["E012345","示範已經從系統刪除的商品品名很長","!"],["B012345","示範書名特別長的中醫古籍校注與臨床應用彙編第三版(上下冊附光碟)","外版書"]];
 const V:[string,string][]=[["center","商品：分類一行 13、兩行 12"],["center12","商品：分類全部 12"]];
 createRoot(document.getElementById("root")!).render(<ItemNameTagsContext.Provider value={{特訂:"special"}}><style>{`.cy-result-no{flex:none;display:inline-block;min-width:60px;margin-right:6px}.cy-result-meta{max-width:6em;overflow:hidden;text-overflow:ellipsis}
 .cy-result-name{min-width:0}.cy-result-row.is-two{padding-block:2px}.cy-result-row.is-two .cy-result-main strong{font-size:12px;line-height:15px;white-space:normal;display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;overflow:visible}
 .is-two .fit{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}.wrap-balance .is-two .fit{text-wrap-style:balance}.is-two{height:36px}.is-two .cy-item-name-tag{line-height:13px;padding-block:0;min-height:0;font-size:11px;vertical-align:baseline}@media(max-width:820px){.is-two{height:44px}}.cy-result-meta{max-width:66px}.cy-result-meta,.cy-result-status{width:66px}.cy-result-row .cy-result-meta,.cy-result-row .cy-result-meta.is-two-meta{text-align:center}.cy-result-row .cy-result-status{justify-content:center}.wrap-center12 .cy-result-meta{font-size:12px}.cy-result-status .cy-status-chip{box-sizing:border-box;width:62px;justify-content:center;padding-inline:6px}.wrap-left .cy-result-meta,.wrap-left .cy-result-meta.is-two-meta{text-align:left}.wrap-left .cy-result-status{justify-content:flex-start}.cy-result-meta.is-two-meta{white-space:normal;font-size:12px;line-height:15px;margin-block:-4px;text-align:right;text-wrap:balance;overflow-wrap:anywhere;overflow:visible}`}</style><div style={{display:"grid",gridTemplateColumns:phone?"362px":"340px 340px",gap:14,padding:14,width:phone?390:722}}>
 {V.map(([k,d])=><section key={k} className={"wrap-"+k}><div style={{fontSize:14,marginBottom:4,fontWeight:700}}>{d}</div><div className="cy-op-panel cy-md-list" style={{position:"static"}}><Fit mode={k}>{R.map(([n,x,g],i)=><N key={n} no={n} name={<span className="fit">{x.length>3?<><ItemNameWithTag name={x.slice(0,-3)}/><span style={{whiteSpace:"nowrap"}}>{x.slice(-3)}</span></>:<ItemNameWithTag name={x}/>}</span>} meta={g==="!"?undefined:g} status={g==="!"?gray("已刪除"):undefined} selected={i===1} onClick={go}/>)}</Fit></div></section>)}</div></ItemNameTagsContext.Provider>);
}
else if(only==="customer"){
 const st=([["正常","GREEN"],["已拜訪","BLUE"],["已報價待回應","BLUE"],["少量叫貨","YELLOW"],["針灸針以外往來","YELLOW"],["三個月無叫貨","ORANGE"],["一年無往來","RED"],["不滿不再往來","RED"],["不受歡迎客戶","BLACK"],["已歇業","CLOSED"]] as const);
 const names=["高美中醫","示範中醫診所","示範聯合中醫醫療社團法人附設中醫診所","示範大學附設醫院中醫部","示範藥局","示範中醫聯合診所","示範堂中醫","示範國醫館","示範中醫","示範診所"];
 const V:[string,string][]=[["f13","標籤一行 13、兩行 11"],["f12","標籤全部 12"]];
 createRoot(document.getElementById("root")!).render(<><style>{`.cy-result-no{flex:none;display:inline-block;min-width:54px;margin-right:6px}.cust .cy-result-status{justify-content:center}.cust-wide .cy-result-status{width:90px}.cust .cy-result-status{width:66px}.cust .cy-status-pill{box-sizing:border-box;max-width:62px;padding-inline:6px;gap:2px;justify-content:center}.cust .cy-status-pill{width:62px}.cust .cy-status-pill{white-space:nowrap}
 .cust-wide .n7 .cy-status-pill{font-size:11px;padding-inline:6px}.cust .n5 .cy-status-pill{display:block;font-size:11px;line-height:13px;padding:2px 6px;border-radius:10px;width:62px;white-space:normal;text-align:center;max-width:62px;text-wrap-style:balance}
 .long .cy-result-main strong{display:flex;align-items:center;font-size:12px;line-height:15px;white-space:normal}.cust.cust-f12 .cy-status-pill{font-size:12px;line-height:14px;padding-block:1px}.cust.cust-f11 .cy-status-pill{font-size:11px;line-height:13px}.cust .cy-result-row{height:36px;padding-block:2px}@media(max-width:820px){.cust .cy-result-row{height:44px}}`}</style><div style={{display:"flex",flexWrap:"wrap",gap:14,padding:14,width:phone?390:722}}>
 {V.map(([k,d])=><section key={k} className={"cust cust-"+k} style={{width:phone?362:340}}><div style={{fontSize:14,marginBottom:4,fontWeight:700}}>客戶：{d}</div><div className="cy-op-panel cy-md-list" style={{position:"static"}}><div className="cy-op-list" ref={el=>{el?.querySelectorAll(".cy-result-row").forEach(row=>{const s=row.querySelector("strong")!;if(s.scrollWidth>s.clientWidth)row.classList.add("long")})}}>
 {st.map(([s,l],i)=><N key={s} no={"AC000"+i} name={<span>{names[i]}</span>} status={<span className={(s.length>4?"n5 ":"")+(s.length>6?"n7":"")}><StatusPill status={{id:i,name:s,light:l} as never}/></span>} selected={!i} onClick={go}/>)}</div></div></section>)}</div></>);
}
else createRoot(document.getElementById("root")!).render(<ItemNameTagsContext.Provider value={{停售:"ended"}}>
 <div style={{padding:14,width:phone?390:348}}><h2 style={{margin:"0 0 8px",fontSize:18}}>{only==="after"?"統一後":"現在"}</h2>
 {Object.entries(S).map(([k,f])=><section key={k} className="cy-worklog-op" style={{marginBottom:10}}><div style={{fontSize:13,fontWeight:700,marginBottom:3}}>{k}</div><div className="cy-op-panel cy-md-list" style={{position:"static"}}><div className="cy-op-list">{f()}</div></div></section>)}</div>
</ItemNameTagsContext.Provider>);
