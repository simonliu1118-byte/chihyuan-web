import {requireIdentity} from "../auth/guard";
import {checkModuleAccess,resolveAppMember,type AppMemberRecord} from "../auth/app-access";
import {identityClient,type IdentityRuntimeEnv} from "./auth-routes";
import {readJsonObject,RequestInputError} from "./request";
import {failure,success} from "./response";
import type {IdentityPrincipal} from "../identity/contract";
import {bankChangePending} from "../hr/hr-bank-account";
import {erpMissingPending} from "../item/erp-missing";
import {financePending,type FinancePending} from "../finance/receipts";
import {salesOrderPending,type SalesOrderPending} from "../sales-order/erp-read";
import {legalProposalPending} from "../hr/hr-legal-proposals";
import {legalSchedulePending} from "../hr/hr-legal-schedule";
import {markPriceDeskSeen,NO_PRICE_DESK,priceDeskPending,PriceDeskAlertInputError,type PriceDeskPending} from "../item/item-price-desk-alerts";
import type {HubNotice,HubReminder,HubReminderCounts,HubPage,HubRecipient,HubReadReceipt,HubSummary,NoticeKind,PersonalTodo} from "../../shared/home-hub";

type Arg = string|number|null;
type Db = D1Database;
class Problem extends Error {constructor(readonly code:string,message:string,readonly status=400){super(message)}}
const many=async<T>(db:Db,sql:string,...args:Arg[]):Promise<T[]>=>((await db.prepare(sql).bind(...args).all<T>()).results??[]) as T[];
const one=<T>(db:Db,sql:string,...args:Arg[]):Promise<T|null>=>db.prepare(sql).bind(...args).first<T>();
const idOf=(raw:string|null):number=>{
 if(!raw||!/^[1-9]\d*$/.test(raw)||!Number.isSafeInteger(Number(raw)))throw new Problem("HUB_INVALID_ID","項目編號不正確");
 return Number(raw);
};
const uuid=(value:string):string=>{
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))throw new Problem("HUB_INVALID_ID","通知編號不正確");
 return value.toLowerCase();
};
const text=(v:unknown,label:string,max:number,required=false):string=>{
 if(typeof v!=="string")throw new Problem("HUB_INVALID",label+"格式不正確");
 const s=v.trim();
 if([...s].length>max||(required&&!s))throw new Problem("HUB_INVALID",label+"長度不正確");
 return s;
};
const limit=(raw:string|null,fallback:number,max:number):number=>{
 if(!raw)return fallback;
 if(!/^\d{1,3}$/.test(raw))throw new Problem("HUB_INVALID","分頁數量不正確");
 const n=Number(raw);
 if(n<1||n>max)throw new Problem("HUB_INVALID","分頁數量不正確");
 return n;
};
function taipeiDay(now=new Date()):string{
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now).map(x=>[x.type,x.value]));
 return p.year+"-"+p.month+"-"+p.day;
}
function todoDate(value:unknown):string|null{
 if(value===null||value==="")return null;
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw new Problem("HUB_INVALID","到期日期不正確");
 const t=new Date(value+"T00:00:00.000Z");
 if(!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==value)throw new Problem("HUB_INVALID","到期日期不正確");
 return value;
}
function todoTime(value:unknown):string|null{
 if(value===null||value==="")return null;
 if(typeof value!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))throw new Problem("HUB_INVALID","到期時間不正確");
 return value;
}
function todoPriority(value:unknown):"normal"|"important"{
 if(value!=="normal"&&value!=="important")throw new Problem("HUB_INVALID","優先程度不正確");
 return value;
}
function kindOf(value:string|null):NoticeKind{
 if(value!=="company"&&value!=="personal")throw new Problem("HUB_INVALID","通知頁籤不正確");
 return value;
}
function noticeCursor(value:string|null):[string,string]|null{
 if(!value)return null;
 const i=value.indexOf("|"),at=value.slice(0,i),id=value.slice(i+1);
 if(i<0||!/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(at))throw new Problem("HUB_INVALID","分頁位置不正確");
 return [at,uuid(id)];
}
type TodoRow={id:number;title:string;detail:string;due_date:string|null;due_time:string|null;priority:"normal"|"important";completed_at:string|null;created_at:string;updated_at:string};
const todo=(r:TodoRow):PersonalTodo=>({id:r.id,title:r.title,detail:r.detail,dueDate:r.due_date,dueTime:r.due_time,priority:r.priority,completedAt:r.completed_at,createdAt:r.created_at,updatedAt:r.updated_at});
type NoticeRow={id:string;kind:NoticeKind;title:string;body:string;author_name:string;created_at:string;read_at:string|null;revoked_at:string|null;recipient_count:number;read_count:number};
const notice=(r:NoticeRow):HubNotice=>({id:r.id,kind:r.kind,title:r.title,body:r.body,authorName:r.author_name,createdAt:r.created_at,readAt:r.read_at,revokedAt:r.revoked_at,recipientCount:r.recipient_count,readCount:r.read_count});
const TODO_SELECT="SELECT id,title,detail,due_date,due_time,priority,completed_at,created_at,updated_at FROM personal_todos";
// Company notices issued before a member joined count as read (user 2026-11-09): binds cutoff, then member id.
const NOTICE_SELECT="SELECT n.id,n.kind,n.title,n.body,n.author_name,n.created_at,n.revoked_at,COALESCE(rr.read_at,CASE WHEN n.kind='company' AND n.created_at<? THEN n.created_at END) AS read_at,"+
 " (SELECT COUNT(*) FROM hub_notice_recipients rc WHERE rc.notice_id=n.id) AS recipient_count,"+
 " (SELECT COUNT(*) FROM hub_notice_reads rd WHERE rd.notice_id=n.id) AS read_count FROM hub_notices n"+
 " LEFT JOIN hub_notice_reads rr ON rr.notice_id=n.id AND rr.member_id=?";
