import {BANK_DIRECTORY_KEY,BANK_DIRECTORY_URL,type BankLookup,type BankOption} from "../../shared/hr-bank";
import {AuditService} from "../audit/audit-service";
import {INTERRUPTED_SQL,claim,finish,officialRunning,startOfficialUpdate} from "./hr-official-updates";
import {parseCsv} from "./hr-payroll-import";
import {HrValidationError} from "./hr-validation";

/**
 * 金融機構總分支機構代號：官方清單（財金公司開放資料，來源網址只在 shared/hr-bank.ts 一處）於正式環境下載，
 * 存在 hr_bank_directory；不內建任何清單。下載時間掛在既有的人事官方資料排程，另有管理員「立即更新」。
 */
type Fetcher=typeof fetch;
export interface BankDirectoryRow{bankCode:string;branchCode:string;bankName:string;branchName:string}
const LIMIT=3_000_000,CHUNK=300;
const HEAD="銀行代號/總機構代碼,分支機構代號,金融機構名稱,分支機構名稱,地址";
const errorText=(e:unknown)=>e instanceof Error?e.message.slice(0,500):"官方銀行清單更新失敗";

/** Strict parse: the header must match, every branch row needs a 3-digit bank and 4-digit branch code. Head-office rows (no branch code) are skipped. */
export function parseBankDirectory(csv:string):BankDirectoryRow[]{
 const rows=parseCsv(csv.replace(/^﻿/,"")),head=rows.shift()?.map(s=>s.trim()).join(",");
 if(head!==HEAD)throw Error("官方銀行清單欄位不符");
 const seen=new Set<string>(),out:BankDirectoryRow[]=[];
 for(const r of rows){
  if(r.length===1&&!r[0].trim())continue;
  if(r.length!==5)throw Error("官方銀行清單列格式異常");
  const bankCode=r[0].trim(),branchCode=r[1].trim(),bankName=r[2].trim(),branchName=r[3].trim();
  if(!/^\d{3}$/.test(bankCode))throw Error("官方銀行清單銀行代號異常");
  if(!branchCode)continue;
  if(!/^\d{4}$/.test(branchCode)||!bankName||!branchName||bankName.length>60||branchName.length>60)throw Error("官方銀行清單分行資料異常");
  const key=bankCode+branchCode;
  if(seen.has(key))continue;
  seen.add(key);out.push({bankCode,branchCode,bankName,branchName});
 }
 // A truncated or wrong file must never replace a good list.
 if(out.length<1000)throw Error("官方銀行清單筆數過少，已保留原清單");
 return out;
}
async function download(transport:Fetcher):Promise<string>{
 const url=new URL(BANK_DIRECTORY_URL);
 if(url.protocol!=="https:"||url.port||url.username||url.password)throw Error("非核准官方資料來源");
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
 try{
  const r=await transport(url.href,{redirect:"manual",signal:controller.signal,headers:{Accept:"text/csv,*/*","User-Agent":"CYWEB-Payroll/1.0"}});
  if(!r.ok)throw Error("官方銀行清單來源HTTP "+r.status+"（"+url.hostname+"）");
  const reader=r.body?.getReader();if(!reader)throw Error("官方銀行清單沒有內容");
  const chunks:Uint8Array[]=[];let size=0;
  try{while(true){const item=await reader.read();if(item.done)break;size+=item.value.byteLength;if(size>LIMIT)throw Error("官方銀行清單過大");chunks.push(item.value)}}finally{await reader.cancel().catch(()=>{})}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength}
  try{return new TextDecoder("utf-8",{fatal:true,ignoreBOM:false}).decode(bytes)}catch{return new TextDecoder("big5",{fatal:true,ignoreBOM:false}).decode(bytes)}
 }finally{clearTimeout(timer)}
}
/** 下載時整理好的選單，一份一列：代碼、名稱空白是全部銀行，其他是那家銀行的分行。不必每次掃過官方清單（約 4,900 列）。 */
const readyList=(db:D1Database,code="",name="")=>db.prepare("SELECT branch_count,options_json FROM hr_bank_directory_lists WHERE bank_code=? AND bank_name=?").bind(code,name).first<{branch_count:number;options_json:string}>();
export async function bankOptions(db:D1Database):Promise<BankOption[]>{
 const row=await readyList(db);if(row)return JSON.parse(row.options_json) as BankOption[];
 return (await db.prepare("SELECT DISTINCT bank_code AS code,bank_name AS name FROM hr_bank_directory ORDER BY code,name").all<BankOption>()).results;
}
/** 一家銀行的分行；同一代碼可能有好幾家農會，所以連名稱一起比對。 */
export async function branchOptions(db:D1Database,code:string,name:string):Promise<BankOption[]>{
 const row=await readyList(db,code,name);if(row)return JSON.parse(row.options_json) as BankOption[];
 return (await db.prepare("SELECT branch_code AS code,branch_name AS name FROM hr_bank_directory WHERE bank_code=? AND bank_name=? ORDER BY branch_code").bind(code,name).all<BankOption>()).results;
}
export async function directoryCount(db:D1Database):Promise<number>{
 return (await readyList(db))?.branch_count??(await db.prepare("SELECT COUNT(*) AS n FROM hr_bank_directory").first<{n:number}>())?.n??0;
}
export async function bankDirectoryStatus(db:D1Database,now:string=new Date().toISOString()){
 const state=await db.prepare("SELECT key,checked_at,success_at,"+INTERRUPTED_SQL+" AS error,revision,review_required,source_url,CASE WHEN lease_until>? THEN 1 ELSE 0 END AS running FROM hr_official_update_state WHERE key=?").bind(now,now,BANK_DIRECTORY_KEY).first<{running:number}>();
 return {count:await directoryCount(db),sourceUrl:BANK_DIRECTORY_URL,state:state??null,running:!!state?.running};
}
/** Shared codes occur across agricultural and fisheries associations. Keep distinct institutions. */
export async function bankDirectoryQuery(db:D1Database,q:URLSearchParams){
 const bank=q.get("bank");
 if(q.get("options")!=="1")return lookupBank(db,bank,q.get("branch"));
 if(bank!==null&&!/^\d{3}$/.test(bank))throw new HrValidationError("bank","銀行代碼須為 3 碼數字");
 return bank===null?bankOptions(db):branchOptions(db,bank,q.get("name")??"");
}
/** One round trip per lookup; unknown codes return null names so the form falls back to manual entry. */
export async function lookupBank(db:D1Database,bank:string|null,branch:string|null):Promise<BankLookup>{
 if(bank!==null&&!/^\d{3}$/.test(bank))throw new HrValidationError("bank","銀行代碼須為 3 碼數字");
 if(branch!==null&&!/^\d{4}$/.test(branch))throw new HrValidationError("branch","分行代碼須為 4 碼數字");
 const count=await directoryCount(db);
 const bankName=bank?(await db.prepare("SELECT bank_name FROM hr_bank_directory WHERE bank_code=? LIMIT 1").bind(bank).first<{bank_name:string}>())?.bank_name??null:null;
 const branchName=bank&&branch?(await db.prepare("SELECT branch_name FROM hr_bank_directory WHERE bank_code=? AND branch_code=?").bind(bank,branch).first<{branch_name:string}>())?.branch_name??null:null;
 return {bankName,branchName,directoryCount:count};
}
/** [銀行代碼, 銀行名稱, 分行數, 選項]；第一列是全部銀行。 */
function menuLists(list:BankDirectoryRow[]):[string,string,number,BankOption[]][]{
 const order=(a:BankOption,b:BankOption)=>a.code<b.code?-1:a.code>b.code?1:a.name<b.name?-1:1,banks=new Map<string,[BankOption,BankOption[]]>();
 for(const r of list){
  const key=r.bankCode+" "+r.bankName,entry=banks.get(key)??[{code:r.bankCode,name:r.bankName},[]];
  entry[1].push({code:r.branchCode,name:r.branchName});banks.set(key,entry);
 }
 const sorted=[...banks.values()].sort((a,b)=>order(a[0],b[0]));
 return [["","",list.length,sorted.map(([bank])=>bank)],...sorted.map(([bank,branches]):[string,string,number,BankOption[]]=>[bank.code,bank.name,branches.length,branches.sort(order)])];
}
/** Replaces the whole list in one batch; the lease keeps two runs from overlapping. */
export async function updateBankDirectory(db:D1Database,now:string,actor:number|null,transport:Fetcher=fetch,period?:string){
 const lease=await claim(db,BANK_DIRECTORY_KEY,now,period);
 if(!lease)return {ok:false,message:"已執行或更新中",count:0};
 try{
  const list=parseBankDirectory(await download(transport));
  const statements:D1PreparedStatement[]=[
   db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM hr_official_update_state WHERE key=? AND lease_until=?) THEN 1 ELSE json('') END").bind(BANK_DIRECTORY_KEY,lease),
   db.prepare("DELETE FROM hr_bank_directory")];
  for(let i=0;i<list.length;i+=CHUNK)statements.push(db.prepare("INSERT INTO hr_bank_directory(bank_code,branch_code,bank_name,branch_name) SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]') FROM json_each(?)")
   .bind(JSON.stringify(list.slice(i,i+CHUNK).map(r=>[r.bankCode,r.branchCode,r.bankName,r.branchName]))));
  const lists=menuLists(list);
  statements.push(db.prepare("DELETE FROM hr_bank_directory_lists"));
  for(let i=0;i<lists.length;i+=CHUNK)statements.push(db.prepare("INSERT INTO hr_bank_directory_lists(bank_code,bank_name,branch_count,options_json) SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]') FROM json_each(?)")
   .bind(JSON.stringify(lists.slice(i,i+CHUNK))));
  statements.push(new AuditService(db).prepareRecord({entityType:"hr_setting",entityKey:BANK_DIRECTORY_KEY,action:"hr_setting.updated",actorEmployeeId:actor,requestId:crypto.randomUUID(),after:{source:BANK_DIRECTORY_URL,count:list.length}}));
  statements.push(db.prepare("UPDATE hr_official_update_state SET source_url=?,revision=?,success_at=?,error='',lease_until=NULL WHERE key=? AND lease_until=?").bind(BANK_DIRECTORY_URL,String(list.length),now,BANK_DIRECTORY_KEY,lease));
  await db.batch(statements);
  return {ok:true,message:"已更新 "+list.length+" 筆分行資料",count:list.length};
 }catch(e){const error=errorText(e);await finish(db,BANK_DIRECTORY_KEY,lease,now,error);return {ok:false,message:error,count:0}}
}

/** POST handler body: starts the download in the background and returns at once. */
export function startBankDirectoryUpdate(db:D1Database,exec:{waitUntil(p:Promise<unknown>):void}|undefined,now:string,actor:number|null){
 return startOfficialUpdate(exec,now,()=>officialRunning(db,BANK_DIRECTORY_KEY,now),()=>updateBankDirectory(db,now,actor));
}
