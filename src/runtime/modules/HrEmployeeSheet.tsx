import {SearchInput} from "../../ui/forms/SearchInput";
import {useEffect, useState, type ReactNode, type ReactElement} from "react";
import {RecordSheet,RecordRows,type SheetRow,type RowColumn} from "../../ui/forms/RecordSheet";
import {DateInput} from "../../ui/forms/DateInput";
import {CheckField} from "../../ui/forms/Field";
import {Dialog} from "../../ui/overlays/Dialog";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {completedYears,HR_PROFILE_OPTIONS,isFemaleGender,type HrEmployeeProfile,type SkillGroup} from "../../../shared/hr-employee-profile";
import {taipeiToday} from "../../../shared/erp-query-history";
import {HrProfileFileField} from "./HrProfileFileField";
import {formatDate} from "../../ui/foundation/format";
import {NationalIdReveal} from "./NationalIdReveal";
import {HrBankAccountPanel} from "./HrBankAccountPanel";
import {PhoneInput,PhoneText} from "../../ui/forms/PhoneInput";
import type {Draft,EmployeeDetail,MemberOption} from "./HrOperationalPage";

/** 學歷 and 工作經歷 share these five content columns, so 學校 lines up with 公司, 就讀年月 with 薪資待遇 and 備註 with 離職原因. */
const HISTORY_GRID=["19%","19%","30%","12%","20%"];
/** Six equal columns (user 2026-12-10). */
const MAIN_GRID="repeat(6,minmax(0,1fr))";
/** Width of the 相片 column beside the first rows (record-sheet.css .cy-sheet-side-layout). */
const SIDE_WIDTH="116px";
const SIDE_ROWS=3;
/** Rows below the photo keep the same six columns and let their last cell run on under the photo (user 2026-12-10),
 *  so every column line lines up from top to bottom. Phones stack the sheet and ignore this. */
const underSide=(rows:SheetRow[])=>rows.map((row,index)=>index<SIDE_ROWS?row:{columns:row.columns+" "+SIDE_WIDTH,
  cells:row.cells.map((cell,i)=>i===row.cells.length-1?{...cell,span:(cell.span??1)+1}:cell)});
const SKILL_LABELS={licence:"持有駕照",vehicle:"自備交通工具",language:"語言"} as const;