async function permission(db:Db,principal:IdentityPrincipal,kind:NoticeKind):Promise<boolean>{
 const code=kind==="company"?"ANNOUNCEMENT_PUBLISH":"PERSONAL_NOTICE_SEND";
 return (await checkModuleAccess(db,principal,code)).allowed;
}
/** BOT 待審稿件（user 2026-12-05：通知有 BOT 管理中心權限的人，並列入首頁待辦）。新版取代的舊稿與外部已完成的不算。 */
async function botPending(db:Db,day:string,allowed:boolean):Promise<{bot:number;botOverdue:number}>{
 if(!allowed)return {bot:0,botOverdue:0};
 const row=await one<{bot:number;overdue:number}>(db,"SELECT COUNT(*) AS bot,COALESCE(SUM(CASE WHEN date(d.created_at,'+8 hours')<? THEN 1 ELSE 0 END),0) AS overdue FROM bot_drafts d WHERE d.review_status='pending' AND d.externally_completed_at IS NULL AND NOT EXISTS(SELECT 1 FROM bot_drafts newer WHERE newer.previous_draft_id=d.id)",day);
 return {bot:row?.bot??0,botOverdue:row?.overdue??0};
}
/** 品名標籤待確認（user 2026-12-12）：有「品名標籤通知」權限的人（含超級管理員）鈴鐺多一行；確認後自己消失。 */
type TagPending={count:number;tags:string[]};
const NO_TAGS:TagPending={count:0,tags:[]};
async function nameTagPending(db:Db,allowed:boolean):Promise<TagPending>{
 if(!allowed)return NO_TAGS;
 const rows=await many<{tag:string}>(db,"SELECT tag FROM item_name_tags WHERE status='pending' ORDER BY first_seen_at,tag LIMIT 100");
 return {count:rows.length,tags:rows.map(r=>r.tag)};
}
/** 價格觀測室通知（user 2026-12-13，第二階段）：有「商品」權限的管理員以上（ADMIN、SUPER_ADMIN）鈴鐺多出要看的商品；不顯示價格。 */
const PRICE_DESK_LINES=5;
async function priceDeskAllowed(db:Db,principal:IdentityPrincipal):Promise<boolean>{
 if(principal.workspaceRole!=="ADMIN"&&principal.workspaceRole!=="SUPER_ADMIN")return false;
 return (await checkModuleAccess(db,principal,"ITEMS")).allowed;
}
type BankPending={count:number;names:string[]};
const NO_BANK:BankPending={count:0,names:[]};
const NO_LEGAL:BankPending=NO_BANK;
const NO_FINANCE:FinancePending={reconcile:0,replied:0,due:0,bounced:0,unsettled:0,difference:0,mine:[]};
const NO_SALES:SalesOrderPending={pricing:[],waiting:0,problem:0};
const salesTotal=(s:SalesOrderPending)=>s.pricing.length+s.waiting+s.problem;
const financeTotal=(f:FinancePending)=>f.reconcile+f.replied+f.due+f.bounced+f.unsettled+f.difference+f.mine.length;
/** BOT 受阻（V0.34.8）：最後回報 blocked，且之後沒有回報、完成、送出、送審、巡視。通知有 BOT 管理中心權限的人，去找 BOT 確認。 */
async function botBlockedList(db:Db,allowed:boolean):Promise<string[]>{
 if(!allowed)return [];
 const rows=(await db.prepare("SELECT b.label FROM bot_profiles b WHERE b.status='blocked' AND NOT EXISTS(SELECT 1 FROM bot_reports x WHERE x.bot_id=b.id AND x.reported_at>b.updated_at) AND NOT EXISTS(SELECT 1 FROM bot_completions x WHERE x.bot_id=b.id AND x.completed_at>b.updated_at) AND NOT EXISTS(SELECT 1 FROM bot_deliveries x WHERE x.bot_id=b.id AND x.sent_at>b.updated_at) AND NOT EXISTS(SELECT 1 FROM bot_drafts x WHERE x.bot_id=b.id AND x.created_at>b.updated_at) AND NOT EXISTS(SELECT 1 FROM bot_patrol_sessions x WHERE x.bot_id=b.id AND x.updated_at>b.updated_at) ORDER BY b.id").all<{label:string}>()).results??[];
 return rows.map(r=>r.label);
}
async function counts(db:Db,memberId:number,day:string,cutoff:string,botAllowed=false,tagPending:TagPending=NO_TAGS,price:PriceDeskPending=NO_PRICE_DESK,bank:BankPending=NO_BANK,legal:BankPending=NO_LEGAL,proposals:BankPending=NO_LEGAL,finance:FinancePending=NO_FINANCE,missing=0,sales:SalesOrderPending=NO_SALES):Promise<HubReminderCounts>{
 const result=await one<{overdue:number;today:number;personal:number;company:number}>(db,
 "SELECT"+
 " (SELECT COUNT(*) FROM personal_todos t WHERE t.member_id=? AND t.completed_at IS NULL AND t.due_date < ?) AS overdue,"+
 " (SELECT COUNT(*) FROM personal_todos t WHERE t.member_id=? AND t.completed_at IS NULL AND t.due_date=?) AS today,"+
 " (SELECT COUNT(*) FROM hub_notices n JOIN hub_notice_recipients r ON r.notice_id=n.id WHERE n.kind='personal' AND r.member_id=? AND n.revoked_at IS NULL AND NOT EXISTS(SELECT 1 FROM hub_notice_reads rd WHERE rd.notice_id=n.id AND rd.member_id=?)) AS personal,"+
 " (SELECT COUNT(*) FROM hub_notices n WHERE n.kind='company' AND n.revoked_at IS NULL AND n.created_at>=? AND NOT EXISTS(SELECT 1 FROM hub_notice_reads rd WHERE rd.notice_id=n.id AND rd.member_id=?)) AS company",
 memberId,day,memberId,day,memberId,memberId,cutoff,memberId);
 const c={overdue:result?.overdue??0,today:result?.today??0,personal:result?.personal??0,company:result?.company??0};
 const b=await botPending(db,day,botAllowed);
 const blocked=await botBlockedList(db,botAllowed);
 return {...c,...b,botBlocked:blocked.length,nameTags:tagPending.count,priceDesk:price.count,bankAccounts:bank.count,legalWatch:legal.count,legalProposals:proposals.count,finance:financeTotal(finance),erpMissing:missing,salesOrders:salesTotal(sales),total:c.overdue+c.today+c.personal+c.company+b.bot+blocked.length+tagPending.count+price.count+bank.count+legal.count+proposals.count+financeTotal(finance)+missing+salesTotal(sales)};
}
function remindersCursor(raw:string|null):[number,string,string]|null{
 if(!raw)return null;
 const match=/^([0-3])\|([^|]{1,50})\|([0-9a-f-]{1,36})$/.exec(raw);
 if(!match)throw new Problem("HUB_INVALID","提醒清單位置不正確");
 return [Number(match[1]),match[2],match[3]];
}
async function reminderPage(db:Db,memberId:number,day:string,raw:string|null,n:number,cutoff:string,botAllowed=false,tagPending:TagPending=NO_TAGS,price:PriceDeskPending=NO_PRICE_DESK,bank:BankPending=NO_BANK,legal:BankPending=NO_LEGAL,proposals:BankPending=NO_LEGAL,finance:FinancePending=NO_FINANCE,missing=0,sales:SalesOrderPending=NO_SALES){
 const cursor=remindersCursor(raw),tier=cursor?.[0]??-1,at=cursor?.[1]??"",id=cursor?.[2]??"";
 // One bounded UNION query, indexed by each source. No history downloads or whole-table JS merge.
 const sql="SELECT tier,kind,item_id,title,sort_at,subtitle FROM ("+
  " SELECT 0 AS tier,'todo' AS kind,CAST(t.id AS TEXT) AS item_id,t.title AS title,t.due_date||'T'||COALESCE(t.due_time,'23:59') AS sort_at,'逾期待辦' AS subtitle FROM personal_todos t WHERE t.member_id=? AND t.completed_at IS NULL AND t.due_date<?"+
  " UNION ALL SELECT 1 AS tier,'personal' AS kind,n.id AS item_id,n.title AS title,n.created_at AS sort_at,n.author_name AS subtitle FROM hub_notices n JOIN hub_notice_recipients r ON r.notice_id=n.id WHERE r.member_id=? AND n.kind='personal' AND n.revoked_at IS NULL AND NOT EXISTS(SELECT 1 FROM hub_notice_reads rd WHERE rd.notice_id=n.id AND rd.member_id=?)"+
  " UNION ALL SELECT 2 AS tier,'company' AS kind,n.id AS item_id,n.title AS title,n.created_at AS sort_at,n.author_name AS subtitle FROM hub_notices n WHERE n.kind='company' AND n.revoked_at IS NULL AND n.created_at>=? AND NOT EXISTS(SELECT 1 FROM hub_notice_reads rd WHERE rd.notice_id=n.id AND rd.member_id=?)"+
  " UNION ALL SELECT 3 AS tier,'todo' AS kind,CAST(t.id AS TEXT) AS item_id,t.title AS title,t.due_date||'T'||COALESCE(t.due_time,'23:59') AS sort_at,'今日到期待辦' AS subtitle FROM personal_todos t WHERE t.member_id=? AND t.completed_at IS NULL AND t.due_date=?"+
  ") x WHERE (?=-1 OR tier>? OR (tier=? AND (sort_at<? OR (sort_at=? AND item_id<?)))) ORDER BY tier ASC,sort_at DESC,item_id DESC LIMIT ?";
 const rows=await many<{tier:number;kind:"todo"|"personal"|"company";item_id:string;title:string;sort_at:string;subtitle:string}>(db,sql,
   memberId,day,memberId,memberId,cutoff,memberId,memberId,day,tier,tier,tier,at,at,id,n+1);
 const more=rows.length>n,visible=rows.slice(0,n),last=visible.at(-1);
 const items:HubReminder[]=visible.map(r=>({tier:r.tier,kind:r.kind,id:r.item_id,title:r.title,sortAt:r.sort_at,subtitle:r.subtitle}));
 const c=await counts(db,memberId,day,cutoff,botAllowed,tagPending,price,bank,legal,proposals,finance,missing,sales);
 // One summary line on the first page for BOT 待審稿件; it links to the BOT 管理中心.
 if(!raw&&c.botBlocked){const names=await botBlockedList(db,botAllowed);items.unshift({tier:-1,kind:"bot",id:"blocked",title:"BOT 受阻："+names.join("、"),sortAt:"",subtitle:"請直接找 BOT 確認狀況"})}
 if(!raw&&c.bot)items.unshift({tier:-1,kind:"bot",id:"pending",title:"BOT 待審稿件 "+c.bot+" 件",sortAt:"",subtitle:c.botOverdue?"含 "+c.botOverdue+" 件逾期":"今日送來"});
 // 品名標籤待確認：點進商品頁；副標題列出前 3 個待確認標籤。
 if(!raw&&tagPending.count)items.unshift({tier:-1,kind:"nameTag",id:"pending",title:"品名標籤待確認 "+tagPending.count+" 個",sortAt:"",
  subtitle:tagPending.tags.slice(0,3).map(t=>"<"+t+">").join("、")+(tagPending.count>3?" 等":"")});
 // 薪資帳戶：員工自行變更後，人事（超級管理員）鈴鐺多一行，列出姓名；人事按「已確認」或在人事資料確認後消失。
 if(!raw&&bank.count)items.unshift({tier:-1,kind:"bankAccount",id:"pending",title:"薪資帳戶已變更 "+bank.count+" 人",sortAt:"",
  subtitle:bank.names.slice(0,3).join("、")+(bank.count>3?" 等":"")});
 // 人事法規：待施行的法規修正（施行日期未填或只是提醒）；點了開人事設定的人事法規頁。
 // 法規修改提案（AI 提案，待確認）：有「人事－法規更新確認」權限的人（含超級管理員）。
 if(!raw&&proposals.count)items.unshift({tier:-1,kind:"legalProposal",id:"pending",title:"人事法規更新提案，待確認 "+proposals.count+" 項",sortAt:"",
  subtitle:proposals.names.slice(0,3).join("、")+(proposals.count>3?" 等":"")});
 if(!raw&&legal.count)items.unshift({tier:-1,kind:"legalWatch",id:"pending",title:"法規修正待施行 "+legal.count+" 項",sortAt:"",
  subtitle:legal.names.slice(0,3).join("、")+(legal.count>3?" 等":"")});
 // ERP 同步查不到的資料：超級管理員決定標為已刪除或保留（使用者 2026-12-29）。
 if(!raw&&missing)items.unshift({tier:-1,kind:"erpMissing",id:"pending",title:"ERP 查不到 "+missing+" 筆",sortAt:"",subtitle:"請決定標為已刪除或保留"});
 // 財務：會計一種狀況一行；業務看會計的提醒與跳票（點開那筆就消失）。都開財務的收款通知。
 if(!raw){
  const lines:[string,number,string,string][]=[["mine",finance.mine.length,"收款通知有會計提醒",finance.mine.slice(0,3).join("、")+(finance.mine.length>3?" 等":"")],
   ["bounced",finance.bounced,"票據跳票待結案","填寫處理結果後結案"],["unsettled",finance.unsettled,"對帳後 ERP 還沒沖帳","結帳單還在未收款"],["difference",finance.difference,"溢收、少收待處理","選擇處理方式後結案"],["due",finance.due,"票據到期待確認","今天、明天到期或已到期"],
   ["replied",finance.replied,"業務已回覆提醒","請再確認"],["reconcile",finance.reconcile,"收款待對帳","業務通知的匯款、票據、現金"]];
  items.unshift(...lines.filter(line=>line[1]).map(([id,count,title,subtitle]):HubReminder=>({tier:-1,kind:"finance",id,title:title+" "+count+" 筆",sortAt:"",subtitle})));
 }
 // 銷售工單：業務看等自己確認價格的；有出貨作業權限的看要處理與要輸入 ERP 的。
 if(!raw){
  const lines:[string,number,string,string][]=[["pricing",sales.pricing.length,"銷售工單等你確認價格",sales.pricing.slice(0,3).join("、")+(sales.pricing.length>3?" 等":"")],
   ["problem",sales.problem,"銷售工單待處理","讀取失敗、單據不符、待改價、待作廢"],["waiting",sales.waiting,"銷售工單待輸入 ERP","輸入後填回銷貨單號"]];
  items.unshift(...lines.filter(line=>line[1]).map(([id,count,title,subtitle]):HubReminder=>({tier:-1,kind:"salesOrder",id,title:title+" "+count+" 張",sortAt:"",subtitle})));
 }
 // 價格觀測室：一件一行（只寫品名，不寫價格；分類「價格觀測室」由鈴鐺加在副標前），點了開價格觀測室那一件；超過 5 件，其餘併成一行開價格觀測室列表。
 if(!raw&&price.count){
  const lines:HubReminder[]=price.items.slice(0,PRICE_DESK_LINES).map(p=>({tier:-1,kind:"priceDesk",id:"price:"+p.itemNo,title:p.name,sortAt:"",
   subtitle:"售價高於市場中位數（"+p.itemNo+"）",itemNos:[p.itemNo]}));
  const rest=price.items.slice(PRICE_DESK_LINES);
  if(rest.length)lines.push({tier:-1,kind:"priceDesk",id:"price:more",title:"價格觀測室還有 "+rest.length+" 個商品要看",sortAt:"",
   subtitle:rest.slice(0,3).map(p=>p.name).join("、")+(rest.length>3?" 等":""),itemNos:rest.map(p=>p.itemNo)});
  items.unshift(...lines);
 }
 return {items,more,nextCursor:more&&last?last.tier+"|"+last.sort_at+"|"+last.item_id:null,counts:c};
}
async function todoPage(db:Db,memberId:number,status:string,before:number,n=30):Promise<HubPage<PersonalTodo>>{
 if(status!=="open"&&status!=="done")throw new Problem("HUB_INVALID","待辦篩選不正確");
 const rows=await many<TodoRow>(db,TODO_SELECT+" WHERE member_id=? AND completed_at IS "+(status==="open"?"NULL":"NOT NULL")+" AND (?=0 OR id<?) ORDER BY id DESC LIMIT ?",memberId,before,before,n+1);
 const more=rows.length>n,visible=rows.slice(0,n);
 return {items:visible.map(todo),more,nextCursor:more?String(visible.at(-1)?.id):null};
}
async function noticePage(db:Db,memberId:number,kind:NoticeKind,mode:string,before:[string,string]|null,cutoff:string,n=30):Promise<HubPage<HubNotice>>{
 if(mode!=="inbox"&&mode!=="sent")throw new Problem("HUB_INVALID","通知清單類型不正確");
 const scope=mode==="sent"?"n.created_by=?":"(n.kind='company' OR EXISTS(SELECT 1 FROM hub_notice_recipients rec WHERE rec.notice_id=n.id AND rec.member_id=?))";
 const sql=NOTICE_SELECT+" WHERE n.kind=? AND "+scope+(mode==="sent"?"":" AND n.revoked_at IS NULL")+
  " AND (?='' OR n.created_at<? OR (n.created_at=? AND n.id<?)) ORDER BY n.created_at DESC,n.id DESC LIMIT ?";
 const rows=await many<NoticeRow>(db,sql,cutoff,memberId,kind,memberId,before?.[0]??"",before?.[0]??"",before?.[0]??"",before?.[1]??"",n+1);
 const more=rows.length>n,visible=rows.slice(0,n),last=visible.at(-1);
 return {items:visible.map(notice),more,nextCursor:more&&last?last.created_at+"|"+last.id:null};
}
/** `manager`: SUPER_ADMIN managing receipts or revoking someone else's notice (user 2026-11-09). */
async function noticeDetail(db:Db,memberId:number,id:string,cutoff:string,manager=false):Promise<HubNotice|null>{
 const row=await one<NoticeRow>(db,NOTICE_SELECT+" WHERE n.id=? AND (?=1 OR n.created_by=? OR (n.revoked_at IS NULL AND (n.kind='company' OR EXISTS(SELECT 1 FROM hub_notice_recipients r WHERE r.notice_id=n.id AND r.member_id=?))))",cutoff,memberId,id,manager?1:0,memberId,memberId);
 return row?notice(row):null;
}
/** 到職日 (user 2026-11-09): the linked HR hire date (Taipei midnight), else when the member first joined CYWEB. */
async function joinedAt(db:Db,member:AppMemberRecord):Promise<string>{
 const row=await one<{hire_date:string|null;created_at:string}>(db,"SELECT (SELECT e.hire_date FROM hr_employees e WHERE e.member_id=m.id) AS hire_date,m.created_at FROM app_members m WHERE m.id=?",member.id);
 if(row?.hire_date&&/^\d{4}-\d{2}-\d{2}$/.test(row.hire_date))return new Date(row.hire_date+"T00:00:00+08:00").toISOString();
 return row?.created_at??"0000";
}
async function handleAuthorized(request:Request,db:Db,member:AppMemberRecord,principal:IdentityPrincipal,url:URL,requestId:string):Promise<Response>{
 const path=url.pathname,method=request.method,memberId=member.id,day=taipeiDay(),cutoff=await joinedAt(db,member);
 const forBell=path==="/api/hub/reminders"||path==="/api/hub/summary";
 const botAllowed=forBell?(await checkModuleAccess(db,principal,"BOT_CENTER")).allowed:false;
 const tagPending=await nameTagPending(db,forBell&&(await checkModuleAccess(db,principal,"ITEMS_NAME_TAG_NOTICE")).allowed);
 const price=await priceDeskPending(db,memberId,forBell&&await priceDeskAllowed(db,principal));
 const bank=await bankChangePending(db,forBell&&principal.workspaceRole==="SUPER_ADMIN");
 const legal=await legalSchedulePending(db,forBell&&principal.workspaceRole==="SUPER_ADMIN");
 const proposals=await legalProposalPending(db,forBell&&(await checkModuleAccess(db,principal,"HR_LEGAL_CONFIRM")).allowed);
 const financeMember=forBell&&await Promise.all([checkModuleAccess(db,principal,"FINANCE_RECONCILE"),checkModuleAccess(db,principal,"FINANCE_RECEIPT_NOTICE")]);
 const finance=financeMember?await financePending(db,memberId,financeMember[0].allowed,financeMember[1].allowed,day):NO_FINANCE;
 const salesMember=forBell&&await Promise.all([checkModuleAccess(db,principal,"ORDERS"),checkModuleAccess(db,principal,"ORDERS_SHIPPING")]);
 const sales=salesMember?await salesOrderPending(db,memberId,salesMember[0].allowed,salesMember[1].allowed):NO_SALES;
 const missing=await erpMissingPending(db,forBell&&principal.workspaceRole==="SUPER_ADMIN");
 if(method==="GET"&&path==="/api/hub/reminders")return success(await reminderPage(db,memberId,day,url.searchParams.get("before"),limit(url.searchParams.get("limit"),5,20),cutoff,botAllowed,tagPending,price,bank,legal,proposals,finance,missing,sales),requestId);
 if(method==="POST"&&path==="/api/hub/price-desk/seen"){
  if(!await priceDeskAllowed(db,principal))return failure({code:"ACCESS_DENIED",message:"沒有價格觀測室通知"},requestId,403);
  const input=await readJsonObject(request,8192);
  try{return success({seen:await markPriceDeskSeen(db,memberId,input.itemNos,new Date().toISOString())},requestId)}
  catch(error){if(error instanceof PriceDeskAlertInputError)throw new Problem("HUB_INVALID","品號清單不正確");throw error}
 }
 if(method==="GET"&&path==="/api/hub/summary"){
  const [todoData,company,personal,c]=await Promise.all([
   many<TodoRow>(db,TODO_SELECT+" WHERE member_id=? AND completed_at IS NULL ORDER BY (due_date IS NULL),due_date,id DESC LIMIT 5",memberId),
   noticePage(db,memberId,"company","inbox",null,cutoff,2),
   noticePage(db,memberId,"personal","inbox",null,cutoff,2),
   counts(db,memberId,day,cutoff,botAllowed,tagPending,price,bank,legal,proposals,finance,missing,sales),
  ]);
  const summary:HubSummary={counts:c,todos:todoData.map(todo),company:company.items,personal:personal.items};
  return success(summary,requestId);
 }
 if(method==="GET"&&path==="/api/hub/todos")return success(await todoPage(db,memberId,url.searchParams.get("status")??"open",url.searchParams.get("before")?idOf(url.searchParams.get("before")):0),requestId);
 if(method==="POST"&&path==="/api/hub/todos"){
  const input=await readJsonObject(request,8192),title=text(input.title,"事項",160,true),detail=text(input.detail??"","詳情",3000),dueDate=todoDate(input.dueDate??null),dueTime=todoTime(input.dueTime??null),priority=todoPriority(input.priority??"normal");
  if(dueTime&&!dueDate)throw new Problem("HUB_INVALID","請先設定到期日期");
  const now=new Date().toISOString();
  const result=await db.prepare("INSERT INTO personal_todos(member_id,title,detail,due_date,due_time,priority,completed_at,created_at,updated_at) VALUES(?,?,?,?,?,?,NULL,?,?)").bind(memberId,title,detail,dueDate,dueTime,priority,now,now).run();
  const id=Number(result.meta.last_row_id);
  const row=await one<TodoRow>(db,TODO_SELECT+" WHERE id=? AND member_id=?",id,memberId);
  return success(row?todo(row):null,requestId,{status:201});
 }
 let match=/^\/api\/hub\/todos\/(\d+)$/.exec(path);
 if(match){
  const id=idOf(match[1]),old=await one<TodoRow>(db,TODO_SELECT+" WHERE id=? AND member_id=?",id,memberId);
  if(!old)return failure({code:"HUB_NOT_FOUND",message:"找不到此待辦"},requestId,404);
  if(method==="GET")return success(todo(old),requestId);
  if(method==="DELETE"){await db.prepare("DELETE FROM personal_todos WHERE id=? AND member_id=?").bind(id,memberId).run();return success({deleted:true},requestId)}
  if(method==="PATCH"){
   const input=await readJsonObject(request,8192);
   const title="title" in input?text(input.title,"事項",160,true):old.title;
   const detail="detail" in input?text(input.detail,"詳情",3000):old.detail;
   const dueDate="dueDate" in input?todoDate(input.dueDate):old.due_date;
   const dueTime="dueTime" in input?todoTime(input.dueTime):old.due_time;
   const priority="priority" in input?todoPriority(input.priority):old.priority;
   if(dueTime&&!dueDate)throw new Problem("HUB_INVALID","請先設定到期日期");
   if("completed" in input&&typeof input.completed!=="boolean")throw new Problem("HUB_INVALID","完成狀態不正確");
   const completed="completed" in input?(input.completed?old.completed_at??new Date().toISOString():null):old.completed_at;
   const now=new Date().toISOString();
   await db.prepare("UPDATE personal_todos SET title=?,detail=?,due_date=?,due_time=?,priority=?,completed_at=?,updated_at=? WHERE id=? AND member_id=?").bind(title,detail,dueDate,dueTime,priority,completed,now,id,memberId).run();
   return success(todo((await one<TodoRow>(db,TODO_SELECT+" WHERE id=? AND member_id=?",id,memberId))!),requestId);
  }
 }
 if(method==="GET"&&path==="/api/hub/recipients"){
  if(!await permission(db,principal,"personal"))return failure({code:"ACCESS_DENIED",message:"沒有發送個人通知的權限"},requestId,403);
  // Directory is limited to locally projected active CYWEB members; never expose addresses or credentials.
  const rows=await many<{id:number;employee_no:string|null;display_name:string|null}>(db,"SELECT id,employee_no,display_name FROM app_members WHERE is_active=1 ORDER BY employee_no,id LIMIT 500");
  const people:HubRecipient[]=rows.map(r=>({id:r.id,employeeNo:r.employee_no,name:r.display_name??r.employee_no??"使用者"}));
  return success(people,requestId);
 }
 if(method==="GET"&&path==="/api/hub/notices"){
  const kind=kindOf(url.searchParams.get("kind")),mode=url.searchParams.get("mode")??"inbox";
  if(mode==="sent"&&!await permission(db,principal,kind))return failure({code:"ACCESS_DENIED",message:"沒有查看發送紀錄的權限"},requestId,403);
  return success(await noticePage(db,memberId,kind,mode,noticeCursor(url.searchParams.get("before")),cutoff),requestId);
 }
 if(method==="POST"&&path==="/api/hub/notices"){
  const input=await readJsonObject(request,32_768),kind=kindOf(typeof input.kind==="string"?input.kind:null);
  if(!await permission(db,principal,kind))return failure({code:"ACCESS_DENIED",message:"沒有此頁籤的發布權限"},requestId,403);
  const title=text(input.title,"標題",160,true),body=text(input.body,"內容",5000,true);
  const ids=kind==="personal"?input.recipients:[];
  if(!Array.isArray(ids)||ids.length>(kind==="personal"?50:0)||(kind==="personal"&&!ids.length)||ids.some(id=>!Number.isSafeInteger(id)||id<1))
   throw new Problem("HUB_INVALID","收件人不正確，個人通知至少指定一人且最多 50 人");
  const recipients=[...new Set(ids as number[])];
  if(kind==="personal"){
   const valid=await many<{id:number}>(db,"SELECT id FROM app_members WHERE is_active=1 AND id IN (SELECT value FROM json_each(?))",JSON.stringify(recipients));
   if(valid.length!==recipients.length)throw new Problem("HUB_INVALID","部分收件人不存在或已停用");
  }
  const id=crypto.randomUUID(),now=new Date().toISOString(),author=(member.displayName??principal.displayName??member.employeeNo??"使用者").trim().slice(0,120)||"使用者";
  const statements=[
    db.prepare("INSERT INTO hub_notices(id,kind,title,body,created_by,author_name,created_at) VALUES(?,?,?,?,?,?,?)").bind(id,kind,title,body,memberId,author,now),
    ...recipients.map(target=>db.prepare("INSERT INTO hub_notice_recipients(notice_id,member_id) VALUES(?,?)").bind(id,target)),
    db.prepare("INSERT INTO audit_events(entity_type,entity_key,action,actor_employee_id,occurred_at,request_id,metadata_json) VALUES('hub_notice',?,'hub_notice.sent',?,?,?,?)").bind(id,memberId,now,requestId,JSON.stringify({kind,recipientCount:recipients.length})),
  ];
  await db.batch(statements);
  const created=await noticeDetail(db,memberId,id,cutoff);
  return success(created,requestId,{status:201});
 }
 match=/^\/api\/hub\/notices\/([0-9a-f-]{36})(?:\/(read|receipts|revoke))?$/.exec(path);
 if(match){
  const id=uuid(match[1]),operation=match[2]??"";
  const manager=principal.workspaceRole==="SUPER_ADMIN"&&(operation==="receipts"||operation==="revoke");
  const item=await noticeDetail(db,memberId,id,cutoff,manager);
  if(!item)return failure({code:"HUB_NOT_FOUND",message:"找不到此通知或沒有存取權限"},requestId,404);
  if(method==="GET"&&!operation)return success(item,requestId);
  if(method==="POST"&&operation==="read"){
   if(item.revokedAt)return failure({code:"HUB_NOT_FOUND",message:"通知已撤回"},requestId,404);
   await db.prepare("INSERT INTO hub_notice_reads(notice_id,member_id,read_at) VALUES(?,?,?) ON CONFLICT(notice_id,member_id) DO NOTHING").bind(id,memberId,new Date().toISOString()).run();
   return success({read:true},requestId);
  }
  const owned=await one<{created_by:number|null}>(db,"SELECT created_by FROM hub_notices WHERE id=?",id);
  const canManage=!!owned&&(owned.created_by===memberId||principal.workspaceRole==="SUPER_ADMIN")&&await permission(db,principal,item.kind);
  if(!canManage)return failure({code:"ACCESS_DENIED",message:"沒有管理此通知的權限"},requestId,403);
  if(method==="GET"&&operation==="receipts"){
   const rows=await many<{id:number;employee_no:string|null;display_name:string|null;read_at:string|null}>(db,
    item.kind==="personal"?
    "SELECT m.id,m.employee_no,m.display_name,r.read_at FROM hub_notice_recipients nr JOIN app_members m ON m.id=nr.member_id LEFT JOIN hub_notice_reads r ON r.notice_id=nr.notice_id AND r.member_id=m.id WHERE nr.notice_id=? ORDER BY m.employee_no,m.id":
    "SELECT m.id,m.employee_no,m.display_name,r.read_at FROM hub_notice_reads r JOIN app_members m ON m.id=r.member_id WHERE r.notice_id=? ORDER BY r.read_at DESC LIMIT 500",id);
   const receipts:HubReadReceipt[]=rows.map(r=>({id:r.id,employeeNo:r.employee_no,name:r.display_name??r.employee_no??"使用者",readAt:r.read_at}));
   return success(receipts,requestId);
  }
  if(method==="POST"&&operation==="revoke"){
   if(item.revokedAt)return failure({code:"HUB_CONFLICT",message:"通知已撤回"},requestId,409);
   const now=new Date().toISOString();
   await db.batch([
     db.prepare("UPDATE hub_notices SET revoked_at=?,revoked_by=? WHERE id=? AND revoked_at IS NULL").bind(now,memberId,id),
     db.prepare("INSERT INTO audit_events(entity_type,entity_key,action,actor_employee_id,occurred_at,request_id,metadata_json) VALUES('hub_notice',?,'hub_notice.revoked',?,?,?,?)").bind(id,memberId,now,requestId,JSON.stringify({kind:item.kind})),
   ]);
   return success({revoked:true},requestId);
  }
 }
 return failure({code:"NOT_FOUND",message:"此功能不存在"},requestId,404);
}
export async function handleHomeHubRoute(request:Request,env:IdentityRuntimeEnv,requestId:string):Promise<Response|null>{
 const url=new URL(request.url);
 if(!url.pathname.startsWith("/api/hub/"))return null;
 const provider=identityClient(env);
 if(!provider)return failure({code:"IDENTITY_UNAVAILABLE",message:"帳號服務目前無法使用"},requestId,503);
 const gate=await requireIdentity(provider,request);
 if(!gate.ok)return failure({code:gate.code,message:"需要有效的登入身分"},requestId,gate.status);
 try{
  const member=await resolveAppMember(env.DB,gate.principal);
  if(!member.isActive)return failure({code:"ACCESS_DENIED",message:"使用者已停用"},requestId,403);
  return await handleAuthorized(request,env.DB,member,gate.principal,url,requestId);
 }catch(error){
  if(error instanceof RequestInputError||error instanceof Problem)return failure({code:error.code,message:error.message},requestId,error.status);
  throw error;
 }
}
