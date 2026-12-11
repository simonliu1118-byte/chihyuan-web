import {useEffect,useId,useRef,useState,type FormEvent} from "react";
import {apiRequest} from "../../api/client";
import {taipeiToday} from "../../../shared/erp-query-history";
import type {HrPaymentType} from "../../../shared/hr";
import {Dialog} from "../../ui/overlays/Dialog";
import {Loading} from "../../ui/feedback/Loading";
import {Field,CheckField} from "../../ui/forms/Field";
import {DateInput} from "../../ui/forms/DateInput";
import {EntryTable,EntryHeading} from "../../ui/forms/EntryTable";
import {IconButton} from "../../ui/actions/IconButton";
import {RowActions} from "../../ui/actions/RowActions";
import {Icons} from "../../ui/actions/icons";
import {enterAdvancesFields} from "../../ui/foundation/enter-advance";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
import {salaryAmendmentDraft,salaryEditDraft} from "./hr-salary-draft";
import {grouped,monthlyTotal,type SalaryRecordFull} from "./hr-salary-diff";

const ROOT="/api/business/hr";
interface Item {id:number;name:string;is_active:number}
interface EmployeeLike {id:number;employee_no:string;name:string;salaryRecords:SalaryRecordFull[]}
interface Row {itemTypeId:string;amount:string;isRegular:boolean}
interface Form {effectiveDate:string;reason:string;paymentType:HrPaymentType;baseAmount:string;attendanceAmount:string;netGuaranteed:boolean}
const errorText=(e:unknown)=>e instanceof Error&&e.message?e.message:"薪資處理失敗，請稍後再試。";
const cmp=(changed:boolean)=>changed?"num cy-hr-salary-changed":"num";
const flag=(changed:boolean)=>changed?"cy-hr-salary-flag cy-hr-salary-changed":"cy-hr-salary-flag";

