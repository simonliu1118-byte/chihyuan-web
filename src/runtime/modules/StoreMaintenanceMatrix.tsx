import {useCompactLayout} from '../../ui/foundation/useCompactLayout';
import {CycleButton,ListTools} from '../../ui/data/ListTools';
import {Stepper} from '../../ui/actions/Stepper';
import {useEffect,useRef,useState} from 'react';
/** Keep the month editor on screen (user 2026-11-30: it stuck out of the matrix and added a horizontal
 *  scrollbar). Desktop: fixed to the viewport under its month cell, shifted left/up only as far as needed;
 *  re-measured on every render, scroll and resize. The phone panel keeps its own static layout. */
function fitPopover(el:HTMLElement|null){
 if(!el)return;
 if(el.closest('.cy-matrix-panel')){el.style.position='';el.style.left='';el.style.top='';el.style.right='';return}
 const anchor=el.parentElement;if(!anchor)return;
 const cell=anchor.getBoundingClientRect(),gap=12;
 el.style.position='fixed';el.style.right='auto';
 const width=el.offsetWidth;
 el.style.left=Math.max(gap,Math.min(cell.left,window.innerWidth-width-gap))+'px';
 const below=cell.bottom+4;
 const aboveSpace=Math.max(0,cell.top-gap-4),belowSpace=Math.max(0,window.innerHeight-below-gap);
 const above=el.scrollHeight>belowSpace&&aboveSpace>belowSpace;
 el.style.maxHeight=Math.min(680,window.innerHeight*0.75,above?aboveSpace:belowSpace)+'px';
 el.style.top=(above?cell.top-el.offsetHeight-4:below)+'px';
}

