import {CompactTable} from "../../ui/data/CompactTable";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {useState,type FormEvent} from "react";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {RowActions,rowActionsWidth} from "../../ui/actions/RowActions";
import {Field} from "../../ui/forms/Field";
import {DateInput} from "../../ui/forms/DateInput";
import {apiRequest} from "../../api/client";
import {HR_LAW_SOURCES} from "../../../shared/hr-official-updates";
import {LEGAL_SCHEDULES,LEGAL_SCHEDULE_ROOT,legalScheduleText,type LegalScheduleDefinition,type LegalScheduleState} from "../../../shared/hr-legal-schedule";
import {SettingsEditor,SettingsTable} from "./HrSettingsPane";

/**
 * 待施行的法規修正：新規定已寫好，施行日期空著＝照舊規定。官方公布施行日期後，在這裡填上；
 * 事件日期（或請假日期）在那天以後的假單改用新規定。可隨時清除日期。
 */
export function LegalSchedulesSection({states,busy,onSaved}:{states:LegalScheduleState[];busy:boolean;onSaved:(rows:LegalScheduleState[])=>void}){
 const [editing,setEditing]=useState<LegalScheduleDefinition|null>(null),[value,setValue]=useState(""),[error,setError]=useState(""),[saving,setSaving]=useState(false);
 const compact=useCompactLayout();
 const effective=(key:string)=>states.find(s=>s.key===key)?.effective_date??null;
 async function submit(e:FormEvent){e.preventDefault();if(!editing||saving)return;setSaving(true);setError("");
  try{onSaved(await apiRequest<LegalScheduleState[]>(LEGAL_SCHEDULE_ROOT,{method:"PATCH",json:{key:editing.key,effectiveDate:value||null}}));setEditing(null)}
  catch(err){setError(err instanceof Error?err.message:"儲存失敗")}finally{setSaving(false)}
 }
 /** 桌機表格與手機緊密表格共用。 */
 const lawLink=(d:LegalScheduleDefinition)=>{const source=HR_LAW_SOURCES.find(x=>"law:"+x.key===d.lawKey);return source?<a href={source.url} target="_blank" rel="noreferrer">{d.title}</a>:d.title};
 const changeText=(d:LegalScheduleDefinition)=><>{d.changes.map((c,i)=><div key={i}>{c}</div>)}{d.waiting?null:<div>施行日期空著時一律照舊規定。</div>}</>;
 const dateAction=(d:LegalScheduleDefinition)=>d.waiting?null:<RowActions><IconButton variant="table" icon={Icons.edit} label={"填寫施行日期 "+d.title} disabled={busy||saving} onClick={()=>{setValue(effective(d.key)??"");setError("");setEditing(d)}}/></RowActions>;
 return <section className="cy-hrs-section" aria-label="待施行的法規修正">
  <h4>待施行的法規修正</h4>
  {compact?<CompactTable label="待施行的法規修正" columns={[{key:"law",label:"法規"},{key:"date",label:"施行日期",width:140}]}
   rows={LEGAL_SCHEDULES.map(d=>({key:d.key,label:d.title,cells:{law:lawLink(d),date:legalScheduleText(effective(d.key),d)},actions:<><div className="cy-ct-note">{changeText(d)}</div>{dateAction(d)}</>}))}/>
        :<SettingsTable stacked label="待施行的法規修正" columns={<><col/><col/><col/><col style={{width:rowActionsWidth(1)}}/></>}
   head={<><th>法規</th><th>修正內容</th><th>施行日期</th><th className="is-center">操作</th></>}>
   {LEGAL_SCHEDULES.map(d=>{const date=effective(d.key);return <tr key={d.key}>
    <td data-label="法規" data-priority="title">{lawLink(d)}</td>
    <td data-label="修正內容">{changeText(d)}</td>
    <td data-label="施行日期" className={d.waiting?undefined:"cy-nowrap"}>{legalScheduleText(date,d)}</td>
    <td data-label="操作">{dateAction(d)}</td>
   </tr>})}
  </SettingsTable>}
  {editing?<SettingsEditor title="填寫施行日期" size="small" busy={saving} error={error} submitLabel="儲存施行日期" onClose={()=>setEditing(null)} onSubmit={e=>void submit(e)}
    note={<>請填官方公布的施行日期（例如行政院令「自 116 年 1 月 1 日施行」）。清空日期並儲存＝回到照舊規定。</>}>
   <Field label={editing.title+" 施行日期"} size="s"><DateInput disabled={saving} density="regular" min="2026-01-01" max="9999-12-31" className="cy-op-input" value={value} onChange={setValue}/></Field>
  </SettingsEditor>:null}
 </section>;
}
