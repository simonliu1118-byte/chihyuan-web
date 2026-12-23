import {CompactTable} from "../../ui/data/CompactTable";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {formatDate,formatDateTime} from '../../ui/foundation/format';
import {HR_OFFICIAL_UPDATE_SCHEDULE_HINT,OFFICIAL_UPDATE_FAILED_NOTICE} from '../../../shared/hr-official-updates';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {apiRequest} from '../../api/client';
import {useLatestRequest} from '../../ui/foundation/useLatestRequest';
import {Field} from '../../ui/forms/Field';
import {useUnsavedChangesGuard} from '../../ui/foundation/useUnsavedChangesGuard';
import {SettingsEditor,SettingsPane,SettingsTable} from './HrSettingsPane';
import {useOfficialUpdateRun,latestTime,taipeiTime,type OfficialRunStart} from './useOfficialUpdateRun';
import {StatusToggle} from '../../ui/forms/StatusToggle';
interface Version {id:number;kind:string;effective_date:string;valid_until:string;source_url:string;source_hash:string}
interface State {kind:string;checked_at:string;success_at:string|null;error:string;waiting?:number;running?:number;download?:{status:string;createdAt:string}|null}
interface Grant {id:number;member_id:number;store_id:number;is_active:number;revision:number;employee_no:string;display_name:string;store_name:string}
const ROOT='/api/business/hr',labels:Record<string,string>={labor:'勞保／就保',pension:'勞退',health:'一般健保',tax:'薪資扣繳',health_supplement:'健保補充保費'};
const KIND_ORDER=['labor','pension','health','health_supplement','tax'];
const message=(e:unknown,fallback:string)=>e instanceof Error?e.message:fallback;

