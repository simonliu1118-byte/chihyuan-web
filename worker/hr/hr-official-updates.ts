import {HOLIDAY_DATASET,HR_AGENT_LAW_SOURCES,HR_DIRECT_LAW_SOURCES,HR_LAW_SOURCES,LAW_REVIEW_TEXT,OFFICIAL_UPDATE_INTERRUPTED_TEXT,type OfficialDownloadProgress,type OfficialUpdateState} from "../../shared/hr-official-updates";
import {LAW_DOWNLOAD_MAX_BYTES,LAW_DOWNLOAD_PURPOSE,OFFICIAL_DOWNLOAD_WAIT_MS} from "../../shared/official-download";
import {decodeOfficialBytes,officialText,officialUrl,parseCsv,resourceLinks,syncPayrollRules} from "./hr-payroll-import";
import {AuditService} from "../audit/audit-service";
import {HrValidationError} from "./hr-validation";
type Fetcher=typeof fetch;
const DAY=86400000;
const taipei=(now:string)=>new Date(Date.parse(now)+8*3600000).toISOString().slice(0,10);
const day=(n:number)=>new Date(n).toISOString().slice(0,10);
/** Shown to people as-is, so transport errors (English from the runtime) become Chinese. */
const errorText=(e:unknown)=>{
 if(!(e instanceof Error))return "官方來源更新失敗";
 if(e.name==="AbortError"||e.name==="TimeoutError"||/abort|timed? ?out/i.test(e.message))return "官方網站逾時沒有回應";
 if(e instanceof TypeError||/fetch failed|network|connect/i.test(e.message))return "無法連線官方網站";
 return e.message.slice(0,500);
};
type Holiday={date:string;name:string};
// Strict full-year source validation. Government makeup days are not private-sector holidays.
export function normalizeHolidays(csv:string,year:number):Holiday[]{
 const rows=parseCsv(csv),head=rows.shift()?.map(s=>s.trim())??[];
 if(head.join(",")!=="西元日期,星期,是否放假,備註")throw Error("官方日曆欄位不符");
 const start=Date.UTC(year,0,1),end=Date.UTC(year+1,0,1);
 if(rows.length!==(end-start)/DAY)throw Error("官方日曆年度不完整");
 const calendar=new Map<string,{flag:string;note:string}>();
 for(const [i,r] of rows.entries()){
  const d=day(start+i*DAY);
  if(r.length!==4||r[0].trim().replaceAll("-","").replaceAll("/","")!==d.replaceAll("-","")||!["0","2"].includes(r[2].trim()))throw Error("官方日曆日期或放假欄異常");
  calendar.set(d,{flag:r[2].trim(),note:r[3].trim()});
 }
 const result:Holiday[]=[];
 const add=(date:string,name:string)=>{if(calendar.get(date)?.flag!=="2"||result.some(r=>r.date===date))throw Error("法定日期與官方日曆不一致，請人工核對 "+date);result.push({date,name})};
 // Fixed dates from the current statutory list. The holiday flag is independently checked.
 const fixed=[["01-01","中華民國開國紀念日"],["02-28","和平紀念日"],["05-01","勞動節"],["09-28","教師節"],["10-10","國慶日"],["10-25","臺灣光復暨金門古寧頭大捷紀念日"],["12-25","行憲紀念日"]];
 for(const [md,name] of fixed)add(year+"-"+md,name);
 // Taiwan's published dates can differ from the runtime's Chinese calendar.
 const springNotes=["小年夜","農曆除夕","春節","春節","春節"];
 const spring=[...calendar].filter(([,row])=>springNotes.includes(row.note));
 if(spring.length!==springNotes.length||spring[0][0]<year+"-01-19"||spring[4][0]>year+"-02-23"||
  spring.some(([date,row],i)=>row.note!==springNotes[i]||Date.parse(date)-Date.parse(spring[0][0])!==i*DAY)){
  throw Error("官方日曆的春節日期不完整或不連續");
 }
 for(const [date,row] of spring)add(date,row.note==="農曆除夕"?"除夕":row.note);
 for(const [name,first,last] of [["端午節","05-25","07-05"],["中秋節","09-05","10-10"]]){
  const dates=[...calendar].filter(([,row])=>row.note===name);
  if(dates.length!==1||dates[0][0]<year+"-"+first||dates[0][0]>year+"-"+last){
   throw Error(name+"日期無法從官方日曆唯一辨識");
  }
  add(dates[0][0],name);
 }
 const q=[...calendar].filter(([d,r])=>d>=year+"-04-03"&&d<=year+"-04-06"&&/清明|民族掃墓/.test(r.note)&&!/補假|調整放假/.test(r.note));
 if(q.length!==1)throw Error("清明節日期無法從官方日曆唯一辨識");
 const qingming=q[0][0];add(qingming,"清明節");
 const child=year+"-04-04";
 const childDate=qingming===child?day(Date.parse(child+"T00:00:00Z")+(new Date(child+"T00:00:00Z").getUTCDay()===4?DAY:-DAY)):child;
 add(childDate,"兒童節");
 if(result.length!==16)throw Error("法定假日數量不符，請人工核對");
 return result.sort((a,b)=>a.date.localeCompare(b.date));
}
export function holidayResource(html:string,year:number):string{
 const roc=String(year-1911),urls=new Set<string>();
 for(const link of resourceLinks(html,HOLIDAY_DATASET)){
  if(link.label!=="CSV")continue;
  const url=new URL(link.url),name=url.searchParams.get("name")??"";
  if(url.hostname==="www.dgpa.gov.tw"&&url.pathname==="/FileConversion"&&name.startsWith(roc+"年")&&name.includes("辦公日曆表")&&/\.csv$/i.test(name)&&!/google/i.test(name))urls.add(officialUrl(url.href).href);
 }
 if(urls.size!==1)throw Error(year+" 年官方年度 CSV 尚未公布或來源不唯一");
 return [...urls][0];
}
/** 勞動部法規頁把中文寫成數字字元參照（&#22825;、&#x5929;），比對前先還原（user 2026-12-15）。 */
export function decodeNumericEntities(html:string):string{
 return html.replace(/&#(\d{1,7});|&#[xX]([0-9a-fA-F]{1,6});/g,(m,d,h)=>{const n=d?Number(d):parseInt(h,16);return n>0&&n<=0x10ffff?String.fromCodePoint(n):m;});
}
export function lawRevision(raw:string,name:string):string{
 const html=decodeNumericEntities(raw);
 const text=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/\s+/g," ");
 // 比對時忽略空白與換行（勞動部頁面名稱中間可能斷行）；不符時附上頁面標題與長度，方便判斷抓到的是什麼頁（user 2026-12-15）。
 const squash=(v:string)=>v.replace(/[\s\u3000]+/g,"");
 if(!squash(text).includes(squash(name))){
  const title=(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]??"").replace(/\s+/g," ").trim().slice(0,60);
  throw Error("官方法規名稱不符（頁面標題："+(title||"無")+"，"+html.length.toLocaleString("en-US")+" 字）");
 }
 // 全國法規資料庫寫「民國 113 年 07 月 31 日」；勞動部法規頁可能寫「中華民國 113 年 7 月 31 日」或「113/07/31」。
 const date="\\s*[：:]?\\s*(?:中華)?(?:民國)?\\s*(\\d{2,3})\\s*[年/.-]\\s*(\\d{1,2})\\s*[月/.-]\\s*(\\d{1,2})\\s*日?";
 const m=new RegExp("(?:最新修正日期|修正公布日期|修正日期)"+date).exec(text)??new RegExp("(?:公\\(發\\)布日期|發布日期|公布日期)"+date).exec(text);
 if(!m)throw Error("官方法規修正日期無法辨識");
 const value=(+m[1]+1911)+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0");
 if(day(Date.parse(value+"T00:00:00Z"))!==value)throw Error("官方法規日期無效");
 return value;
}
export async function claim(db:D1Database,key:string,now:string,period?:string){
 await db.prepare("INSERT OR IGNORE INTO hr_official_update_state(key) VALUES(?)").bind(key).run();
 const lease=new Date(Date.parse(now)+15*60000).toISOString();
 const r=await db.prepare("UPDATE hr_official_update_state SET checked_at=?,lease_until=?,scheduled_period=COALESCE(?,scheduled_period) WHERE key=? AND (lease_until IS NULL OR lease_until<?) AND (? IS NULL OR scheduled_period IS NULL OR scheduled_period<>?)").bind(now,lease,period??null,key,now,period??null,period??null).run();
 return r.meta.changes?lease:null;
}
export async function finish(db:D1Database,key:string,lease:string,now:string,error:string){
 await db.prepare("UPDATE hr_official_update_state SET error=?,success_at=CASE WHEN ?='' THEN ? ELSE success_at END,lease_until=NULL WHERE key=? AND lease_until=?").bind(error,error,now,key,lease).run();
}
/** 立即更新 runs in the background (ctx.waitUntil): a live lease means an update is running, whichever tab started it. */
export type OfficialRunStart={started:boolean;running:true;message:string;startedAt:string};
export const OFFICIAL_RUN_STARTED_TEXT="已開始更新";
export const OFFICIAL_RUN_RUNNING_TEXT="更新進行中，請稍候";
export async function startOfficialUpdate(exec:{waitUntil(p:Promise<unknown>):void}|undefined,now:string,isRunning:()=>Promise<boolean>,run:()=>Promise<unknown>):Promise<OfficialRunStart>{
 if(await isRunning())return {started:false,running:true,message:OFFICIAL_RUN_RUNNING_TEXT,startedAt:now};
 // The per-source lease (claim) still guards each source, so a race between two POSTs cannot run a source twice.
 const job=Promise.resolve().then(run).catch(()=>{});
 if(exec)exec.waitUntil(job);else await job;
 return {started:true,running:true,message:OFFICIAL_RUN_STARTED_TEXT,startedAt:now};
}
export async function officialRunning(db:D1Database,like:string,now:string):Promise<boolean>{
 return !!(await db.prepare("SELECT 1 AS n FROM hr_official_update_state WHERE key LIKE ? AND lease_until>? LIMIT 1").bind(like,now).first());
}
/** Every finished run (success or failure) sets lease_until NULL, so a lease that is set but expired means the run was cut off: reported as failed at read time, nothing is written at start. */
export const INTERRUPTED_SQL="CASE WHEN lease_until IS NOT NULL AND lease_until<=? THEN '"+OFFICIAL_UPDATE_INTERRUPTED_TEXT+"' ELSE error END";
export async function officialUpdateStatus(db:D1Database,kind:"holidays"|"legal",now:string=new Date().toISOString()){
 const rows=(await db.prepare("SELECT key,checked_at,success_at,"+INTERRUPTED_SQL+" AS error,revision,review_required,source_url,CASE WHEN lease_until>? THEN 1 ELSE 0 END AS running FROM hr_official_update_state WHERE key LIKE ? ORDER BY key").bind(now,now,kind==="holidays"?"holiday:%":"law:%").all<OfficialUpdateState>()).results??[];
 if(kind!=="legal")return rows;
 const jobs=(await db.prepare("SELECT target_code,status,created_at,started_at,completed_at FROM erp_item_queries WHERE query_type='OFFICIAL_DOWNLOAD' AND item_no=? ORDER BY created_at DESC LIMIT 100").bind(LAW_DOWNLOAD_PURPOSE).all<{target_code:string|null;status:string;created_at:string;started_at:string|null;completed_at:string|null}>()).results??[];
 const latest=new Map<string,OfficialDownloadProgress>();
 for(const j of jobs)if(j.target_code&&!latest.has("law:"+j.target_code))latest.set("law:"+j.target_code,{status:j.status,createdAt:j.created_at,startedAt:j.started_at,completedAt:j.completed_at});
 return rows.map(r=>{const d=HR_AGENT_LAW_SOURCES.some(x=>"law:"+x.key===r.key)?latest.get(r.key)??null:null;return {...r,waiting:d&&(d.status==="QUEUED"||d.status==="RUNNING")?1:0,download:d}});
}
/** 鈴鐺：有修正（待核對、沒有錯誤）的法規；人事權限（超級管理員）才查。 */
export async function legalReviewPending(db:D1Database,allowed:boolean):Promise<{count:number;names:string[]}>{
 if(!allowed)return {count:0,names:[]};
 const rows=(await db.prepare("SELECT key FROM hr_official_update_state WHERE key LIKE 'law:%' AND review_required=1 AND error='' ORDER BY key LIMIT 100").all<{key:string}>()).results??[];
 const name=(key:string):string|undefined=>HR_LAW_SOURCES.find(x=>"law:"+x.key===key)?.name;
 const names=rows.map(r=>name(r.key)).filter((n):n is string=>!!n);
 return {count:names.length,names};
}
/** First fetch is a baseline (not flagged). Only a later change of revision date flags 待核對; an unacknowledged flag stays. */
const reviewFlag=(previous:{revision:string;review_required:number}|null,revision:string)=>previous?.revision?(previous.revision!==revision||previous.review_required?1:0):0;
const revisionMessage=(previous:{revision:string}|null,revision:string)=>!previous?.revision?"首次建立基準":previous.revision!==revision?"修正日期異動，"+LAW_REVIEW_TEXT:"修正日期未變";
/** Phase 1 for 勞動部 laws: queue one OFFICIAL_DOWNLOAD per URL for the company PC; the site never fetches laws.mol.gov.tw itself. */
export async function queueLawDownload(db:D1Database,source:(typeof HR_LAW_SOURCES)[number],now:string){
 const id=crypto.randomUUID(),params={url:source.url,purpose:LAW_DOWNLOAD_PURPOSE,maxBytes:LAW_DOWNLOAD_MAX_BYTES,lawKey:source.key,lawName:source.name};
 const made=await db.prepare("INSERT INTO erp_item_queries(id,owner_member_id,item_no,status,created_at,expires_at,query_type,keyword,target_code,include_history,include_cost) SELECT ?1,NULL,?2,'QUEUED',?3,?4,'OFFICIAL_DOWNLOAD',?5,?6,0,0 WHERE NOT EXISTS(SELECT 1 FROM erp_item_queries WHERE query_type='OFFICIAL_DOWNLOAD' AND status IN('QUEUED','RUNNING') AND json_extract(keyword,'$.url')=?7)")
  .bind(id,LAW_DOWNLOAD_PURPOSE,now,new Date(Date.parse(now)+OFFICIAL_DOWNLOAD_WAIT_MS).toISOString(),JSON.stringify(params),source.key,source.url).run();
 if(made.meta.changes)await new AuditService(db).record({entityType:"erp_item_query",entityKey:id,action:"erp_item_query.created",actorEmployeeId:null,statusTo:"QUEUED",metadata:{queryType:"OFFICIAL_DOWNLOAD",purpose:LAW_DOWNLOAD_PURPOSE,url:source.url}});
 return made.meta.changes>0;
}
export const lawSourceByUrl=(url:string)=>HR_AGENT_LAW_SOURCES.find(x=>x.url===url);
/** A failed or unfinished company-PC download shows its Chinese reason on the law row; an earlier revision stays. */
export function lawDownloadFailureStatements(db:D1Database,key:string,message:string,now:string){
 return [db.prepare("INSERT OR IGNORE INTO hr_official_update_state(key) VALUES(?)").bind(key),
  db.prepare("UPDATE hr_official_update_state SET checked_at=?,error=?,lease_until=NULL WHERE key=?").bind(now,message.slice(0,500),key)];
}
/** Phase 2: the downloaded page goes through the same revision parser and baseline/review rule as a direct fetch. Throws a Chinese message on unreadable content. */
export async function lawDownloadStatements(db:D1Database,url:string,bytes:Uint8Array,now:string){
 const source=lawSourceByUrl(url);if(!source)throw Error("法規網址不在核准清單");
 const key="law:"+source.key,revision=lawRevision(decodeOfficialBytes(bytes),source.name);
 const previous=await db.prepare("SELECT revision,review_required FROM hr_official_update_state WHERE key=?").bind(key).first<{revision:string;review_required:number}>();
 const flag=reviewFlag(previous,revision);
 const statements=[db.prepare("INSERT OR IGNORE INTO hr_official_update_state(key) VALUES(?)").bind(key),
  db.prepare("UPDATE hr_official_update_state SET revision=?,review_required=?,source_url=?,checked_at=?,success_at=?,error='',lease_until=NULL WHERE key=?").bind(revision,flag,source.url,now,now,key)];
 return {statements,message:revisionMessage(previous,revision),revision};
}
/** Clears 待核對 once a person has read the changed law; the next revision change sets it again. */
export async function acknowledgeLaw(db:D1Database,key:unknown,actor:number|null){
 if(typeof key!=="string"||!/^law:[a-z-]+$/.test(key))throw new HrValidationError("key","法規項目不正確");
 const row=await db.prepare("SELECT revision,review_required FROM hr_official_update_state WHERE key=?").bind(key).first<{revision:string;review_required:number}>();
 if(!row)throw new HrValidationError("key","法規尚未檢查",404);
 if(!row.review_required)return {saved:true};
 await db.batch([db.prepare("UPDATE hr_official_update_state SET review_required=0 WHERE key=? AND revision=?").bind(key,row.revision),
  new AuditService(db).prepareRecord({entityType:"hr_setting",entityKey:key,action:"hr_setting.updated",actorEmployeeId:actor,requestId:crypto.randomUUID(),before:{reviewRequired:true,revision:row.revision},after:{reviewRequired:false,revision:row.revision}})]);
 return {saved:true};
}
export async function updateHolidays(db:D1Database,now:string,actor:number|null,transport:Fetcher=fetch,period?:string){
 const year=Number(taipei(now).slice(0,4)),out:{year:number;ok:boolean;message:string}[]=[];
 for(const y of [year,year+1]){
  const key="holiday:"+y,lease=await claim(db,key,now,period);
  if(!lease){out.push({year:y,ok:false,message:"已執行或更新中"});continue}
  try{
   const html=await officialText(HOLIDAY_DATASET,transport),url=holidayResource(html,y),list=normalizeHolidays(await officialText(url,transport),y);
   const before=(await db.prepare("SELECT date,name,source FROM hr_holidays WHERE date>=? AND date<? ORDER BY date").bind(y+"-01-01",(y+1)+"-01-01").all<{date:string;name:string;source:string}>()).results??[];
   const dates=new Set(list.map(x=>x.date));
   const statements=[db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM hr_official_update_state WHERE key=? AND lease_until=?) THEN 1 ELSE json(\x27\x27) END").bind(key,lease),...list.map(x=>db.prepare("INSERT INTO hr_holidays(date,name,note,source) SELECT ?,?,'','official' WHERE NOT EXISTS(SELECT 1 FROM hr_holiday_exclusions WHERE date=?) ON CONFLICT(date) DO UPDATE SET name=excluded.name WHERE hr_holidays.source='official' AND hr_holidays.date>=?").bind(x.date,x.name,x.date,taipei(now)))];
   for(const old of before)if(old.source==="official"&&!dates.has(old.date)&&old.date>=taipei(now))statements.push(db.prepare("DELETE FROM hr_holidays WHERE date=? AND source='official'").bind(old.date));
   statements.push(new AuditService(db).prepareRecord({entityType:"hr_setting",entityKey:key,action:"hr_setting.updated",actorEmployeeId:actor,requestId:crypto.randomUUID(),after:{source:url,dates:list.map(x=>x.date)}}));
   statements.push(db.prepare("UPDATE hr_official_update_state SET source_url=?,success_at=?,error='',lease_until=NULL WHERE key=? AND lease_until=?").bind(url,now,key,lease));
   await db.batch(statements);out.push({year:y,ok:true,message:"已核對 16 個法定假日，保留人工設定"});
  }catch(e){const error=errorText(e);await finish(db,key,lease,now,error);out.push({year:y,ok:false,message:error})}
 }
 return out;
}
export async function updateLaws(db:D1Database,now:string,transport:Fetcher=fetch,period?:string){
 const out:{key:string;ok:boolean;message:string}[]=[];
 for(let i=0;i<HR_DIRECT_LAW_SOURCES.length;i+=3)await Promise.all(HR_DIRECT_LAW_SOURCES.slice(i,i+3).map(async source=>{
  const key="law:"+source.key,lease=await claim(db,key,now,period);
  if(!lease){out.push({key,ok:false,message:"已執行或更新中"});return}
  try{
   const revision=lawRevision(await officialText(source.url,transport),source.name);
   const previous=await db.prepare("SELECT revision,review_required FROM hr_official_update_state WHERE key=?").bind(key).first<{revision:string;review_required:number}>();
   await db.prepare("UPDATE hr_official_update_state SET revision=?,review_required=?,source_url=?,success_at=?,error='',lease_until=NULL WHERE key=? AND lease_until=?").bind(revision,reviewFlag(previous,revision),source.url,now,key,lease).run();
   out.push({key,ok:true,message:revisionMessage(previous,revision)});
  }catch(e){const error=errorText(e);await finish(db,key,lease,now,error);out.push({key,ok:false,message:error})}
 }));
 // laws.mol.gov.tw refuses cloud IPs: ask the company PC (ERP Agent) instead, never fetch directly.
 for(const source of HR_AGENT_LAW_SOURCES){
  const key="law:"+source.key,lease=await claim(db,key,now,period);
  if(!lease){out.push({key,ok:false,message:"已執行或更新中"});continue}
  try{
   const queued=await queueLawDownload(db,source,now);
   await db.prepare("UPDATE hr_official_update_state SET error='',lease_until=NULL WHERE key=? AND lease_until=?").bind(key,lease).run();
   out.push({key,ok:true,message:queued?"已排入公司電腦下載，等待中":"公司電腦下載中或等待中"});
  }catch(e){const error=errorText(e);await finish(db,key,lease,now,error);out.push({key,ok:false,message:error})}
 }
 return out.sort((a,b)=>a.key.localeCompare(b.key));
}
/** Daily: a 勞動部 law whose last download failed (offline, rejected, unreadable) and has no pending job asks the company PC again. */
export async function retryLawDownloads(db:D1Database,now:string){
 const pending=(await db.prepare("SELECT json_extract(keyword,'$.url') AS url FROM erp_item_queries WHERE query_type='OFFICIAL_DOWNLOAD' AND item_no=? AND status IN('QUEUED','RUNNING')").bind(LAW_DOWNLOAD_PURPOSE).all<{url:string}>()).results??[];
 for(const source of HR_AGENT_LAW_SOURCES){
  if(pending.some(p=>p.url===source.url))continue;
  const row=await db.prepare("SELECT error FROM hr_official_update_state WHERE key=?").bind("law:"+source.key).first<{error:string}>();
  if(row?.error&&await queueLawDownload(db,source,now))await db.prepare("UPDATE hr_official_update_state SET error='',checked_at=? WHERE key=?").bind(now,"law:"+source.key).run();
 }
}
export async function scheduledPayrollUpdate(db:D1Database,now:string,transport:Fetcher=fetch){
 const period=taipei(now),key="schedule:payroll",lease=await claim(db,key,now,period);
 if(!lease)return;
 try{const results=await syncPayrollRules(db,now,transport);await finish(db,key,lease,now,results.filter(r=>!r.ok).map(r=>r.kind+":"+r.message).join("；").slice(0,500))}catch(e){await finish(db,key,lease,now,errorText(e))}
}
export const officialUpdatePeriod=taipei;

/** 立即更新 (法定級距) in the background: a live per-kind lease means an update is running. */
export async function startPayrollRuleSync(db:D1Database,exec:{waitUntil(p:Promise<unknown>):void}|undefined,now:string){
 return startOfficialUpdate(exec,now,async()=>!!(await db.prepare("SELECT 1 AS n FROM hr_payroll_sync_state WHERE lease_until>? LIMIT 1").bind(now).first()),()=>syncPayrollRules(db,now));
}
export function startHolidayUpdate(db:D1Database,exec:{waitUntil(p:Promise<unknown>):void}|undefined,now:string,actor:number|null){
 return startOfficialUpdate(exec,now,()=>officialRunning(db,"holiday:%",now),()=>updateHolidays(db,now,actor));
}
export function startLawUpdate(db:D1Database,exec:{waitUntil(p:Promise<unknown>):void}|undefined,now:string){
 return startOfficialUpdate(exec,now,()=>officialRunning(db,"law:%",now),()=>updateLaws(db,now));
}
