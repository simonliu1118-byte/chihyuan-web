import {CompactTable} from "../../ui/data/CompactTable";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {RowActions,rowActionsWidth} from "../../ui/actions/RowActions";
import {Field} from "../../ui/forms/Field";
import {Dialog} from "../../ui/overlays/Dialog";
import {apiRequest} from "../../api/client";
import {formatDateTime} from "../../ui/foundation/format";
import {signalHubUpdated} from "../api/home-hub-client";
import {describeLegalChange,LEGAL_PROPOSAL_ROOT,type LegalProposal} from "../../../shared/hr-legal-proposals";
import {SettingsEditor,SettingsTable} from "./HrSettingsPane";

const lawCell=(p:LegalProposal)=>p.lawName?(p.lawUrl?<a href={p.lawUrl} target="_blank" rel="noreferrer">{p.lawName}</a>:p.lawName):p.title;
const contentCell=(p:LegalProposal)=><>
 <strong>{p.title}</strong>
 {p.invalid?<div>提案內容無法辨識，請退回並請 AI 重新提案</div>:p.changes.map((c,i)=><div key={i}>{describeLegalChange(c)}</div>)}
 <div>{p.summary}</div></>;
const byWhen=(by:string|null,at:string|null)=><>{by??"—"}<br/>{at?formatDateTime(at):""}</>;

/** 更新提案: AI proposes, a person only confirms (applies the change on the server) or rejects with a reason. */
export function LegalProposalsSection({onChanged}:{onChanged?:()=>void}){
 const [rows,setRows]=useState<LegalProposal[]>([]),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [showDone,setShowDone]=useState(false),[rejecting,setRejecting]=useState<LegalProposal|null>(null),[reason,setReason]=useState(""),[dialogError,setDialogError]=useState("");
 const writing=useRef(false);
 const compact=useCompactLayout();
 async function load(){setRows(await apiRequest<LegalProposal[]>(LEGAL_PROPOSAL_ROOT));setLoaded(true)}
 useEffect(()=>{void load().catch(e=>setError(e instanceof Error?e.message:"讀取失敗"))},[]);
 async function decide(p:LegalProposal,path:"confirm"|"reject",json:object,fail:(m:string)=>void){
  if(writing.current)return false;writing.current=true;setBusy(true);setError("");setNotice("");
  try{await apiRequest(LEGAL_PROPOSAL_ROOT+"/"+p.id+"/"+path,{method:"POST",json});setNotice(path==="confirm"?"已套用「"+p.title+"」":"已退回「"+p.title+"」");signalHubUpdated();onChanged?.();return true}
  catch(e){fail(e instanceof Error?e.message:"處理失敗");return false}
  finally{writing.current=false;setBusy(false);await load().catch(()=>{})}
 }
 async function submitReject(e:FormEvent){e.preventDefault();if(!rejecting||!reason.trim())return;setDialogError("");
  if(await decide(rejecting,"reject",{note:reason.trim()},setDialogError)){setRejecting(null);setReason("")}}
 const pending=rows.filter(r=>r.status==="pending"),done=rows.filter(r=>r.status!=="pending"),empty=loaded&&!pending.length;
 const proposalActions=(p:LegalProposal)=><RowActions>
     <IconButton variant="table" icon={Icons.check} label={"確認套用 "+p.title} disabled={busy||p.invalid} onClick={()=>void decide(p,"confirm",{},setError)}/>
     <IconButton variant="table" icon={Icons.close} label={"退回 "+p.title} disabled={busy} onClick={()=>{setReason("");setDialogError("");setRejecting(p)}}/>
    </RowActions>;
 return <section className="cy-hrs-section" aria-label="更新提案">
  {empty?<div className="cy-hrs-section-empty"><h4>更新提案</h4><p>沒有待確認的更新提案</p></div>:<h4>更新提案</h4>}
  {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}
  {notice?<p role="status" className="cy-notice">{notice}</p>:null}
  {empty?null:compact?<CompactTable label="待確認的更新提案" columns={[{key:"law",label:"法規",width:110},{key:"content",label:"提案內容"}]}
   rows={pending.map(p=>({key:p.id,label:p.title,cells:{law:lawCell(p),content:contentCell(p)},actions:<><span className="cy-ct-note">{byWhen(p.proposedBy,p.proposedAt)}</span>{proposalActions(p)}</>,details:[{label:"依據",wide:true,value:p.legalSource}]}))}/>
        :<SettingsTable stacked label="待確認的更新提案" columns={<><col/><col/><col/><col/><col style={{width:rowActionsWidth(2)}}/></>}
   head={<><th>法規</th><th>提案內容</th><th>依據</th><th>提案者／時間</th><th className="is-center">操作</th></>}>
   {pending.map(p=><tr key={p.id}>
    <td data-label="法規" data-priority="title">{lawCell(p)}</td><td data-label="提案內容">{contentCell(p)}</td><td data-label="依據">{p.legalSource}</td>
    <td className="cy-hrs-time" data-label="提案者／時間">{byWhen(p.proposedBy,p.proposedAt)}</td>
    <td data-label="操作">{proposalActions(p)}</td></tr>)}
  </SettingsTable>}
  {done.length?<p><button type="button" className="cy-op-button compact" aria-expanded={showDone} onClick={()=>setShowDone(v=>!v)}>{showDone?"隱藏已處理":"顯示已處理"}（{done.length}）</button></p>:null}
  {showDone&&done.length?compact?<CompactTable label="已處理的更新提案" columns={[{key:"law",label:"法規",width:110},{key:"content",label:"提案內容"},{key:"result",label:"結果",width:64}]}
   rows={done.map(p=>({key:p.id,label:p.title,cells:{law:lawCell(p),content:contentCell(p),result:p.status==="applied"?"已套用":"已退回"},details:[{label:"說明",wide:true,value:p.decisionNote},{label:"處理者",wide:true,value:byWhen(p.decidedByName??(p.decidedBy==null?null:"成員 "+p.decidedBy),p.decidedAt)}]}))}/>
        :<SettingsTable stacked label="已處理的更新提案" columns={<><col/><col/><col/><col/></>} head={<><th>法規</th><th>提案內容</th><th>結果</th><th>處理者／時間</th></>}>
   {done.map(p=><tr key={p.id}><td data-label="法規" data-priority="title">{lawCell(p)}</td><td data-label="提案內容">{contentCell(p)}</td>
    <td data-label="結果">{p.status==="applied"?"已套用":"已退回"}{p.decisionNote?<div>{p.decisionNote}</div>:null}</td>
    <td className="cy-hrs-time" data-label="處理者／時間">{byWhen(p.decidedByName??(p.decidedBy==null?null:"成員 "+p.decidedBy),p.decidedAt)}</td></tr>)}
  </SettingsTable>:null}
  {rejecting?<SettingsEditor title="退回更新提案" size="small" busy={busy} error={dialogError} submitLabel="退回提案" onClose={()=>setRejecting(null)} onSubmit={e=>void submitReject(e)}>
   <Field label="退回原因" required size="l"><input className="cy-op-input" autoFocus maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></Field>
  </SettingsEditor>:null}
 </section>;
}

/** For holders of 「人事－法規更新確認」 who have no other HR access: opened from the bell line. */
export function LegalProposalsDialog({onClose}:{onClose:()=>void}){
 return <Dialog open title="人事法規更新確認" size="large" onClose={onClose}><LegalProposalsSection/></Dialog>;
}