/** 法定級距（手動更新）: refresh state and the loaded official versions. */
export function HrLegalBracketSettings(){
 const [versions,setVersions]=useState<Version[]>([]),[states,setStates]=useState<State[]>([]),[loaded,setLoaded]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');const writing=useRef(false);
 const request=useLatestRequest('payroll-rules');
 const today=new Date(Date.now()+8*3600_000).toISOString().slice(0,10);
 const rows=[...new Set([...KIND_ORDER.filter(k=>states.some(x=>x.kind===k)||versions.some(v=>v.kind===k)),...states.map(x=>x.kind),...versions.map(v=>v.kind)])].map(kind=>{
  const own=versions.filter(v=>v.kind===kind).sort((a,b)=>a.effective_date.localeCompare(b.effective_date));
  return {kind,state:states.find(x=>x.kind===kind),current:[...own].reverse().find(v=>v.effective_date<=today)??own[0],next:own.find(v=>v.effective_date>today&&own.some(c=>c.effective_date<=today))};
 });
 const compact=useCompactLayout(),bracketState=(r:(typeof rows)[number])=>r.state?.waiting?(r.state.download?.status==='RUNNING'?'公司電腦下載中':'等待公司電腦下載'+(r.state.download?'（'+taipeiTime(r.state.download.createdAt)+' 排入）':'')):r.state?.error||'正常';
 async function load(){const ticket=request.begin();const rules=await apiRequest<{versions:Version[];states:State[]}>(ROOT+'/settings/payroll-rules');if(!ticket.current())return;setVersions(rules.versions);setStates(rules.states);setLoaded(true);}
 useEffect(()=>{let active=true;void load().catch(e=>{if(active)setError(message(e,'讀取失敗'));});return()=>{active=false;};},[]);
 // The sync runs on the server in the background: navigating away never cancels it, and coming back shows 更新中… while it runs.
 const run=useOfficialUpdateRun({serverRunning:states.some(x=>!!x.running),backgroundActive:states.some(x=>!!x.waiting),latestCheck:latestTime(states.map(x=>x.checked_at)),reload:load,onDone:started=>{const done=states.filter(x=>(x.checked_at??'')>=started);setNotice(done.some(x=>!!x.error)?OFFICIAL_UPDATE_FAILED_NOTICE:done.map(x=>(labels[x.kind]??x.kind)+'：'+(x.waiting?'已排入公司電腦下載，等待中':'已完成')).join('；'))}});
 async function sync(){if(writing.current||run.running)return;writing.current=true;setBusy(true);setError('');setNotice('');
  try{const start=await apiRequest<OfficialRunStart>(ROOT+'/settings/payroll-rules',{method:'POST'});setNotice(start.message);run.begin(start);await load();}
  catch(e){setError(message(e,'設定更新失敗'))}finally{writing.current=false;setBusy(false)}}
 return <SettingsPane title="法定級距" lastUpdate={latestTime(states.map(x=>x.success_at))} schedule={HR_OFFICIAL_UPDATE_SCHEDULE_HINT} actionLabel="立即更新" busyLabel="更新中…" onAction={sync} running={run.running} actionDisabled={busy||!loaded||run.running} error={error} notice={notice}>
  {/* One row per item (user 2026-12-12: two tables listed every item twice on the phone). */}
  {compact?<CompactTable label="法定級距" empty={loaded?"尚未檢查過官方表，請按「立即更新」。":""} columns={[{key:"kind",label:"項目",width:92},{key:"from",label:"生效日",width:94},{key:"state",label:"狀態"}]}
   rows={rows.map(r=>({key:r.kind,label:labels[r.kind]??r.kind,cells:{kind:labels[r.kind]??r.kind,from:r.current?formatDate(r.current.effective_date):'尚無版本',state:<>{bracketState(r)}{r.next?<div>{formatDate(r.next.effective_date)} 起新版</div>:null}</>},
    details:[{label:"適用迄日",wide:true,value:r.current?(r.current.valid_until==='9999-12-31'?'至下次變更':formatDate(r.current.valid_until)):null},{label:"最近更新",wide:true,value:r.state?.success_at?formatDateTime(r.state.success_at):'尚未成功'},
     {label:"官方來源",wide:true,value:r.current?<a href={r.current.source_url} target="_blank" rel="noreferrer">查看官方表</a>:null}]}))}/>
        :<SettingsTable stacked label="法定級距" head={<><th>項目</th><th>生效日</th><th>適用迄日</th><th>最近更新</th><th>狀態</th><th>官方來源</th></>} empty={loaded&&!rows.length?'尚未檢查過官方表，請按「立即更新」。':undefined}>
   {rows.map(r=><tr key={r.kind}><td data-label="項目" data-priority="title">{labels[r.kind]??r.kind}</td>
    <td data-label="生效日">{r.current?formatDate(r.current.effective_date):'尚無版本'}{r.next?'（'+formatDate(r.next.effective_date)+' 起新版）':''}</td>
    <td data-label="適用迄日">{r.current?(r.current.valid_until==='9999-12-31'?'至下次變更':formatDate(r.current.valid_until)):'—'}</td>
    <td data-label="最近更新">{r.state?.success_at?formatDateTime(r.state.success_at):'尚未成功'}</td>
    <td data-label="狀態">{bracketState(r)}</td>
    <td data-label="官方來源">{r.current?<a href={r.current.source_url} target="_blank" rel="noreferrer">查看官方表</a>:'—'}</td></tr>)}
  </SettingsTable>}
 </SettingsPane>;
}

