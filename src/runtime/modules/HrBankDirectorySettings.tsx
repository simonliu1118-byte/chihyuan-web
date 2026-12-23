import {RecordSheet} from "../../ui/forms/RecordSheet";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {useEffect,useRef,useState} from "react";
import {apiRequest} from "../../api/client";
import {formatDateTime} from "../../ui/foundation/format";
import {BANK_DIRECTORY_DATASET} from "../../../shared/hr-bank";
import {HR_OFFICIAL_UPDATE_SCHEDULE_HINT,OFFICIAL_UPDATE_FAILED_NOTICE} from "../../../shared/hr-official-updates";
import {useOfficialUpdateRun,type OfficialRunStart} from "./useOfficialUpdateRun";
import {SettingsPane,SettingsTable} from "./HrSettingsPane";

const ROOT="/api/business/hr/settings/bank-directory";
interface Status{count:number;sourceUrl:string;state:{checked_at:string|null;success_at:string|null;error:string}|null;running?:boolean}
/** 銀行清單: the official 金融機構代號 list behind 薪資帳戶's auto-fill. Downloaded on the HR official-data schedule; 立即更新 downloads it now. */
export function HrBankDirectorySettings(){
 const [status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const writing=useRef(false);
 const compact=useCompactLayout();
 async function load(){setStatus(await apiRequest<Status>(ROOT))}
 // The download runs on the server in the background: navigating away never cancels it, and coming back shows 更新中… while it runs.
 const run=useOfficialUpdateRun({serverRunning:!!status?.running,latestCheck:status?.state?.checked_at??null,reload:load,onDone:()=>{
  const e=status?.state?.error;if(e)setError(OFFICIAL_UPDATE_FAILED_NOTICE);else setNotice("已更新 "+(status?.count??0)+" 筆分行資料");
 }});
 useEffect(()=>{void load().catch(e=>setError(e instanceof Error?e.message:"讀取失敗"))},[]);
 async function update(){if(writing.current||run.running)return;writing.current=true;setBusy(true);setError("");setNotice("");
  try{const r=await apiRequest<OfficialRunStart>(ROOT,{method:"POST"});setNotice(r.message);run.begin(r);await load()}
  catch(e){setError(e instanceof Error?e.message:"更新失敗")}finally{writing.current=false;setBusy(false)}
 }
 const state=status?.state,stateText=state?.error?state.error:status&&!status.count?"尚未下載，帳戶名稱需自行輸入":"正常";
 return <SettingsPane title="銀行清單" lastUpdate={state?.success_at??null} schedule={HR_OFFICIAL_UPDATE_SCHEDULE_HINT} actionLabel="立即更新" busyLabel="更新中…" onAction={update} running={run.running} actionDisabled={!status||busy||run.running} error={error} notice={notice}>
  {compact?<RecordSheet label="銀行清單狀態" editing={false} rows={[{columns:"minmax(0,1fr)",cells:[{label:"資料來源",view:<a href={BANK_DIRECTORY_DATASET} target="_blank" rel="noreferrer">政府資料開放平臺：總分支機構位置</a>}]},
   {columns:"minmax(0,1fr) minmax(0,2fr)",cells:[{label:"筆數",view:status?status.count.toLocaleString("zh-TW"):""},{label:"最近成功",view:state?.success_at?formatDateTime(state.success_at):"尚未下載"}]},{columns:"minmax(0,1fr)",cells:[{label:"狀態",view:stateText}]}]}/>
        :<SettingsTable stacked label="銀行清單狀態" columns={<><col/><col/><col/><col/></>} head={<><th>資料來源</th><th>筆數</th><th>最近成功</th><th>狀態</th></>}>
   <tr><td data-label="資料來源" data-priority="title"><a href={BANK_DIRECTORY_DATASET} target="_blank" rel="noreferrer">政府資料開放平臺：總分支機構位置</a></td>
    <td data-label="筆數">{status?status.count.toLocaleString("zh-TW"):""}</td>
    <td data-label="最近成功">{state?.success_at?formatDateTime(state.success_at):"尚未下載"}</td>
    <td data-label="狀態">{stateText}</td></tr>
  </SettingsTable>}
 </SettingsPane>
}