/** 新增（recordId 為 null，預填目前生效的紀錄）或修改一筆薪資異動；刪除也在這裡。 */
export function HrSalaryDialog({employeeId,recordId,known,onClose,onSaved}:{employeeId:number;recordId:number|null;known:EmployeeLike|null;onClose:()=>void;onSaved:(message:string)=>Promise<void>|void}){
 const formId=useId(),{confirm,confirmationDialog}=useConfirmation(),writing=useRef(false);
 const [loading,setLoading]=useState(true),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [name,setName]=useState(known&&known.id===employeeId?known.employee_no+" "+known.name:"");
 const [items,setItems]=useState<Item[]>([]),[minimumSet,setMinimumSet]=useState(true),[compare,setCompare]=useState<SalaryRecordFull|null>(null);
 const [form,setForm]=useState<Form>({effectiveDate:taipeiToday(),reason:"",paymentType:"monthly",baseAmount:"",attendanceAmount:"0",netGuaranteed:false});
 const [rows,setRows]=useState<Row[]>([]);
 const edit=recordId!==null,hourly=form.paymentType==="hourly";
 async function load(){
  setLoading(true);setReady(false);setError("");
  try{
   const [list,wages,employee]=await Promise.all([
    apiRequest<Item[]>(`${ROOT}/settings/salary-item-types`),apiRequest<unknown[]>(`${ROOT}/settings/minimum-wages`),
    apiRequest<EmployeeLike>(`${ROOT}/employees/${employeeId}`),
   ]);
   const records=employee.salaryRecords;setName(employee.employee_no+" "+employee.name);setMinimumSet(wages.length>0);
   if(edit){
    const index=records.findIndex(r=>r.id===recordId);if(index<0)throw new Error("薪資設定不存在，請重新整理。");
    const record=records[index];if(record.locked)throw new Error("此薪資設定已用於 "+(record.lockedMonth??"").replace("-","/")+" 薪資，無法修改，請新增異動或走前期更正");
    const draft=salaryEditDraft(record);
    setCompare(records[index+1]??null);setForm({...draft.form,reason:record.reason});setRows(draft.allowances);
    const used=new Set(record.allowances.map(a=>a.item_type_id));setItems(list.filter(i=>i.is_active===1||used.has(i.id)));
   }else{
    const draft=salaryAmendmentDraft(records,taipeiToday());
    setCompare(draft.current);setForm({...draft.form,reason:""});setRows(draft.allowances);
    const used=new Set(draft.current?.allowances.map(a=>a.item_type_id)??[]);setItems(list.filter(i=>i.is_active===1||used.has(i.id)));
   }
   setReady(true);
  }catch(e){setError(errorText(e));}finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[employeeId,recordId]);// eslint-disable-line react-hooks/exhaustive-deps
 const patch=(value:Partial<Form>)=>setForm(current=>({...current,...value}));
 const setRow=(index:number,value:Partial<Row>)=>setRows(current=>current.map((r,i)=>i===index?{...r,...value}:r));
 const unused=items.filter(i=>!rows.some(r=>r.itemTypeId===String(i.id)));
 const num=(text:string)=>Number(text)||0;
 const draftRecord:SalaryRecordFull={id:0,reason:"",effective_date:form.effectiveDate,payment_type:form.paymentType,base_amount:num(form.baseAmount),attendance_amount:num(form.attendanceAmount),
  net_guaranteed:form.netGuaranteed?1:0,allowances:rows.filter(r=>r.itemTypeId).map(r=>({item_type_id:Number(r.itemTypeId),item_name:items.find(i=>String(i.id)===r.itemTypeId)?.name??"",amount:num(r.amount),is_regular:r.isRegular?1:0}))};
 const before=compare?.allowances??[],removed=before.filter(a=>!rows.some(r=>r.itemTypeId===String(a.item_type_id)));
 const totalBefore=monthlyTotal(compare),totalAfter=monthlyTotal(draftRecord);
 async function submit(event:FormEvent){
  event.preventDefault();if(writing.current||!ready||busy)return;
  if(form.baseAmount.trim()===""){setError("請輸入"+(hourly?"時薪":"本薪")+"。");return;}
  if(new Set(rows.map(r=>r.itemTypeId)).size!==rows.length){setError("同一個津貼項目不可重複，請合併金額。");return;}
  writing.current=true;setError("");setBusy(true);
  const body={effectiveDate:form.effectiveDate,paymentType:form.paymentType,baseAmount:Number(form.baseAmount),reason:form.reason,netGuaranteed:form.netGuaranteed&&!hourly,
   attendanceAmount:num(form.attendanceAmount),allowances:rows.filter(r=>r.itemTypeId&&r.amount!=="").map(r=>({itemTypeId:Number(r.itemTypeId),amount:Number(r.amount),isRegular:r.isRegular}))};
  try{
   await apiRequest(`${ROOT}/employees/${employeeId}/salary-records${edit?"/"+recordId:""}`,{method:edit?"PATCH":"POST",json:body});
   onClose();await onSaved(edit?"已修改薪資異動。":"已新增薪資異動。");
  }catch(e){setError(errorText(e));}finally{writing.current=false;setBusy(false);}
 }
 async function remove(){
  if(writing.current||busy)return;
  const ok=await confirm({title:"刪除薪資異動",description:`${form.effectiveDate.replaceAll("-","/")} 的這筆薪資異動刪除後無法復原。`,confirmLabel:"刪除",cancelLabel:"取消",confirmTone:"danger"});
  if(!ok)return;writing.current=true;setBusy(true);setError("");
  try{await apiRequest(`${ROOT}/employees/${employeeId}/salary-records/${recordId}`,{method:"DELETE"});onClose();await onSaved("已刪除薪資異動。");}
  catch(e){setError(errorText(e));}finally{writing.current=false;setBusy(false);}
 }
 const typeChanged=!!compare&&compare.payment_type!==form.paymentType;
 const baseChanged=!!compare&&(typeChanged||compare.base_amount!==num(form.baseAmount));
 const attChanged=!!compare&&(compare.attendance_amount??0)!==num(form.attendanceAmount);
 const unit=(r:SalaryRecordFull|null)=>r?.payment_type==="hourly"?" /時":"";
 return <>
  <Dialog open size="large" showCloseButton={false} dismissible={!busy&&!loading} onClose={onClose}
   title={(edit?"修改薪資異動":"新增薪資異動")+(name?"｜"+name:"")}
   footer={loading?undefined:<div className="cy-dialog-action-row">
    {edit?<button type="button" className="cy-op-button danger cy-hr-salary-delete" disabled={busy||!ready} onClick={()=>void remove()}>刪除此筆</button>:null}
    <button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button>
    <button type="submit" form={formId} className="cy-op-button primary" disabled={busy||!ready} aria-busy={busy||undefined}>{edit?"儲存":"新增"}</button>
   </div>}>
   {loading?<Loading/>:<form id={formId} className="cy-op-form" onKeyDown={enterAdvancesFields} onSubmit={e=>void submit(e)}>
    <EntryTable label="異動資料">
     <thead><tr><th><EntryHeading required>生效日</EntryHeading></th><th><EntryHeading required>原因</EntryHeading></th></tr></thead>
     <tbody><tr>
      <td><Field label="生效日" presentation="cell" required><DateInput density="regular" max="9999-12-31" className="cy-sheet-input" value={form.effectiveDate} onChange={v=>patch({effectiveDate:v})}/></Field></td>
      <td><Field label="異動原因" presentation="cell" required><input className="cy-sheet-input" value={form.reason} onChange={e=>patch({reason:e.target.value})}/></Field></td>
     </tr></tbody>
    </EntryTable>
    <div className="cy-hr-salary-net"><CheckField size="l" label="約定實領（勞保、就保、健保自付額由公司負擔，系統每月自動計算）" checked={form.netGuaranteed&&!hourly} disabled={busy||hourly} onChange={e=>patch({netGuaranteed:e.target.checked})}/></div>
    <div className="cy-hr-salary-itemhead"><h3 className="cy-sheet-rows-title">薪資項目</h3>
     {items.length?<button type="button" className="cy-op-button compact" disabled={busy||!unused.length||rows.length>=30} onClick={()=>setRows(current=>[...current,{itemTypeId:String(unused[0].id),amount:"",isRegular:true}])}>＋ 新增津貼</button>
      :<span>尚未設定津貼項目（請先到人事設定新增）。</span>}</div>
    <EntryTable label="薪資項目" className="cy-hr-salary-items">
     <thead><tr><th>項目</th><th className="num">{edit?"前一筆":"目前"}</th><th className="num">{edit?"本筆":"異動後"}</th><th className="cy-hr-salary-flag">經常性</th><th className="cy-hr-salary-op">操作</th></tr></thead>
     <tbody>
      <tr>
       <td className={typeChanged?"cy-hr-salary-changed":undefined}><div className="cy-hr-salary-item"><span>本薪</span>
        <Field label="計薪方式" presentation="cell"><select className="cy-sheet-input" disabled={busy} value={form.paymentType} onChange={e=>patch({paymentType:e.target.value as HrPaymentType,...(e.target.value==="hourly"?{netGuaranteed:false}:{})})}>
         <option value="monthly">月薪</option><option value="hourly">時薪</option></select></Field></div></td>
       <td className="num">{compare?grouped(compare.base_amount)+unit(compare):"—"}</td>
       <td className={baseChanged?"cy-hr-salary-changed":undefined}><Field label={hourly?"時薪（元）":"本薪（元）"} presentation="cell" required><input className="cy-sheet-input cy-hr-salary-num" type="number" min="0" step="1" disabled={busy} value={form.baseAmount} onChange={e=>patch({baseAmount:e.target.value})}/></Field></td>
       <td className="cy-hr-salary-flag">—</td><td/>
      </tr>
      <tr>
       <td>全勤獎金</td>
       <td className="num">{compare&&(compare.attendance_amount??0)>0?grouped(compare.attendance_amount??0):"不適用"}</td>
       <td className={attChanged?"cy-hr-salary-changed":undefined}><Field label="全勤獎金（元），0 為不適用" presentation="cell"><input className="cy-sheet-input cy-hr-salary-num" type="number" min="0" step="1" disabled={busy} value={form.attendanceAmount} onChange={e=>patch({attendanceAmount:e.target.value})}/></Field></td>
       <td className="cy-hr-salary-flag">是</td><td/>
      </tr>
      {rows.map((row,index)=>{
       const was=before.find(a=>String(a.item_type_id)===row.itemTypeId),amountChanged=!!compare&&(!was||was.amount!==num(row.amount)),regularChanged=!!compare&&!!was&&!!was.is_regular!==row.isRegular;
       return <tr key={index}>
        <td className={compare&&!was?"cy-hr-salary-changed":undefined}><Field label="津貼項目" presentation="cell"><select className="cy-sheet-input" disabled={busy} value={row.itemTypeId} onChange={e=>setRow(index,{itemTypeId:e.target.value})}>
         {items.filter(i=>String(i.id)===row.itemTypeId||!rows.some(r=>r.itemTypeId===String(i.id))).map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></Field></td>
        <td className="num">{was?grouped(was.amount):"—"}</td>
        <td className={amountChanged?"cy-hr-salary-changed":undefined}><Field label="津貼金額" presentation="cell"><input className="cy-sheet-input cy-hr-salary-num" type="number" min="0" step="1" disabled={busy} value={row.amount} onChange={e=>setRow(index,{amount:e.target.value})}/></Field></td>
        <td className={flag(regularChanged)}><input type="checkbox" aria-label="經常性" disabled={busy} checked={row.isRegular} onChange={e=>setRow(index,{isRegular:e.target.checked})}/></td>
        <td className="cy-hr-salary-op"><RowActions><IconButton variant="table" icon={Icons.remove} tone="danger" label="移除津貼" disabled={busy} onClick={()=>setRows(current=>current.filter((_,i)=>i!==index))}/></RowActions></td>
       </tr>;
      })}
      {removed.map(a=><tr key={"removed"+a.item_type_id}>
       <td>{a.item_name}</td><td className="num">{grouped(a.amount)}</td><td className="num cy-hr-salary-changed">—</td><td className="cy-hr-salary-flag">—</td><td/>
      </tr>)}
      <tr className="cy-hr-salary-total">
       <td>每月合計</td><td className="num">{totalBefore===null?"—":grouped(totalBefore)}</td>
       <td className={cmp(!!compare&&totalBefore!==totalAfter)}>{totalAfter===null?"—":grouped(totalAfter)}</td><td/><td/>
      </tr>
     </tbody>
    </EntryTable>
    {!minimumSet?<p className="cy-notice cy-notice-warning">尚未設定最低工資，無法比對；仍可存檔。</p>:null}
    {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}
    {!ready?<button type="button" className="cy-op-button soft" onClick={()=>void load()}>重新讀取目前設定</button>:null}
   </form>}
  </Dialog>
  {confirmationDialog}
 </>;
}