/** The single HR employee renderer: edit switches cells into controls, never a second layout. */
export function HrEmployeeSheet({value,detail,editing,creating,busy,members,stores,jobTitles,patch,loadNationalId,onPreparingFile,fileBusy=false}:{
 value:Draft;detail:EmployeeDetail|null;editing:boolean;creating:boolean;busy:boolean;
 members:MemberOption[];stores:{id:number;name:string}[];jobTitles:{id:number;name:string}[];
 patch:(value:Partial<Draft>)=>void;loadNationalId:()=>Promise<string|null>;onPreparingFile?:(preparing:boolean)=>void;fileBusy?:boolean;
}){
 const [picking,setPicking]=useState(false);
 const profile=value.profileDetails;
 const age=completedYears(value.birthDate,taipeiToday());
 const militaryLocked=isFemaleGender(value.gender);
 const patchProfile=(changes:Partial<HrEmployeeProfile>)=>patch({profileDetails:{...profile,...changes}});
 // 電子信箱 follows the bound account's verified Email (user 2026-12-10); unbound or unverified stays a manual entry.
 const boundMember=value.memberIdentityId!==undefined
  ?members.find(m=>m.employeeId===value.memberIdentityId)
  :detail?.member_id!=null?members.find(m=>m.memberId===detail.member_id):undefined;
 const accountEmail=boundMember?.verifiedEmail??null;
 useEffect(()=>{if(editing&&accountEmail&&profile.email!==accountEmail)patchProfile({email:accountEmail});},[editing,accountEmail]);
 const portrait=<HrProfileFileField key={creating?"new":detail?.id} kind="portrait"
  employeeId={creating?undefined:detail?.id} current={creating?undefined:detail?.files?.portrait} pending={value.pendingFiles.portrait}
  canUpload={editing} busy={busy||fileBusy} onPreparing={onPreparingFile??(()=>{})}
  onPick={file=>patch({pendingFiles:{...value.pendingFiles,portrait:file}})}/>;
 const profileInput=(key:Exclude<keyof HrEmployeeProfile,SkillGroup>,label:string,maxLength:number,attributes:{required?:boolean;type?:string;inputMode?:"decimal"}={})=>
  <input className="cy-sheet-input" aria-label={label} maxLength={maxLength} disabled={busy} value={profile[key]}
   onChange={e=>patchProfile({[key]:e.target.value})} {...attributes}/>;
 const option=(label:string,current:string,choices:readonly string[],onChange:(next:string)=>void,disabled=false)=>
  <select className="cy-sheet-input" aria-label={label} disabled={busy||disabled} value={current} onChange={e=>onChange(e.target.value)}>
   <option value="">{disabled?"不需填寫":"請選擇"}</option>{choices.map(item=><option key={item}>{item}</option>)}
  </select>;
 const profileOption=(key:"marital"|"military"|"blood"|"category",label:string,locked=false)=>
  option(label,locked?"":profile[key],HR_PROFILE_OPTIONS[key],next=>patchProfile({[key]:next,...(key==="category"&&next!=="身心障礙"?{disabilityType:"",disabilityLevel:""}:{})}),locked);
 const input=(key:keyof Draft,type="text")=><input className="cy-sheet-input" type={type} disabled={busy}
   value={String(value[key]??"")} onChange={e=>patch({[key]:e.target.value} as Partial<Draft>)}/>;
 const day=(key:"birthDate"|"hireDate"|"seniorityStartDate")=><DateInput density="regular" className="cy-sheet-input"
   disabled={busy} max="9999-12-31" value={value[key]} onChange={v=>patch({[key]:v} as Partial<Draft>)}/>;
 const select=(key:keyof Draft,options:ReactNode)=><select className="cy-sheet-input" disabled={busy}
   value={String(value[key]??"")} onChange={e=>patch({[key]:e.target.value} as Partial<Draft>)}>
     <option value="">請選擇</option>{options}
   </select>;
 const cell=(label:string,view:ReactNode,edit?:ReactElement,required=false,span?:number)=>({label,view,edit:!creating&&["門市","職稱","僱用型態","排班方式","人事狀態"].includes(label)?undefined:edit,required,span});
 /** Every row shares one six-column grid, so the cell lines line up (user 2026-11-10). */
 const grid=MAIN_GRID;
 const contact=value.contacts[0]??{name:"",relationship:"",phone:""};
 const setContact=(key:"name"|"relationship"|"phone",next:string)=>patch({contacts:[{...contact,[key]:next}]});
 const shownContact=editing?contact:detail?.contacts[0]?{name:detail.contacts[0].name,relationship:detail.contacts[0].relationship||"",phone:detail.contacts[0].phone}:contact;
 const sameAddress=value.mailingAddress!==""&&value.mailingAddress===value.registeredAddress;
 const phoneRequired=!value.mobile.trim()&&!value.phone.trim();
 const idCell=<span className="cy-hr-picker">
   <input readOnly className="cy-sheet-input" aria-label="身分證字號" value={value.nationalId}/>
   <button type="button" className="cy-op-button soft compact" disabled={busy}
     onClick={()=>patch({changeNationalId:true,nationalId:""})}>變更</button></span>;
 const nationalView=detail?.nationalIdMasked
   ?<NationalIdReveal masked={detail.nationalIdMasked} resetKey={detail.id} load={loadNationalId}/>
   :value.nationalId||"";
 const hasDisability=profile.category==="身心障礙";
 const rows:SheetRow[]=[
  {columns:grid,cells:[
    cell("員工編號",value.employeeNo,input("employeeNo"),true),
    cell("姓名",value.name,input("name"),true),
    cell("身分證字號",nationalView,value.changeNationalId?input("nationalId"):idCell,value.changeNationalId),
    cell("性別",value.gender,option("性別",value.gender,["男","女","其他"],gender=>patch({gender,profileDetails:gender==="女"?{...profile,military:""}:profile})),true),
    // One column next to 綁定使用者 (user 2026-12-10): the age does not fit beside the date picker, so it shows in view only.
    cell("出生日期",value.birthDate?formatDate(value.birthDate)+(age!==null?" ("+age+"歲)":""):"",day("birthDate"),true),
    cell("綁定使用者",value.memberLabel||"不綁定",<span className="cy-hr-picker">
      <input className="cy-sheet-input" readOnly aria-label="綁定使用者" value={value.memberLabel||"不綁定"}/>
      <button type="button" className="cy-op-button compact soft" disabled={busy} onClick={()=>setPicking(true)}>選擇</button>
     </span>),
  ]},
  {columns:grid,cells:[
    cell("門市",stores.find(x=>String(x.id)===value.storeId)?.name||"",select("storeId",stores.map(x=><option key={x.id} value={x.id}>{x.name}</option>)),true),
    cell("職稱",jobTitles.find(x=>String(x.id)===value.jobTitleId)?.name||"",select("jobTitleId",jobTitles.map(x=><option key={x.id} value={x.id}>{x.name}</option>)),true),
    cell("僱用型態",({full:"正職",half:"半職",casual:"兼職"} as const)[value.employmentType],
      <select className="cy-sheet-input" disabled={busy} value={value.employmentType} onChange={e=>{
       const employmentType=e.target.value as Draft["employmentType"];
       patch({employmentType,scheduleMode:employmentType==="full"?"shift":employmentType!=="casual"&&value.scheduleMode==="none"?"shift":value.scheduleMode});
      }}><option value="full">正職</option><option value="half">半職</option><option value="casual">兼職</option></select>,true),
    cell("排班方式",({shift:"班別",hours:"時段或時數",none:"不排班"} as const)[value.scheduleMode],
      <select className="cy-sheet-input" disabled={busy} value={value.scheduleMode} onChange={e=>patch({scheduleMode:e.target.value as Draft["scheduleMode"]})}>
        <option value="shift">班別</option>{value.employmentType!=="full"?<option value="hours">時段或時數</option>:null}
        {value.employmentType==="casual"?<option value="none">不排班</option>:null}</select>,true),
    cell("到職日",value.hireDate?formatDate(value.hireDate):"",day("hireDate"),true),
    cell("年資起算日",value.seniorityStartDate?formatDate(value.seniorityStartDate):"同到職日",day("seniorityStartDate")),
  ]},
  {columns:grid,cells:[
    cell("婚姻",profile.marital,profileOption("marital","婚姻")),
    cell("兵役狀況",militaryLocked?"不需填寫":profile.military,profileOption("military","兵役狀況",militaryLocked)),
    cell("身高（cm）",profile.height,profileInput("height","身高",6,{inputMode:"decimal"})),
    cell("體重（kg）",profile.weight,profileInput("weight","體重",6,{inputMode:"decimal"})),
    cell("血型",profile.blood,profileOption("blood","血型")),
    cell("人事狀態",({probation:"試用",active:"在職",leave:"留職停薪",terminated:"離職"})[value.status],
      <select className="cy-sheet-input" disabled={busy} value={value.status} onChange={e=>patch({status:e.target.value as Draft["status"]})}>
       <option value="probation">試用</option><option value="active">在職</option></select>,true),
  ]},
  {columns:grid,cells:[
    cell("身分",profile.category,profileOption("category","身分")),
    // 身心障礙類別／等級 sit beside 身分 and only for 身心障礙 (user 2026-12-10); otherwise 電子信箱 takes their place.
    ...(hasDisability?[
      cell("身心障礙類別",profile.disabilityType,profileInput("disabilityType","身心障礙類別",120,{required:true}),true),
      cell("身心障礙等級",profile.disabilityLevel,profileInput("disabilityLevel","身心障礙等級",120,{required:true}),true),
    ]:[]),
    cell("手機",value.mobile?<PhoneText value={value.mobile} kind="mobile"/>:"",<PhoneInput className="cy-sheet-input" kind="mobile" aria-label="手機" disabled={busy} value={value.mobile} onChange={v=>patch({mobile:v})}/>,phoneRequired),
    cell("市話",value.phone?<PhoneText value={value.phone}/>:"",<PhoneInput className="cy-sheet-input" kind="phone" aria-label="市話" disabled={busy} value={value.phone} onChange={v=>patch({phone:v})}/>,phoneRequired),
    cell("電子信箱",profile.email,accountEmail
      ?<input className="cy-sheet-input" aria-label="電子信箱" readOnly title="綁定帳號的已驗證 Email" value={accountEmail}/>
      :profileInput("email","電子信箱",254,{type:"email"}),false,hasDisability?1:3),
  ]},
  {columns:grid,cells:[
    cell("戶籍地址",value.registeredAddress,<input className="cy-sheet-input" disabled={busy} value={value.registeredAddress}
      onChange={e=>patch(sameAddress?{registeredAddress:e.target.value,mailingAddress:e.target.value}:{registeredAddress:e.target.value})}/>,true,3),
    {...cell("通訊地址",value.mailingAddress,<input className="cy-sheet-input" disabled={busy||sameAddress} value={value.mailingAddress} onChange={e=>patch({mailingAddress:e.target.value})}/>,true,3),
     headExtra:<CheckField label="同戶籍地址" checked={sameAddress} disabled={busy||!value.registeredAddress}
       onChange={e=>patch({mailingAddress:e.target.checked?value.registeredAddress:""})}/>}
  ]},
  {columns:grid,cells:[
    cell("緊急聯絡人姓名",shownContact.name,<input className="cy-sheet-input" aria-label="緊急聯絡人姓名" disabled={busy} value={contact.name} onChange={e=>setContact("name",e.target.value)}/>,true,2),
    cell("關係",shownContact.relationship,<input className="cy-sheet-input" aria-label="緊急聯絡人關係" disabled={busy} value={contact.relationship} onChange={e=>setContact("relationship",e.target.value)}/>),
    cell("緊急聯絡人電話",shownContact.phone?<PhoneText value={shownContact.phone} kind="auto"/>:"",<PhoneInput className="cy-sheet-input" kind="auto" aria-label="緊急聯絡人電話" disabled={busy} value={contact.phone} onChange={v=>setContact("phone",v)}/>,true,1),
    // 備註 sits in the last two columns, under 通訊地址 (user 2026-11-24); one line, the full text in the tooltip.
    cell("備註",value.note?<span className="cy-hr-oneline" title={value.note}>{value.note}</span>:"",<input className="cy-sheet-input" aria-label="備註" disabled={busy} value={value.note} title={value.note||undefined}
      onChange={e=>patch({note:e.target.value})}/>,false,2)
  ]}
 ];
 if(detail?.status==="terminated")rows.push({columns:grid,cells:[
   cell("離職日",detail.termination_date?formatDate(detail.termination_date):"",undefined),
   cell("離職原因",detail.termination_reason||"",undefined,false,5)
 ]});
 const education:Draft["education"]=editing?value.education:detail?.education.map(x=>({school:x.school,department:x.department||"",startMonth:x.start_month?.replace("/","-")||"",endMonth:x.end_month?.replace("/","-")||"",note:x.note||"",graduation:x.graduation||""}))??[];
 const workHistory:Draft["workHistory"]=editing?value.workHistory:detail?.workHistory.map(x=>({company:x.company,jobTitle:x.job_title||"",startMonth:x.start_month?.replace("/","-")||"",endMonth:x.end_month?.replace("/","-")||"",salary:x.salary||"",leaveReason:x.leave_reason||""}))??[];
 const change=<T extends keyof Draft>(field:T,index:number,key:string,next:string)=>{
  const data=value[field] as unknown as Record<string,string>[];
  patch({[field]:data.map((item,i)=>i===index?{...item,[key]:next}:item)} as Partial<Draft>);
 };
 const insert=<T extends "education"|"workHistory">(field:T,index:number,blank:Draft[T][number])=>{
  const current=value[field] as Draft[T][number][];
  patch({[field]:[...current.slice(0,index+1),blank,...current.slice(index+1)]} as Partial<Draft>);
 };
 const remove=<T extends "education"|"workHistory">(field:T,index:number)=>{
  patch({[field]:(value[field] as Draft[T][number][]).filter((_,i)=>i!==index)} as Partial<Draft>);
 };
 const entry=(v:string,label:string,onChange:(next:string)=>void,type="text",maxLength?:number)=>type==="month"?
  <DateInput precision="year-or-month" max="9999-12" className="cy-sheet-input" value={v} disabled={busy} onChange={onChange}/>:
  <input className="cy-sheet-input" aria-label={label} type={type} maxLength={maxLength} disabled={busy} value={v} onChange={e=>onChange(e.target.value)}/>;
 const period=(start:string,end:string)=>start||end?(start?start.replace("-","/"):"")+"～"+(end?end.replace("-","/"):""):"";
 const periodEdit=(start:string,end:string,label:string,setStart:(v:string)=>void,setEnd:(v:string)=>void)=><span className="cy-hr-period">
  <DateInput precision="year-or-month" max="9999-12" className="cy-sheet-input" aria-label={label+"起年月"} value={start} disabled={busy} onChange={setStart}/>
  <span aria-hidden="true">～</span>
  <DateInput precision="year-or-month" max="9999-12" className="cy-sheet-input" aria-label={label+"迄年月"} value={end} disabled={busy} onChange={setEnd}/></span>;
 const educationColumns:RowColumn<Draft["education"][number]>[]=[
  {label:"學校",required:true,view:r=>r.school,edit:(r,i)=>entry(r.school,"學校",v=>change("education",i,"school",v))},
  {label:"科系",view:r=>r.department,edit:(r,i)=>entry(r.department,"科系",v=>change("education",i,"department",v))},
  {label:"在校期間",view:r=>period(r.startMonth,r.endMonth),edit:(r,i)=>periodEdit(r.startMonth,r.endMonth,"就讀",v=>change("education",i,"startMonth",v),v=>change("education",i,"endMonth",v))},
  {label:"畢肄業",view:r=>r.graduation,edit:(r,i)=>option("畢肄業",r.graduation,HR_PROFILE_OPTIONS.graduation,v=>change("education",i,"graduation",v))},
  {label:"備註",view:r=>r.note?<span className="cy-hr-oneline" title={r.note}>{r.note}</span>:"",edit:(r,i)=>entry(r.note,"學歷備註",v=>change("education",i,"note",v),"text",200)}
 ];
 const workColumns:RowColumn<Draft["workHistory"][number]>[]=[
  {label:"公司",required:true,view:r=>r.company,edit:(r,i)=>entry(r.company,"公司",v=>change("workHistory",i,"company",v))},
  {label:"單位/職稱",view:r=>r.jobTitle,edit:(r,i)=>entry(r.jobTitle,"單位/職稱",v=>change("workHistory",i,"jobTitle",v))},
  {label:"在職期間",view:r=>period(r.startMonth,r.endMonth),edit:(r,i)=>periodEdit(r.startMonth,r.endMonth,"任職",v=>change("workHistory",i,"startMonth",v),v=>change("workHistory",i,"endMonth",v))},
  {label:"薪資待遇",view:r=>r.salary,edit:(r,i)=>entry(r.salary,"薪資待遇",v=>change("workHistory",i,"salary",v))},
  {label:"離職原因",view:r=>r.leaveReason,edit:(r,i)=>entry(r.leaveReason,"離職原因",v=>change("workHistory",i,"leaveReason",v))}
 ];
 const skill=(key:SkillGroup,span:number)=>{
  const label=SKILL_LABELS[key],selection=profile[key],other=selection.selected.includes("其他");
  return {...cell(label,selection.selected.map(choice=>choice==="其他"?"其他（"+selection.other+"）":choice).join("、"),undefined,false,span),
   editGroup:<div className="cy-hr-skill" role="group" aria-label={label}>
    <div className="cy-hr-skill-choices">{HR_PROFILE_OPTIONS[key].map(choice=><CheckField key={choice} label={choice} disabled={busy}
      checked={selection.selected.includes(choice)} onChange={event=>{
       const selected=event.target.checked?[...selection.selected,choice]:selection.selected.filter(item=>item!==choice);
       patchProfile({[key]:{selected,other:selected.includes("其他")?selection.other:""}});
      }}/>)}</div>
    {other?<input className="cy-sheet-input" aria-label={label+"其他說明"} placeholder="其他說明（必填）" maxLength={120} required disabled={busy}
      value={selection.other} onChange={e=>patchProfile({[key]:{...selection,other:e.target.value}})}/>:null}
   </div>};
 };
 return <div className="cy-hr-sheet cy-hr-profile">
  <RecordSheet label="員工資料單" editing={editing} rows={underSide(rows)} mobileColumns={2} side={{label:"相片",rowCount:SIDE_ROWS,content:portrait}}/>
  {!creating&&detail?<HrBankAccountPanel base={"/api/business/hr/employees/"+detail.id+"/bank-account"} lookupUrl="/api/business/hr/bank-directory" resetKey={detail.id} hr defaultName={detail.name}/>:null}
  <RecordRows title="學歷" editing={editing} busy={busy} rows={education} columns={educationColumns} grid={HISTORY_GRID} rowKey={(_,i)=>i}
   onInsert={i=>insert("education",i,{school:"",department:"",startMonth:"",endMonth:"",note:"",graduation:""})} onRemove={i=>remove("education",i)}/>
  <RecordRows title="工作經歷" editing={editing} busy={busy} rows={workHistory} columns={workColumns} grid={HISTORY_GRID} rowKey={(_,i)=>i}
   onInsert={i=>insert("workHistory",i,{company:"",jobTitle:"",startMonth:"",endMonth:"",salary:"",leaveReason:""})} onRemove={i=>remove("workHistory",i)}/>
  <section className="cy-sheet-rows" aria-label="專長資料">
    <div className="cy-sheet-rows-heading"><h3 className="cy-sheet-rows-title">專長</h3></div>
    <RecordSheet label="專長" editing={editing} mobileColumns={2} rows={[
      {columns:grid,cells:[cell("專長",profile.expertise,profileInput("expertise","專長",500),false,3),cell("證照",profile.certificates,profileInput("certificates","證照",500),false,3)]},
      {columns:grid,cells:[skill("licence",2),skill("vehicle",2),skill("language",2)]},
    ]}/>
  </section>
  {editing&&picking?<MemberPicker members={members} currentEmployeeId={detail?.id??null} selectedId={value.memberIdentityId} onClose={()=>setPicking(false)}
   onPick={member=>{patch(member?{memberIdentityId:member.employeeId,memberLabel:member.employeeNo+" "+member.name}:{memberIdentityId:null,memberLabel:""});setPicking(false)}}/>:null}
 </div>;
}

