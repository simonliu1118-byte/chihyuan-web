/** CYWEB home-hub contract. 1 source for Worker/API and React UI. */
export type NoticeKind = "company" | "personal";
export type TodoPriority = "normal" | "important";
export interface PersonalTodo {
 id:number; title:string; detail:string; dueDate:string|null; dueTime:string|null;
 priority:TodoPriority; completedAt:string|null; createdAt:string; updatedAt:string;
}
export interface HubNotice {
 id:string; kind:NoticeKind; title:string; body:string; authorName:string;
 createdAt:string; readAt:string|null; revokedAt:string|null;
 recipientCount?:number; readCount?:number;
}
export interface HubRecipient {id:number; employeeNo:string|null; name:string;}
export interface HubReadReceipt {id:number; employeeNo:string|null; name:string; readAt:string|null;}
export interface HubReminder {
 id:string; kind:"todo"|NoticeKind|"bot"|"nameTag"|"priceDesk"|"bankAccount"|"legalWatch"|"legalProposal"|"finance"|"salesOrder"|"erpMissing"; title:string; subtitle:string; sortAt:string; tier:number;
 /** kind "priceDesk" only: the CY Web 品號 the line is about (one item, or the rest on the summary line). */
 itemNos?:string[];
}
export interface HubReminderCounts {overdue:number; today:number; personal:number; company:number; total:number;
 /** BOT 待審稿件（只算有 BOT 管理中心權限的人）；botOverdue 是今天以前送來還沒審的。 */
 bot:number; botOverdue:number;
 /** V0.34.8：受阻中的 BOT 個數（BOT 回報 blocked 且之後沒有實際工作；只算有 BOT 管理中心權限的人）。 */
 botBlocked:number;
 /** 品名標籤待確認個數（只算有「品名標籤通知」權限的人，含超級管理員）；確認後消失。 */
 nameTags:number;
 /** 價格觀測室要看的商品（還沒點過的），只算商品權限＋管理員以上；不含任何價格。 */
 priceDesk:number;
 /** 薪資帳戶本人自行變更、人事還沒確認的人數（只算超級管理員，即人事權限）。 */
 bankAccounts:number;
 /** 人事法規有修正、尚未按「已核對」的項數（只算超級管理員）。 */
 legalWatch:number;
 /** AI 提出、待確認的法規修改提案數（只算超級管理員與有「人事－法規更新確認」權限的人）。 */
 legalProposals:number;
 /** 財務：待對帳、業務回覆、到期票據、跳票，與給自己的提醒（V0.35.0）。 */
 finance:number;
 /** 銷售工單：等自己確認價格的，與出貨作業要處理、要輸入 ERP 的張數。 */
 salesOrders:number;
 /** ERP 同步查不到、還沒決定怎麼處理的筆數（只算超級管理員）。 */
 erpMissing:number;}
export interface HubReminderPage {items:HubReminder[]; nextCursor:string|null; more:boolean; counts:HubReminderCounts;}
export interface HubSummary {
 counts:HubReminderCounts;
 todos:PersonalTodo[];
 company:HubNotice[];
 personal:HubNotice[];
}
export interface HubPage<T>{items:T[]; nextCursor:string|null; more:boolean;}