/** 出勤更正授權: the table of grants; 新增授權 opens a dialog; 停用／啟用 asks for a reason in a dialog. */
export function HrCorrectionGrantSettings(){
 const [grants,setGrants]=useState<Grant[]>([]),[members,setMembers]=useState<{id:number;employee_no:string;display_name:string}[]>([]),[stores,setStores]=useState<{id:number;name:string}[]>([]);
 const request=useLatestRequest('correction-grants');const [ready,setReady]=useState(false);
 const [dialog,setDialog]=useState<{kind:'add'}|{kind:'toggle';grant:Grant}|null>(null);
 const [member,setMember]=useState(''),[store,setStore]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[editorError,setEditorError]=useState(''),[notice,setNotice]=useState('');const writing=useRef(false);
 useUnsavedChangesGuard({active:dialog!==null,blocked:busy});
 async function load(){const ticket=request.begin();const [g,options]=await Promise.all([apiRequest<Grant[]>(ROOT+'/settings/attendance-correction-grants'),apiRequest<{members:typeof members;stores:typeof stores}>(ROOT+'/payroll/options')]);if(!ticket.current())return;setReady(true);setGrants(g);setMembers(options.members);setStores(options.stores);}
 useEffect(()=>{let active=true;void load().catch(e=>{if(active)setError(message(e,'讀取失敗'));});return()=>{active=false;};},[]);
 function open(next:NonNullable<typeof dialog>){setMember('');setStore('');setReason('');setEditorError('');setDialog(next)}
 async function submit(e:FormEvent){e.preventDefault();if(!ready||!dialog||writing.current)return;writing.current=true;setBusy(true);setEditorError('');
  try{
   if(dialog.kind==='add'){const previous=grants.find(g=>g.member_id===Number(member)&&g.store_id===Number(store));
    await apiRequest(ROOT+'/settings/attendance-correction-grants',{method:'POST',json:{memberId:Number(member),storeId:Number(store),revision:previous?.revision??0,enabled:true,reason}});setNotice('已保存指定授權；帳號仍須具有管理員角色');}
   else{const g=dialog.grant;await apiRequest(ROOT+'/settings/attendance-correction-grants',{method:'POST',json:{memberId:g.member_id,storeId:g.store_id,revision:g.revision,enabled:g.is_active!==1,reason}});setNotice('');}
   setDialog(null);setReason('');await load();
  }catch(e){setEditorError(message(e,'設定更新失敗'))}finally{writing.current=false;setBusy(false)}}
 return <SettingsPane title="出勤更正授權" hint="指定管理員可更正哪些門市的出勤；帳號仍須具有管理員角色。" actionLabel="＋ 新增授權" onAction={()=>open({kind:'add'})} actionDisabled={busy||!ready} error={error} notice={notice}>
  <SettingsTable label="出勤更正授權" columns={<><col/><col/><col className="cy-hrs-status-col"/></>} head={<><th>帳號</th><th>門市</th><th className="cy-status-head">狀態</th></>} empty={ready&&!grants.length?'尚無指定授權。':undefined}>
   {grants.map(g=><tr key={g.id}><td>{g.employee_no} {g.display_name}</td><td>{g.store_name}</td><td><StatusToggle checked={g.is_active===1} label={g.display_name+" "+g.store_name+"授權狀態"} disabled={busy||!ready} onChange={()=>open({kind:'toggle',grant:g})}/></td></tr>)}
  </SettingsTable>
  {dialog?<SettingsEditor title={dialog.kind==='add'?'新增出勤更正授權':(dialog.grant.is_active?'停用授權':'啟用授權')} size="small" busy={busy} error={editorError} onClose={()=>setDialog(null)} onSubmit={e=>void submit(e)} submitLabel={dialog.kind==='add'?'保存指定授權':'確定'}>
   <>
    {dialog.kind==='add'?<>
     <Field label="指定帳號" required size="m"><select disabled={busy} className="cy-op-input" value={member} onChange={e=>setMember(e.target.value)}><option value="">請選擇</option>{members.map(m=><option key={m.id} value={m.id}>{m.employee_no} {m.display_name}</option>)}</select></Field>
     <Field label="可更正門市" required size="m"><select disabled={busy} className="cy-op-input" value={store} onChange={e=>setStore(e.target.value)}><option value="">請選擇</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field></>
     :<p>{dialog.grant.employee_no} {dialog.grant.display_name}｜{dialog.grant.store_name}</p>}
    <Field label="授權／啟停原因" required size="l"><input disabled={busy} className="cy-op-input" value={reason} onChange={e=>setReason(e.target.value)}/></Field>
   </>
  </SettingsEditor>:null}
 </SettingsPane>;
}
