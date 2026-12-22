import {useUnsavedChangesGuard} from '../../ui/foundation/useUnsavedChangesGuard';
import {Field,CheckField} from "../../ui/forms/Field";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {apiRequest} from "../../api/client";
import {SettingsEditor,SettingsPane,SettingsTable} from "./HrSettingsPane";
import {StatusToggle} from "../../ui/forms/StatusToggle";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {RowActions,rowActionsWidth} from "../../ui/actions/RowActions";
import {ReorderHandle} from "../../ui/actions/ReorderHandle";
type Rule={id:number;name:string;code:string;is_statutory:number;is_active:number;sort_order:number;quota_days:number|null;quota_period:string|null;merge_into_type_id:number|null;requires_reason:number;accepts_proof:number;pay_ratio?:number|null;legal_basis?:string|null};
const PERIODS:Record<string,string>={calendar_year:'每年',month:'每月',event:'每事件',two_years:'近兩年'};
const ROOT="/api/business/hr/settings/leave-types";
/** 假別: one table; 新增公司假別／修改 open an editor dialog. 順序用握把拖拉（或聚焦握把按 ↑↓），放下立即儲存。 */
export function HrLeaveTypeSettings(){
 const [editing,setEditing]=useState(false),[busy,setBusy]=useState(false);const writing=useRef(false);
 useUnsavedChangesGuard({active:editing,blocked:busy});
 const [rows,setRows]=useState<Rule[]>([]),[loaded,setLoaded]=useState(false),[selected,setSelected]=useState<Rule|null>(null);
 const [name,setName]=useState(""),[code,setCode]=useState(""),[enabled,setEnabled]=useState(true);
 const [quota,setQuota]=useState(""),[period,setPeriod]=useState(""),[reason,setReason]=useState(false),[proof,setProof]=useState(false),[error,setError]=useState(""),[editorError,setEditorError]=useState("");
 const [payRatio,setPayRatio]=useState('');
 function refresh(){void apiRequest<Rule[]>(ROOT).then(data=>{setRows(data);setLoaded(true)}).catch(e=>setError(e instanceof Error?e.message:String(e)))}
 useEffect(refresh,[]);
 function edit(x:Rule|null,active=x?.is_active!==0){setEditorError("");setEditing(true);setSelected(x);setName(x?.name??"");setCode(x?.code??"");setEnabled(active);setQuota(x?.quota_days==null?"":String(x.quota_days));setPeriod(x?.quota_period??"");setReason(x?.requires_reason===1);setProof(x?.accepts_proof===1);setPayRatio(x?.pay_ratio==null?'':String(x.pay_ratio*100));}
 function close(){setEditing(false);setSelected(null);setEditorError("")}
 async function save(e:FormEvent){e.preventDefault();if(writing.current)return;writing.current=true;setBusy(true);setEditorError("");
  try{await apiRequest(ROOT,{method:selected?"PATCH":"POST",json:{id:selected?.id,code,name,isActive:enabled,quotaDays:quota===""?null:Number(quota),quotaPeriod:period||null,requiresReason:reason,acceptsProof:proof,payRatio:payRatio===''?null:Number(payRatio)/100}});
    close();refresh()}catch(e){setEditorError(e instanceof Error?e.message:"假別儲存失敗")}finally{writing.current=false;setBusy(false)}
 }
 const dragging=useRef<number|null>(null);
 async function move(id:number,target:number){
  if(writing.current||editing||id===target)return;
  const from=rows.findIndex(x=>x.id===id),to=rows.findIndex(x=>x.id===target);
  if(from<0||to<0)return;
  const next=[...rows];const [item]=next.splice(from,1);next.splice(to,0,item);
  writing.current=true;setBusy(true);setError("");setRows(next);
  try{await apiRequest(ROOT,{method:"PUT",json:{ids:next.map(x=>x.id)}});refresh()}
  catch(e){setRows(rows);setError(e instanceof Error?e.message:"排序儲存失敗");if((e as {status?:number}).status===409)refresh()}
  finally{writing.current=false;setBusy(false)}
 }
 const movable=!busy&&!editing&&rows.length>1;
 const locked=selected?.is_statutory===1;
 const pay=(r:Rule)=>r.is_statutory?'依法':r.pay_ratio==null?'待設定':r.pay_ratio*100+'%';
 return <SettingsPane title="假別" hint="法定假別的名稱與額度依法固定，只能調整排序與啟停。" actionLabel="＋ 新增公司假別" onAction={()=>edit(null)} actionDisabled={busy||editing||!loaded} error={error}>
  <SettingsTable className="cy-hr-leave-types" label="假別設定" columns={<><col className="cy-hrs-grip"/><col className="cy-hrs-seq"/><col span={8}/><col className="cy-hrs-status-col"/><col style={{width:rowActionsWidth(1)}}/></>} head={<><th className="cy-hrs-grip" aria-label="拖拉排序"></th><th className="cy-hrs-seq">項次</th><th className="cy-hr-leave-name">假別</th><th>類型</th><th className="cy-hrs-num">額度</th><th>期間</th><th>事由</th><th>證明</th><th>給薪</th><th>法定依據</th><th className="cy-status-head cy-hrs-state">狀態</th><th className="cy-hrs-actions">操作</th></>} empty={loaded&&!rows.length?"尚無假別。":undefined}>
   {rows.map((row,i)=><tr key={row.id} data-hr-setting-id={row.id}
    onDragOver={e=>{if(movable&&dragging.current!==null){e.preventDefault();e.dataTransfer.dropEffect="move"}}}
    onDrop={e=>{e.preventDefault();const id=dragging.current;dragging.current=null;if(id!==null)void move(id,row.id)}}>
    <td className="cy-hrs-grip"><ReorderHandle label={row.name+"，拖拉排序（上下方向鍵亦可）"} disabled={!movable} draggable={movable}
     onDragStart={e=>{dragging.current=row.id;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",String(row.id))}} onDragEnd={()=>{dragging.current=null}}
     onPointerDown={e=>{if(e.pointerType!=="mouse"&&movable)e.currentTarget.setPointerCapture(e.pointerId)}}
     onPointerUp={e=>{if(e.pointerType==="mouse"||!movable)return;const target=document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-hr-setting-id]");if(target)void move(row.id,Number(target.getAttribute("data-hr-setting-id")))}}
     onKeyDown={e=>{if(e.key!=="ArrowUp"&&e.key!=="ArrowDown")return;e.preventDefault();const target=rows[i+(e.key==="ArrowUp"?-1:1)];if(target)void move(row.id,target.id)}}/></td>
    <td className="cy-hrs-seq">{i+1}</td>
    <td className="cy-hr-leave-name"><span className="cy-hrs-code">{row.code}</span>{row.name}</td><td className="cy-hr-leave-meta">{row.is_statutory?'法定':'公司'}</td>
    <td className="cy-hrs-num cy-hr-leave-meta" data-label="額度">{row.quota_days==null?'不限':row.quota_days+' 天'}</td><td className="cy-hr-leave-meta" data-label="期間">{PERIODS[row.quota_period??'']??'不限'}</td>
    <td className={"cy-hr-leave-meta"+(row.requires_reason?'':' blank')} data-label="事由">{row.requires_reason?'必填':'—'}</td><td className={"cy-hr-leave-meta"+(row.accepts_proof?'':' blank')} data-label="證明">{row.accepts_proof?'接受':'—'}</td><td className="cy-hr-leave-meta" data-label="給薪">{pay(row)}</td><td className={"cy-hr-leave-meta"+(row.legal_basis?'':' blank')} data-label="依據">{row.legal_basis||"—"}</td>
    <td className="cy-hrs-state"><StatusToggle checked={row.is_active===1} label={row.name+"啟用狀態"} disabled={busy||editing} onChange={active=>edit(row,active)}/></td>
    <td className="cy-hrs-actions"><RowActions><IconButton variant="table" icon={Icons.edit} label={"修改"+row.name} disabled={busy||editing} onClick={()=>edit(row)}/></RowActions></td></tr>)}
  </SettingsTable>
  {editing?<SettingsEditor title={selected?"修改假別":"新增公司假別"} size="medium" busy={busy} error={editorError} onClose={close} onSubmit={e=>void save(e)} submitLabel="儲存假別">
   <>
    <Field label="代號" required size="s"><input className="cy-op-input" value={code} onChange={e=>setCode(e.target.value)} disabled={busy||!!selected} maxLength={2}/></Field>
    <Field label="名稱" required size="m"><input className="cy-op-input" value={name} onChange={e=>setName(e.target.value)} disabled={busy||locked}/></Field>
    <Field label="額度天數" size="s"><input className="cy-op-input" type="number" min="0" step="0.5" value={quota} onChange={e=>setQuota(e.target.value)} disabled={busy||locked}/></Field>
    <Field label="期間" size="s"><select className="cy-op-input" value={period} disabled={busy||locked} onChange={e=>setPeriod(e.target.value)}><option value="">不限</option><option value="calendar_year">每年</option><option value="month">每月</option><option value="event">每事件</option><option value="two_years">近兩年</option></select></Field>
    <Field label="公司假給薪（%）" size="s"><input disabled={busy||locked} className="cy-op-input" type="number" min="0" max="100" step="0.01" value={payRatio} onChange={e=>setPayRatio(e.target.value)}/></Field>
    <CheckField disabled={busy} label="啟用" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>
    <CheckField label="事由必填" checked={reason} disabled={busy||locked} onChange={e=>setReason(e.target.checked)}/>
    <CheckField label="接受JPEG證明" checked={proof} disabled={busy||locked} onChange={e=>setProof(e.target.checked)}/>
   </>
  </SettingsEditor>:null}
 </SettingsPane>;
}
