import {useNavigationGuard,useUnsavedChangesGuard} from '../../ui/foundation/useUnsavedChangesGuard';
import {DateInput} from "../../ui/forms/DateInput";
import {Field} from "../../ui/forms/Field";
import {useEffect,useRef,useState,type FormEvent,type ReactNode} from "react";
import {OPEN_MODULE_SETTINGS_EVENT,takeModuleSettingsRequest} from "./settings-events";
import {Dialog} from "../../ui/overlays/Dialog";
import {ModuleSettingsGear} from "../../ui/shell/ModuleSettingsGear";
import {apiRequest} from "../../api/client";
import {formatDate} from "../../ui/foundation/format";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {sortSalaryItems} from "./hr-salary-items";
import {HrRosterTextSettings} from "./HrRosterTextSettings";
import {HrHolidaySettings,HrLookupSettings} from "./HrPhase2aSettings";
import {HrLeaveTypeSettings} from "./HrLeaveTypeSettings";
import {HrLegalWatchSettings} from "./HrLegalWatchSettings";
import {HrBankDirectorySettings} from "./HrBankDirectorySettings";
import {HrCorrectionGrantSettings,HrLegalBracketSettings} from './HrPayrollSettings';
import {SettingsEditor,SettingsPane,SettingsTable} from "./HrSettingsPane";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {RowActions,rowActionsWidth} from "../../ui/actions/RowActions";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
type Item={id:number;name:string;is_active:number;kind:"allowance"|"bonus";used?:boolean};
type Wage={id:number;effective_date:string;monthly_amount:number;hourly_amount:number};
const ROOT="/api/business/hr/settings";
const message=(e:unknown,fallback:string)=>e instanceof Error?e.message:fallback;

const KIND_OPTIONS:{value:"allowance"|"bonus";label:string;short:string}[]=[
 {value:"allowance",label:"津貼（每月固定，於薪資異動設定）",short:"津貼"},
 {value:"bonus",label:"獎金（不固定，於每月薪資「本月加給」填寫）",short:"獎金"},
];
/** 薪資項目（津貼與獎金）: 項次、名稱、性質、狀態、操作；新增／修改開對話框，刪除前確認。 */
function SalaryItemSettings(){
 const [items,setItems]=useState<Item[]>([]),[loaded,setLoaded]=useState(false),[editing,setEditing]=useState<{id:number|null}|null>(null),[showDisabled,setShowDisabled]=useState(false);
 const [name,setName]=useState(""),[kind,setKind]=useState<Item["kind"]>("allowance"),[active,setActive]=useState(true);
 const [error,setError]=useState(""),[editorError,setEditorError]=useState(""),[busy,setBusy]=useState(false);const writing=useRef(false);
 const {confirm,confirmationDialog}=useConfirmation();
 useUnsavedChangesGuard({active:editing!==null,blocked:busy});
 async function refresh(){setItems(await apiRequest<Item[]>(ROOT+"/salary-item-types"));setLoaded(true)}
 useEffect(()=>{void refresh().catch(e=>setError(message(e,"讀取失敗")))},[]);
 function open(x?:Item){setEditorError("");setName(x?.name??"");setKind(x?.kind??"allowance");setActive(x?x.is_active===1:true);setEditing({id:x?.id??null})}
 async function toggle(x:Item){if(writing.current)return;writing.current=true;setBusy(true);setError("");try{await apiRequest(ROOT+'/salary-item-types',{method:'PATCH',json:{id:x.id,name:x.name,isActive:x.is_active!==1}});await refresh()}catch(e){setError(message(e,"儲存失敗"))}finally{writing.current=false;setBusy(false)}}
 async function save(e:FormEvent){e.preventDefault();if(writing.current||!editing)return;writing.current=true;setBusy(true);setEditorError("");
  try{await apiRequest(ROOT+"/salary-item-types",editing.id?{method:"PATCH",json:{id:editing.id,name,kind,isActive:active}}:{method:"POST",json:{name,kind}});setEditing(null);await refresh()}
  catch(err){setEditorError(message(err,"儲存失敗"))}finally{writing.current=false;setBusy(false)}}
 async function remove(x:Item){if(writing.current)return;if(!(await confirm({title:"刪除薪資項目",description:"確定刪除「"+x.name+"」？",confirmLabel:"刪除",confirmTone:"danger"})))return;
  writing.current=true;setBusy(true);setError("");
  try{await apiRequest(ROOT+"/salary-item-types?id="+x.id,{method:"DELETE"});await refresh()}catch(err){setError(message(err,"刪除失敗"))}finally{writing.current=false;setBusy(false)}}
 const shown=sortSalaryItems(showDisabled?items:items.filter(x=>x.is_active===1));
 return <SettingsPane title="薪資項目" actionLabel="＋ 新增項目" onAction={()=>open()} actionDisabled={busy||!loaded} error={error} extraActions={<button type="button" className="cy-op-button primary" aria-pressed={showDisabled} onClick={()=>setShowDisabled(v=>!v)}>{showDisabled?"隱藏已停用":"顯示已停用"}</button>}>
  {confirmationDialog}
  <SettingsTable label="薪資項目" columns={<><col className="cy-hrs-seq"/><col/><col className="cy-hrs-store-col"/><col className="cy-hrs-status-col"/><col style={{width:rowActionsWidth(2)}}/></>} head={<><th className="cy-hrs-seq">項次</th><th>名稱</th><th>性質</th><th className="cy-status-head">狀態</th><th className="cy-hrs-actions">操作</th></>} empty={loaded&&!shown.length?"尚無薪資項目。":undefined}>
   {shown.map((x,i)=><tr key={x.id}><td className="cy-hrs-seq" data-label="項次">{i+1}</td><td data-priority="title">{x.name}</td><td data-label="性質">{KIND_OPTIONS.find(k=>k.value===x.kind)?.short??x.kind}</td>
    <td data-label="狀態"><StatusChip tone={x.is_active===1?"success":"neutral"}>{x.is_active===1?"啟用":"停用"}</StatusChip></td>
    <td className="cy-hrs-actions" data-label="操作">{x.used
     ?<button type="button" className="cy-op-button compact" disabled={busy} onClick={()=>void toggle(x)}>{x.is_active===1?"停用":"啟用"}</button>
     :<RowActions><IconButton variant="table" icon={Icons.edit} label={"修改"+x.name} disabled={busy} onClick={()=>open(x)}/><IconButton variant="table" icon={Icons.remove} tone="danger" label={"刪除"+x.name} disabled={busy} onClick={()=>void remove(x)}/></RowActions>}</td></tr>)}
  </SettingsTable>
  {editing?<SettingsEditor title={editing.id?"修改薪資項目":"新增薪資項目"} size="small" busy={busy} error={editorError} onClose={()=>setEditing(null)} onSubmit={e=>void save(e)} submitLabel={editing.id?"儲存":"新增項目"}>
   <>
    <Field label="薪資項目名稱" required size="l"><input disabled={busy} className="cy-op-input" value={name} onChange={e=>setName(e.target.value)}/></Field>
    <Field label="性質" required size="l"><select disabled={busy} className="cy-op-input" value={kind} onChange={e=>setKind(e.target.value as Item["kind"])}>{KIND_OPTIONS.map(k=><option key={k.value} value={k.value}>{k.label}</option>)}</select></Field>
    {editing.id?<Field label="狀態" size="s"><select disabled={busy} className="cy-op-input" value={active?"1":"0"} onChange={e=>setActive(e.target.value==="1")}><option value="1">啟用</option><option value="0">停用</option></select></Field>:null}
   </>
  </SettingsEditor>:null}
 </SettingsPane>;
}

