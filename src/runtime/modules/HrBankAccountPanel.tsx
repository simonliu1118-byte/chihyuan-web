import { Button } from "../../ui/primitives/Button";
import {useEffect,useRef,useState} from "react";
import {apiRequest} from "../../api/client";
import {RecordSheet,type SheetRow} from "../../ui/forms/RecordSheet";
import {useUnsavedChangesGuard} from "../../ui/foundation/useUnsavedChangesGuard";
import {BANK_ACCOUNT_REVEAL_SECONDS,type BankAccountInput,type BankAccountResponse,type BankOption} from "../../../shared/hr-bank";
import {BankDirectoryPicker} from "./BankDirectoryPicker";
import {NationalIdReveal} from "./NationalIdReveal";
import "./hr-bank-account.css";

const labelOf=(item:BankOption)=>item.code+" "+item.name;
const BLANK:BankAccountInput={bankCode:"",bankName:"",branchCode:"",branchName:"",accountNo:"",accountName:""};
const digits=(v:string,max:number)=>v.replace(/\D/g,"").slice(0,max);
const message=(e:unknown,fallback:string)=>e instanceof Error?e.message:fallback;

export function HrBankAccountPanel({base,lookupUrl,resetKey,hr=false,defaultName="",onChanged}:{
 /** …/bank-account of one employee (HR) or of the signed-in person. */
 base:string;lookupUrl:string;resetKey:string|number;hr?:boolean;
 /** 戶名 suggested for a first-time entry. */
 defaultName?:string;onChanged?:()=>void;
}){
 const [data,setData]=useState<BankAccountResponse|null>(null),[editing,setEditing]=useState(false),[draft,setDraft]=useState<BankAccountInput>(BLANK);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const ticket=useRef(0);
 useUnsavedChangesGuard({active:editing,blocked:busy});
 async function load(){
  const n=++ticket.current;
  try{const r=await apiRequest<BankAccountResponse>(base);if(n===ticket.current){setData(r);setError("")}}
  catch(e){if(n===ticket.current)setError(message(e,"薪資帳戶讀取失敗"))}
 }
 useEffect(()=>{setData(null);setEditing(false);setNotice("");void load();return()=>{ticket.current++}},[base,resetKey]);
 const account=data?.account??null;
 function startEdit(){
  setDraft(account?{bankCode:account.bankCode,bankName:account.bankName,branchCode:account.branchCode,branchName:account.branchName,accountNo:"",accountName:account.accountName}:{...BLANK,accountName:defaultName});
  setError("");setNotice("");setEditing(true);
 }
 function change(patch:Partial<BankAccountInput>){setDraft(d=>({...d,...patch}))}
 const useDirectory=!!data?.directoryCount;
 async function save(){
  if(busy)return;
  if(useDirectory&&(!draft.bankCode||!draft.branchCode)){setError("請從清單選擇銀行與分行");return}
  setBusy(true);setError("");
  try{
   const r=await apiRequest<BankAccountResponse>(base,{method:"PUT",json:draft});
   setData(r);setEditing(false);setNotice("已儲存薪資帳戶");onChanged?.();
  }catch(e){setError(message(e,"儲存失敗"))}finally{setBusy(false)}
 }
 async function acknowledge(){
  if(busy)return;setBusy(true);setError("");
  try{await apiRequest(base+"/acknowledge",{method:"POST",json:{}});setNotice("已確認本人變更");await load();onChanged?.()}
  catch(e){setError(message(e,"確認失敗"))}finally{setBusy(false)}
 }
 const input=(key:keyof BankAccountInput,label:string,max:number,numeric=false)=><input className="cy-sheet-input" aria-label={label} disabled={busy} maxLength={max}
  inputMode={numeric?"numeric":undefined} autoComplete="off" value={draft[key]}
  onChange={e=>change({[key]:numeric&&key!=="accountNo"?digits(e.target.value,max):e.target.value} as Partial<BankAccountInput>)}/>;
 const accountView=account?<NationalIdReveal masked={account.accountMasked} resetKey={resetKey+":"+account.updatedAt} label="帳號" plainHint seconds={BANK_ACCOUNT_REVEAL_SECONDS}
  load={async()=>(await apiRequest<{accountNo:string|null}>(base+"/reveal",{method:"POST",json:{}})).accountNo}/>:"";
 const branchUrl=lookupUrl+"?"+new URLSearchParams({options:"1",bank:draft.bankCode,name:draft.bankName});
 const rows:SheetRow[]=[{columns:useDirectory?"minmax(0,1.4fr) minmax(0,1.4fr) minmax(0,1fr) minmax(0,.8fr)":"minmax(0,.8fr) minmax(0,1.4fr) minmax(0,.8fr) minmax(0,1.4fr) minmax(0,1.6fr) minmax(0,1.2fr)",cells:[
  ...(useDirectory?[
   {label:"銀行",required:true,view:account?account.bankCode+" "+account.bankName:"",
    editGroup:<BankDirectoryPicker label="銀行" bank key={lookupUrl} load={signal=>apiRequest(lookupUrl+"?options=1",{signal})} labelOf={labelOf}
     value={draft.bankCode?{code:draft.bankCode,name:draft.bankName}:null} disabled={busy} onSelect={item=>change({bankCode:item?.code??"",bankName:item?.name??"",branchCode:"",branchName:""})}/>},
   {label:"分行",required:true,view:account?account.branchCode+" "+account.branchName:"",
    editGroup:<BankDirectoryPicker label="分行" bank={false} key={branchUrl} load={signal=>apiRequest(branchUrl,{signal})} labelOf={labelOf}
     value={draft.branchCode?{code:draft.branchCode,name:draft.branchName}:null} disabled={busy} waiting={!draft.bankCode} onSelect={item=>change({branchCode:item?.code??"",branchName:item?.name??""})}/>},
  ]:[
  {label:"銀行代碼",view:account?.bankCode??"",edit:input("bankCode","銀行代碼",3,true),required:true,mono:true},
  {label:"銀行名稱",view:account?.bankName??"",edit:input("bankName","銀行名稱",60),required:true},
  {label:"分行代碼",view:account?.branchCode??"",edit:input("branchCode","分行代碼",4,true),required:true,mono:true},
  {label:"分行名稱",view:account?.branchName??"",edit:input("branchName","分行名稱",60),required:true},
  ]),
  {label:"帳號",view:accountView,edit:input("accountNo","帳號",19),required:true},
  {label:"戶名",view:account?.accountName??"",edit:input("accountName","戶名",60),required:true},
 ]}];
 const pending=hr&&data?.pendingChange;
 return <section className="cy-sheet-rows cy-bank" aria-label="薪資帳戶">
  <div className="cy-sheet-rows-heading"><h3 className="cy-sheet-rows-title">薪資帳戶</h3>
   <span className="cy-bank-actions">
    {editing?<>
     <Button type="button" size="small" tone="secondary" className="cy-op-button mini soft cy-header-action" disabled={busy} onClick={()=>{setEditing(false);setError("")}}>取消</Button>
     <Button type="button" size="small" tone="primary" className="cy-op-button mini primary cy-header-action" disabled={busy} onClick={()=>void save()}>儲存</Button>
    </>:<>
     {pending?<Button type="button" size="small" tone="secondary" className="cy-op-button mini soft cy-header-action" disabled={busy||!data} onClick={()=>void acknowledge()}>已確認本人變更</Button>:null}
     <Button type="button" size="small" tone="secondary" className="cy-op-button mini soft cy-header-action" disabled={busy||!data} onClick={startEdit}>{account?"修改":"設定"}</Button>
    </>}
   </span></div>
  {pending?<p role="status" className="cy-op-notice">本人已自行變更薪資帳戶，請核對後按「已確認本人變更」。</p>:null}
  {editing&&data&&!data.directoryCount?<p role="status" className="cy-op-notice">官方銀行清單尚未下載，銀行與分行名稱請自行輸入。</p>:null}
  {editing&&account?<p role="status" className="cy-op-notice">為了安全，修改時帳號需重新輸入完整號碼。</p>:null}
  {error?<p role="alert" className="cy-op-notice danger">{error}</p>:null}
  {notice&&!editing?<p role="status" className="cy-op-notice">{notice}</p>:null}
  <RecordSheet label="薪資帳戶" editing={editing} rows={rows}/>
 </section>;
}