import {apiRequest} from '../../api/client';
import {EXPAND_COLUMN_WIDTH,RowActions,RowActionSlot,rowActionsWidth} from '../../ui/actions/RowActions';
import {ExpandToggle} from '../../ui/data/ExpandToggle';
import {IconButton} from '../../ui/actions/IconButton';
import {Icons} from '../../ui/actions/icons';
import {Field} from '../../ui/forms/Field';
import {EntryTable} from '../../ui/forms/EntryTable';
import {FeedbackBanner} from '../../ui/feedback/FeedbackProvider';
import {Loading} from '../../ui/feedback/Loading';
import {useConfirmation} from '../../ui/overlays/useConfirmation';
import {useUnsavedChangesGuard} from '../../ui/foundation/useUnsavedChangesGuard';
import {enterAdvancesFields} from '../../ui/foundation/enter-advance';
import {StoreMilestoneButton,StoreMilestoneDateFields} from './store-workflow/StoreMilestoneFields';
import {useStorePagedList} from './store-workflow/useStorePagedList';
import {StoreOperationHistory} from './StoreOperationHistory';
import {EQUIPMENT_LIMITS,type MaintenanceVisit,type EquipmentSnapshot} from '../../../shared/store-equipment';
import {maintenanceWindow,maintenanceMatrixCells,maintenanceVisitVisible,type MaintenanceMatrixCustomer,type MaintenanceMatrixEntry} from '../../../shared/maintenance-matrix';
import {taipeiToday} from '../../../shared/date-input';
import type {StoreHistoryCache} from '../../../shared/store-history';
import './store-equipment.css';
const ROOT='/api/business/store/equipment',keyOf=(row:MaintenanceMatrixCustomer)=>row.customerCode;
const display=(v:string)=>v.replaceAll('-','/');
const MAINTENANCE_SCOPES=[{value:'all',label:'全部'},{value:'open',label:'未完成'}] as const;
type Panel={code:string;month:string;entry:MaintenanceMatrixEntry};
type Work={visit:MaintenanceVisit;selectedIds:number[];mode:'complete'|'modify';value:string;note:string;requestKey:string};
/** One row per customer. Monthly cells are a projection of existing schedules, never new records. */
export function StoreMaintenanceMatrix({initialCustomer='',onEquipment}:{initialCustomer?:string;onEquipment:(id:number)=>void}){
 const [today,setToday]=useState(taipeiToday),[focusYear,setFocusYear]=useState<number|null>(null),[q,setQ]=useState(initialCustomer),[openOnly,setOpenOnly]=useState(false);
 const year=focusYear??Number(today.slice(0,4)),window=maintenanceWindow(year);
 const list=useStorePagedList<MaintenanceMatrixCustomer>(ROOT+'/matrix?year='+year+'&q='+encodeURIComponent(q)+'&open='+(openOnly?'1':'0'),keyOf);
 const [expanded,setExpanded]=useState<string|null>(null),[history,setHistory]=useState<string|null>(null),[panel,setPanel]=useState<Panel|null>(null),[work,setWork]=useState<Work|null>(null),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const compact=useCompactLayout();
 const lock=useRef(false),cache=useRef<StoreHistoryCache>(new Map()),{confirm,confirmationDialog}=useConfirmation({dismissible:false});
 useUnsavedChangesGuard({active:!!work,blocked:busy});
 // Catch month/year rollover locally, including a sleeping browser, without API polling.
 useEffect(()=>{const sync=()=>setToday(taipeiToday()),next=Date.parse(today+'T00:00:00+08:00')+86400000,timer=globalThis.window.setTimeout(sync,Math.max(1000,next-Date.now()));globalThis.window.addEventListener('focus',sync);return()=>{clearTimeout(timer);globalThis.window.removeEventListener('focus',sync)}},[today]);
 // A fixed popover must follow its cell when the page or the matrix scrolls.
 useEffect(()=>{if(!panel)return;const follow=()=>fitPopover(document.querySelector<HTMLElement>('.cy-matrix-machine-popover'));
  globalThis.addEventListener('scroll',follow,true);globalThis.addEventListener('resize',follow);return()=>{globalThis.removeEventListener('scroll',follow,true);globalThis.removeEventListener('resize',follow)}},[panel]);
 function close(){setPanel(null);setWork(null)}
 function begin(v:MaintenanceVisit,equipmentId?:number){
   const selected=equipmentId?v.equipment.filter(e=>e.id===equipmentId):v.equipment.filter(e=>e.active&&!e.completed);
   const modifying=selected.length===1&&selected[0].completed;
   setWork({visit:v,mode:modifying?'modify':'complete',selectedIds:selected.map(e=>e.id),
     value:modifying?selected[0].completionDate??today:today,note:modifying?selected[0].note:'',
     requestKey:crypto.randomUUID()});
 }
 function show(code:string,month:string,entry:MaintenanceMatrixEntry){
   if(busy)return;
   if(panel?.code===code&&panel.month===month&&panel.entry.kind===entry.kind&&panel.entry.day===entry.day){close();return}
   setPanel({code,month,entry});if(entry.visits.length===1)begin(entry.visits[0]);else setWork(null);
 }
 function range(next:number|null){close();setExpanded(null);setHistory(null);setFocusYear(next)}
 async function save(action:'complete'|'undo'='complete',override?:{visit:MaintenanceVisit;equipmentIds:number[]}){
   const current=override?.visit??work?.visit,ids=override?.equipmentIds??work?.selectedIds;
   if(!current||!ids?.length||lock.current)return;
   const selectedDate=action==='complete'?(work?.value??today):null,note=action==='complete'?(work?.note??''):'';
   const requestKey=override?crypto.randomUUID():work!.requestKey;
   lock.current=true;setBusy(true);
   try{
     const result=await apiRequest<MaintenanceVisit>(ROOT+'/visits/'+current.id,{method:'PUT',json:{
       expectedVersion:current.version,requestKey,action,equipmentIds:ids,
       ...(action==='complete'?{completionDate:selectedDate,note}:{})
     }});
     list.setRows(old=>old.flatMap(row=>{
       if(row.customerCode!==result.customerCode)return [row];
       const visits=row.visits.map(v=>v.id===result.id?result:v).filter(v=>maintenanceVisitVisible(v,window.from,window.to));
       if(openOnly&&!visits.some(v=>v.equipment.some(e=>e.active&&!e.completed))||!row.activeMaintenance&&!visits.length)return [];
       return [{...row,visits}];
     }));
     cache.current.delete('/equipment/customers/'+encodeURIComponent(result.customerCode)+'/history');
     setRevision(x=>x+1);close();list.setMessage(action==='complete'?'維護紀錄已儲存':'已取消維護登記');
   }catch(e){list.reportError(e instanceof Error?e.message:'儲存失敗')}
   finally{lock.current=false;setBusy(false)}
 }
 function renderEntry(row:MaintenanceMatrixCustomer,month:string,entry:MaintenanceMatrixEntry,index:number){
  const schedule=entry.visits.map(v=>display(v.month)).join('、'),action=()=>show(row.customerCode,month,entry),
    selected=panel?.code===row.customerCode&&panel.month===month&&panel.entry.kind===entry.kind&&panel.entry.day===entry.day;
  if(entry.kind==='date')return <StoreMilestoneButton key={entry.kind+entry.day} day={entry.day!} baseYear={month} disabled={busy} label={row.customerName+' '+display(entry.day!)+' 維護資料'} title={'實際：'+display(entry.day!)+'；預計：'+schedule} onClick={action}/>;
  if(entry.kind==='partial')return <button key={'partial'+index} type="button" className="cy-matrix-partial" disabled={busy} aria-expanded={selected}
    aria-label={row.customerName+' 預計 '+schedule+' 部分完成 '+entry.completedCount+'/'+entry.totalCount}
    title={'部分完成：'+entry.completedCount+'/'+entry.totalCount} onClick={action}>{entry.completedCount}/{entry.totalCount}</button>;
  if(entry.kind==='pending'||entry.kind==='overdue')return <span key={entry.kind+index} className={entry.kind==='overdue'?'cy-matrix-overdue':undefined}>
    <IconButton variant="table" icon={entry.kind==='pending'?Icons.circle:Icons.warning} label={row.customerName+' 預計 '+schedule+(entry.kind==='overdue'?'，逾期尚未前往':'，填寫實際日期')} expanded={selected} disabled={busy} onClick={action}/></span>;
  return <button key={entry.kind+index} type="button" className={"cy-store-date-link cy-matrix-reference"+(entry.kind==='moved'?' cy-matrix-moved':'')}
    disabled={busy} aria-expanded={selected} title={entry.kind==='missing'?'舊維護紀錄未填日期，請補填實際日期':'預計：'+schedule+'；實際月份：'+display(entry.targetMonth!)}
    onClick={action}>{entry.kind==='missing'?'補日':<><span>→</span><span>{Number(entry.targetMonth!.slice(5))}月</span></>}</button>;
 }
 function renderPopover(row:MaintenanceMatrixCustomer,month:string,index:number){
  if(panel?.code!==row.customerCode||panel.month!==month)return null;
  const active=work?.visit??(panel.entry.visits.length===1?panel.entry.visits[0]:null);
  const candidates=active?.equipment??[];
  const unchecked=candidates.filter(e=>e.active&&!e.completed);
  return <div ref={fitPopover} className="cy-store-date-popover cy-matrix-popover cy-matrix-machine-popover"
    role="dialog" aria-label={row.customerName+' 逐台維護登記'}>
   <div className="cy-matrix-visit-heading">{row.customerCode} {row.customerName} · 預計 {display(active?.month??month)}</div>
   {panel.entry.visits.length>1?<EntryTable label="同日維護安排"><colgroup><col/><col/><col style={{width:rowActionsWidth(1)}}/></colgroup><thead><tr><th>預計年月</th><th>已完成／總台數</th><th>操作</th></tr></thead>
    <tbody>{panel.entry.visits.map(v=><tr key={v.id}><td>{display(v.month)}</td><td>{v.completedCount}/{v.totalCount}</td>
      <td><RowActions><IconButton variant="table" icon={Icons.eye} label="查看／登記" onClick={()=>begin(v)}/></RowActions></td></tr>)}</tbody></EntryTable>:null}
   {active?<form onKeyDown={enterAdvancesFields} onSubmit={e=>{e.preventDefault();void save('complete')}}>
    <EntryTable label="維護機器" className="cy-maintenance-machines"><colgroup><col/><col/><col/><col/><col/><col style={{width:rowActionsWidth(2)}}/></colgroup><thead><tr><th>項次</th><th>品牌／機型</th><th>數量</th><th>狀態</th><th>備註</th><th className="cy-maintenance-ops">操作</th></tr></thead>
     <tbody>{candidates.map((e,i)=><tr key={e.id}><td>{i+1}</td><td>{[e.brand,e.model].filter(Boolean).join('／')||'—'}</td><td>{e.quantity}</td>
      <td>{!e.completed&&e.active?<Field label={'登記第 '+(i+1)+' 台'} presentation="cell"><input type="checkbox" checked={work?.selectedIds.includes(e.id)??false} disabled={busy}
        onChange={event=>setWork(w=>w?{...w,selectedIds:event.target.checked?[...w.selectedIds,e.id]:w.selectedIds.filter(id=>id!==e.id),mode:'complete',value:today,note:''}:w)}/></Field>
      :e.completed?'已完成 '+(e.completionDate?display(e.completionDate):'未填日期'):'已取消排程'}</td>
      <td>{e.completed?e.note:'—'}</td>
      <td>{e.completed?<RowActions><IconButton variant="table" icon={Icons.edit} label={'修改 '+[e.brand,e.model].filter(Boolean).join('／')+' 的維護登記'} disabled={busy} onClick={()=>begin(active,e.id)}/>
       <IconButton variant="table" tone="danger" icon={Icons.undo} tooltip="取消登記" label={'取消登記 '+[e.brand,e.model].filter(Boolean).join('／')+' 的維護登記'} disabled={busy} onClick={()=>void(async()=>{
        if(await confirm({title:'取消這台機器的維護登記？',description:[e.brand,e.model,e.completionDate??''].filter(Boolean).join('／'),confirmLabel:'取消登記',cancelLabel:'返回'}))
         await save('undo',{visit:active,equipmentIds:[e.id]});
       })()}/></RowActions>:<RowActions><RowActionSlot/><RowActionSlot/></RowActions>}</td></tr>)}</tbody>
    </EntryTable>
    {work&&work.selectedIds.length>0?<div className="cy-matrix-machine-fields">
      <StoreMilestoneDateFields label="實際" min="0001-01-01" max={today} value={work.value} withoutDate={false} allowWithoutDate={false} disabled={busy}
        onChange={p=>setWork(w=>w?{...w,value:p.value??w.value}:w)}/>
      <Field label="備註" size="l"><input className="cy-op-input cy-equipment-visit-note" aria-label="維護備註" maxLength={EQUIPMENT_LIMITS.note} value={work.note}
        disabled={busy} onChange={e=>setWork(w=>w?{...w,note:e.target.value}:w)}/></Field>
    </div>:null}
    <div className="cy-store-date-actions">
     <button type="button" className="cy-op-button compact" onClick={close}>關閉</button>
     {work&&work.selectedIds.length>0?<button type="submit" className="cy-op-button compact primary" disabled={busy}>{work.mode==='modify'?'儲存修改':'登記勾選的機器'}</button>:null}
    </div>
   </form>:<div className="cy-store-date-actions"><button type="button" className="cy-op-button compact" onClick={close}>關閉</button></div>}
  </div>;
 }
 if(!list.loaded)return <Loading/>;
 return <div className="cy-store-orders cy-store-equipment cy-store-maintenance"><FeedbackBanner message={list.message} tone={list.tone}/>
  <ListTools wide search={{value:q,onChange:value=>{close();setExpanded(null);setHistory(null);setQ(value)},label:'搜尋定期維護',placeholder:'客戶編號、名稱',wait:true}} count={list.rows.length} hasMore={list.cursor!==null} loading={list.loading}
   extra={<><Stepper label="切換年份" previousLabel="上一年" nextLabel="下一年" previousDisabled={busy||year<=2} nextDisabled={busy||year>=9998} onPrevious={()=>range(year-1)} onNext={()=>range(year+1)}>{window.years[0]}–{window.years[2]}</Stepper>
    <button type="button" className="cy-op-button" disabled={busy||focusYear===null} onClick={()=>range(null)}>今年</button>
    <button type="button" className="cy-op-button is-icon" aria-label="重新整理" title="重新整理" disabled={busy||list.loading} onClick={()=>{close();void list.load()}}>{compact?Icons.refresh:'重新整理'}</button></>}>
   <CycleButton label="維護範圍" options={MAINTENANCE_SCOPES} value={openOnly?'open':'all'} onChange={value=>{close();setOpenOnly(value==='open')}}/>
  </ListTools>
  <div className="cy-ordering-grid-scroll cy-matrix-scroll"><table className="cy-ordering-grid cy-group-table cy-maintenance-matrix" aria-label="三年定期維護表"><colgroup><col style={{width:EXPAND_COLUMN_WIDTH}}/><col style={{width:32}}/><col className="cy-matrix-customer-col"/>{window.months.map(m=><col key={m} style={{width:37}}/>)}<col style={{width:rowActionsWidth(1)}}/></colgroup>
   <thead><tr><th rowSpan={2} className="cy-matrix-expand" aria-label="展開"/><th rowSpan={2} className="cy-matrix-sequence">項次</th><th rowSpan={2} className="cy-matrix-customer">客戶編號/名稱</th>{window.years.map(y=><th key={y} colSpan={12} className="cy-grid-divider-before">{y}年</th>)}<th rowSpan={2} className="cy-matrix-operations cy-grid-divider-before">操作</th></tr><tr>{window.months.map((m,i)=><th key={m} className={(i%12===0?'cy-grid-divider-before ':'')+(m===today.slice(0,7)?'cy-matrix-current':'')} title={display(m)+(m===today.slice(0,7)?' 本月':'')}>{Number(m.slice(5))}月</th>)}</tr></thead>
   {list.rows.map((row,i)=>{const cells=maintenanceMatrixCells(row.visits,window.months,today),path='/equipment/customers/'+encodeURIComponent(row.customerCode)+'/history';return <tbody key={row.customerCode}><tr><td className="cy-matrix-expand"><ExpandToggle expanded={expanded===row.customerCode} label={row.customerCode+' 出機資料'} onToggle={()=>setExpanded(x=>x===row.customerCode?null:row.customerCode)}/></td><td className="cy-matrix-sequence">{i+1}</td><td className="cy-matrix-customer"><div className="cy-matrix-customer-content"><span><span className="cy-repair-customer-code">{row.customerCode}</span>{row.customerName}</span></div></td>{window.months.map((m,n)=><td key={m} data-month={m} className={(n%12===0?'cy-grid-divider-before ':'')+'cy-matrix-month'}><div className="cy-matrix-cell-items">{cells.get(m)!.map((entry,index)=>renderEntry(row,m,entry,index))}</div>{renderPopover(row,m,n)}</td>)}<td className="cy-matrix-operations cy-grid-divider-before"><RowActions><IconButton variant="table" icon={Icons.history} label={row.customerName+' 維護操作紀錄'} expanded={history===row.customerCode} controls={'matrix-history-'+encodeURIComponent(row.customerCode)} onClick={()=>setHistory(x=>x===row.customerCode?null:row.customerCode)}/></RowActions></td></tr>
    {expanded===row.customerCode?<tr className="cy-matrix-detail cy-table-expansion"><td colSpan={40}><div className="cy-matrix-panel"><EntryTable label="相關出機資料"><colgroup><col/><col/><col/><col/><col style={{width:rowActionsWidth(1)}}/></colgroup><thead><tr><th>項次</th><th>銷售日期</th><th>品牌／機型</th><th>數量</th><th>操作</th></tr></thead><tbody>{relatedEquipment(row).map(e=><tr key={e.id}><td>{e.sequence}</td><td>{display(e.saleDate)}</td><td>{[e.brand,e.model].filter(Boolean).join('／')}</td><td>{e.quantity}</td><td><RowActions><IconButton variant="table" icon={Icons.eye} label="查看出機" onClick={()=>onEquipment(e.id)}/></RowActions></td></tr>)}</tbody></EntryTable></div></td></tr>:null}
    {history===row.customerCode?<tr className="cy-matrix-detail cy-table-expansion"><td colSpan={40} id={'matrix-history-'+encodeURIComponent(row.customerCode)}><div className="cy-matrix-panel"><StoreOperationHistory key={revision} layout="chain" path={path} cache={cache.current} onError={list.reportError}/></div></td></tr>:null}
   </tbody>})}{!list.rows.length?<tbody><tr><td colSpan={40}>尚無符合條件的維護安排</td></tr></tbody>:null}
  </table></div>{list.cursor!==null?<button type="button" className="cy-op-button" disabled={list.loading} onClick={()=>void list.load(list.cursor!)}>載入更多客戶</button>:null}{confirmationDialog}
 </div>;
}
function relatedEquipment(row:MaintenanceMatrixCustomer):EquipmentSnapshot[]{return [...new Map([...row.visits.flatMap(v=>v.equipment),...row.equipment].map(e=>[e.id,e])).values()]}