/** 最低工資: history is append-only; 新增 opens a dialog. */
function MinimumWageSettings(){
 const [wages,setWages]=useState<Wage[]>([]),[loaded,setLoaded]=useState(false),[adding,setAdding]=useState(false);
 const [date,setDate]=useState(""),[monthly,setMonthly]=useState(""),[hourly,setHourly]=useState("");
 const [error,setError]=useState(""),[editorError,setEditorError]=useState(""),[busy,setBusy]=useState(false);const writing=useRef(false);
 useUnsavedChangesGuard({active:adding,blocked:busy});
 async function refresh(){setWages(await apiRequest<Wage[]>(ROOT+"/minimum-wages"));setLoaded(true)}
 useEffect(()=>{void refresh().catch(e=>setError(message(e,"讀取失敗")))},[]);
 async function add(e:FormEvent){e.preventDefault();if(writing.current)return;writing.current=true;setBusy(true);setEditorError("");
  try{await apiRequest(ROOT+"/minimum-wages",{method:"POST",json:{effectiveDate:date,monthlyAmount:Number(monthly),hourlyAmount:Number(hourly)}});setAdding(false);await refresh()}
  catch(err){setEditorError(message(err,"儲存失敗"))}finally{writing.current=false;setBusy(false)}}
 return <SettingsPane title="最低工資" hint="歷史設定不可修改；新增一筆新的生效日即可。" actionLabel="＋ 新增最低工資" onAction={()=>{setDate("");setMonthly("");setHourly("");setEditorError("");setAdding(true)}} actionDisabled={busy||!loaded} error={error}>
  <SettingsTable label="最低工資" head={<><th>生效日</th><th className="cy-hrs-num">每月（元）</th><th className="cy-hrs-num">每小時（元）</th></>} empty={loaded&&!wages.length?"尚未設定最低工資。":undefined}>
   {wages.map(x=><tr key={x.id}><td>{formatDate(x.effective_date)}</td><td className="cy-hrs-num">{x.monthly_amount.toLocaleString('zh-TW')}</td><td className="cy-hrs-num">{x.hourly_amount.toLocaleString('zh-TW')}</td></tr>)}
  </SettingsTable>
  {adding?<SettingsEditor title="新增最低工資" size="small" busy={busy} error={editorError} onClose={()=>setAdding(false)} onSubmit={e=>void add(e)} submitLabel="新增最低工資">
   <>
    <Field label="生效日" required size="s"><DateInput disabled={busy} density="regular" className="cy-op-input" max="9999-12-31" value={date} onChange={setDate}/></Field>
    <Field label="每月（整數元）" required size="s"><input disabled={busy} className="cy-op-input" type="number" min="0" step="1" value={monthly} onChange={e=>setMonthly(e.target.value)}/></Field>
    <Field label="每小時（整數元）" required size="s"><input disabled={busy} className="cy-op-input" type="number" min="0" step="1" value={hourly} onChange={e=>setHourly(e.target.value)}/></Field>
   </>
  </SettingsEditor>:null}
 </SettingsPane>;
}

