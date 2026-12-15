import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {RowActions,RowActionSlot,rowActionsWidth} from "../../ui/actions/RowActions";
import {useEffect,useRef,useState} from "react";
import {apiRequest} from "../../api/client";
import {formatDate,formatDateTime} from "../../ui/foundation/format";
import {useUnsavedChangesGuard} from "../../ui/foundation/useUnsavedChangesGuard";
import {HR_LAW_SOURCES,HR_OFFICIAL_UPDATE_SCHEDULE,LAW_REVIEW_TEXT,LAW_WAITING_TEXT,type OfficialUpdateState} from "../../../shared/hr-official-updates";
import {SettingsPane,SettingsTable} from "./HrSettingsPane";
import {LegalProposalsSection} from "./HrLegalProposals";
import {LegalSchedulesSection} from "./HrLegalSchedules";
import {LEGAL_SCHEDULES,LEGAL_SCHEDULE_ROOT,legalScheduleText,type LegalScheduleState} from "../../../shared/hr-legal-schedule";
const ROOT="/api/business/hr/settings/legal-updates";
export function HrLegalWatchSettings(){
 const [states,setStates]=useState<OfficialUpdateState[]>([]),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const writing=useRef(false);
 useUnsavedChangesGuard({active:false,blocked:busy});
 const [schedules,setSchedules]=useState<LegalScheduleState[]>([]);
 async function load(){const [rows,planned]=await Promise.all([apiRequest<OfficialUpdateState[]>(ROOT),apiRequest<LegalScheduleState[]>(LEGAL_SCHEDULE_ROOT)]);setStates(rows);setSchedules(planned);setLoaded(true)}
 // 待核對但新規定已寫好（待施行）的法規：狀態改說施行日期，仍可按已核對。
 const reviewText=(key:string)=>{const planned=LEGAL_SCHEDULES.filter(d=>d.lawKey===key);return planned.length?planned.map(d=>legalScheduleText(schedules.find(x=>x.key===d.key)?.effective_date??null)).join("；"):LAW_REVIEW_TEXT};
 useEffect(()=>{void load().catch(e=>setError(e instanceof Error?e.message:"讀取失敗"))},[]);
 async function update(){if(writing.current)return;writing.current=true;setBusy(true);setError("");setNotice("");
  try{const result=await apiRequest<{key:string;ok:boolean;message:string}[]>(ROOT,{method:"POST"});setNotice("已檢查 "+result.filter(x=>x.ok).length+" 個來源；"+result.filter(x=>!x.ok).length+" 個來源未成功。");await load()}
  catch(e){setError(e instanceof Error?e.message:"更新失敗")}finally{writing.current=false;setBusy(false)}
 }
 async function acknowledge(key:string){if(writing.current)return;writing.current=true;setBusy(true);setError("");setNotice("");
  try{await apiRequest(ROOT,{method:"PATCH",json:{key}});await load()}
  catch(e){setError(e instanceof Error?e.message:"儲存失敗")}finally{writing.current=false;setBusy(false)}
 }
 return <SettingsPane title="人事法規" hint={HR_OFFICIAL_UPDATE_SCHEDULE+"（臺灣時間）；比對官方修正日期，待核對，不自動修改計算規則。"} actionLabel="立即更新" busyLabel="更新中…" onAction={update} actionDisabled={!loaded||busy} error={error} notice={notice}>
  <LegalProposalsSection onChanged={()=>void load().catch(()=>{})}/>
  <LegalSchedulesSection states={schedules} busy={busy} onSaved={setSchedules}/>
  <SettingsTable stacked label="人事法規更新狀態" columns={<><col/><col/><col/><col/><col style={{width:rowActionsWidth(1)}}/></>} head={<><th>法規</th><th>官方修正日期</th><th>最近成功</th><th>狀態</th><th className="is-center">操作</th></>}>
   {HR_LAW_SOURCES.map(source=>{const s=states.find(x=>x.key==="law:"+source.key);return <tr key={source.key}><td className="cy-hrs-law" data-label="法規" data-priority="title"><a href={source.url} target="_blank" rel="noreferrer">{source.name}</a></td><td data-label="官方修正日期" className="cy-nowrap">{s?.revision?formatDate(s.revision):"—"}</td><td className="cy-hrs-time" data-label="最近成功">{s?.success_at?formatDateTime(s.success_at):"尚未成功"}</td><td data-label="狀態">{s?.waiting?LAW_WAITING_TEXT:s?.error||(s?.review_required?reviewText(s.key):s?.success_at?"修正日期未變":"尚未更新")}</td>
    <td data-label="操作"><RowActions>{s?.review_required&&!s.error?<IconButton variant="table" icon={Icons.check} label="已核對" disabled={busy} onClick={()=>void acknowledge(s.key)}/>:<RowActionSlot/>}</RowActions></td></tr>})}
  </SettingsTable>
 </SettingsPane>
}
