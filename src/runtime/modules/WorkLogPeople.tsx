import {useState,useEffect} from "react";
import {SETTINGS_SAVED_EVENT} from "./settings-events";
import {StatusToggle} from "../../ui/forms/StatusToggle";
import {loadWorkLogConfiguration,saveScorer} from "../api/work-log-runtime-client";
import type {WorkLogPerson} from "../../../shared/work-log";


export function WorkLogPeople(){
 const [people,setPeople]=useState<WorkLogPerson[]>([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{void loadWorkLogConfiguration().then(c=>setPeople(c.people??[])).catch(()=>setError("無法載入計分人員"))},[]);
 async function change(id:number,enabled:boolean){
   setBusy(true);setError("");
   try{await saveScorer(id,enabled);window.dispatchEvent(new Event(SETTINGS_SAVED_EVENT));setPeople(rows=>rows.map(m=>m.id===id?{...m,enabled}:m))}
   catch{setError("計分設定未儲存，請重新載入")}finally{setBusy(false)}
 }
 return <section className="cy-op-panel"><div className="cy-op-panel-header"><h2>計分人員</h2></div>
 {error&&<p role="alert">{error}</p>}
 <table className="cy-op-table cy-worklog-people"><thead><tr><th>員工</th><th style={{width:100,textAlign:"center"}}>計分</th></tr></thead>
 <tbody>{people.map(m=><tr key={m.id}><td>{m.name}</td><td style={{textAlign:"center"}}><StatusToggle label={m.name+"計分"} checked={m.enabled} disabled={busy} onChange={enabled=>void change(m.id,enabled)}/></td></tr>)}</tbody></table></section>
}