const GROUPS:{label:string;items:{key:string;label:string;pane:()=>ReactNode}[]}[]=[
 {label:"組織",items:[{key:"stores",label:"門市",pane:()=><HrLookupSettings kind="stores"/>},{key:"job-titles",label:"職稱",pane:()=><HrLookupSettings kind="job-titles"/>}]},
 {label:"排班",items:[{key:"shift-types",label:"班別",pane:()=><HrLookupSettings kind="shift-types"/>},{key:"holidays",label:"國定假日",pane:()=><HrHolidaySettings/>},{key:"roster-text",label:"預設文字",pane:()=><HrRosterTextSettings/>}]},
 {label:"請假",items:[{key:"leave-types",label:"假別",pane:()=><HrLeaveTypeSettings/>}]},
 {label:"薪資",items:[{key:"salary-items",label:"薪資項目",pane:()=><SalaryItemSettings/>},{key:"minimum-wages",label:"最低工資",pane:()=><MinimumWageSettings/>},{key:"legal-brackets",label:"法定級距",pane:()=><HrLegalBracketSettings/>}]},
 {label:"法規",items:[{key:"legal-watch",label:"人事法規",pane:()=><HrLegalWatchSettings/>},{key:"bank-directory",label:"銀行清單",pane:()=><HrBankDirectorySettings/>}]},
 {label:"權限",items:[{key:"correction-grants",label:"出勤更正授權",pane:()=><HrCorrectionGrantSettings/>}]},
];
const ALL=GROUPS.flatMap(g=>g.items);

/** Gear next to the page title; the dialog lists categories on the left and shows one table at a time. */
export function HrSettingsButton({holidayYear,disabled=false}:{holidayYear?:number;disabled?:boolean}={}){
 const [open,setOpen]=useState(false),[category,setCategory]=useState(holidayYear!==undefined?"holidays":ALL[0].key),[drilled,setDrilled]=useState(false);
 const compact=useCompactLayout();
 // 鈴鐺「人事法規有修正」直接開到人事法規頁。
 useEffect(()=>{if(holidayYear!==undefined)return;
  const check=()=>{const section=takeModuleSettingsRequest("hr");const target=ALL.find(x=>x.key===section);if(target){setCategory(target.key);setDrilled(true);setOpen(true)}};
  check();window.addEventListener(OPEN_MODULE_SETTINGS_EVENT,check);return()=>window.removeEventListener(OPEN_MODULE_SETTINGS_EVENT,check)},[holidayYear]);
 const navigation=useNavigationGuard();
 const active=ALL.find(x=>x.key===category)??ALL[0];
 function close(){setOpen(false);setDrilled(false)}
 return <>
  {holidayYear!==undefined?<button type="button" className="cy-op-button" disabled={disabled} onClick={()=>{setCategory("holidays");setDrilled(true);setOpen(true)}}>國定假日設定</button>:<ModuleSettingsGear moduleLabel="人事" expanded={open} onClick={()=>setOpen(true)}/>}
  {open?<Dialog open title="人事設定" size="large" onClose={()=>void navigation.canLeave({title:"關閉人事設定？",description:"尚未儲存的設定將被放棄，確定關閉？"}).then(ok=>{if(ok)close()})}>
   <div className="cy-hrs" data-pane={compact?(drilled?"detail":"list"):undefined}>
    <nav className="cy-hrs-nav" aria-label="人事設定分類">
     {GROUPS.map(group=><div key={group.label}><div className="cy-hrs-nav-label">{group.label}</div>
      {group.items.map(item=><button key={item.key} type="button" aria-current={item.key===active.key?"page":undefined} onClick={()=>{setCategory(item.key);setDrilled(true)}}>{item.label}</button>)}</div>)}
    </nav>
    <div className="cy-hrs-body">
     {compact?<button type="button" className="cy-hrs-back" onClick={()=>setDrilled(false)}>‹ 設定分類</button>:null}
     <div key={active.key}>{active.key==="holidays"?<HrHolidaySettings initialYear={holidayYear}/>:active.pane()}</div>
    </div>
   </div>
  </Dialog>:null}
 </>;
}