function MemberPicker({members,currentEmployeeId,selectedId,onPick,onClose}:{
 members:MemberOption[];currentEmployeeId:number|null;selectedId:string|null|undefined;onPick:(member:MemberOption|null)=>void;onClose:()=>void;
}){
 const [query,setQuery]=useState("");
 const q=query.toLowerCase().trim();
 const found=members.filter(row=>!q||(row.employeeNo+" "+row.name).toLowerCase().includes(q));
 /** Bound to another 人事資料: shown but not selectable. The employee being edited keeps its own account. */
 const takenBy=(row:MemberOption)=>row.boundEmployee&&row.boundEmployee.id!==currentEmployeeId?row.boundEmployee:null;
 const first=found.find(row=>!takenBy(row));
 return <Dialog open size="small" title="選擇綁定使用者" onClose={onClose}>
  <SearchInput autoFocus aria-label="搜尋使用者" placeholder="搜尋員工編號、姓名"
   value={query} onChange={setQuery} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();e.stopPropagation();if(q&&first)onPick(first);}}}/>
  <div className="cy-hr-member-list">
   <button type="button" className="cy-hr-member-row" onClick={()=>onPick(null)}><span className="cy-hr-member-name">不綁定</span></button>
   {found.map(row=>{
    const taken=takenBy(row),current=selectedId!==undefined?row.employeeId===selectedId:currentEmployeeId!==null&&row.boundEmployee?.id===currentEmployeeId;
    return <button type="button" key={row.employeeId} className="cy-hr-member-row" disabled={!!taken} aria-current={current||undefined} onClick={()=>onPick(row)}>
     <span className="cy-hr-member-name">{row.employeeNo} {row.name||"（未命名）"}</span>
     {taken?<span className="cy-hr-member-note">已綁定 {taken.employeeNo} {taken.name}</span>:current?<StatusChip tone="info">目前綁定</StatusChip>:null}
    </button>;
   })}
   {!found.length?<p className="cy-op-empty">沒有符合的使用者。</p>:null}
  </div>
 </Dialog>;
}
