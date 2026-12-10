import {useEffect,useRef,useState} from "react";
import {apiRequest} from "../../api/client";
import {formatDate} from "../../ui/foundation/format";
import {FeedbackBanner} from "../../ui/feedback/FeedbackProvider";
import {resizeToJpeg} from "../../ui/forms/photo-upload";
import {HR_PROFILE_FILE_LIMITS,type HrProfileFile,type HrProfileFileKind} from "../../../shared/hr-employee-profile";

export const HR_FILE_LABELS = {portrait:"相片","personnel-form":"人事資料表"} as const;
export const HR_FILE_KINDS = ["portrait","personnel-form"] as const;
export interface PendingHrFile { name:string; jpeg:Blob }
export type PendingHrFiles = Partial<Record<HrProfileFileKind,PendingHrFile>>;
const endpoint = (employeeId:number, kind:HrProfileFileKind) => "/api/business/hr/employees/"+employeeId+"/files/"+kind;

export function saveHrFile(employeeId:number,kind:HrProfileFileKind,file:PendingHrFile,previous?:HrProfileFile) {
  return apiRequest<HrProfileFile>(endpoint(employeeId,kind),{method:"POST",body:file.jpeg,headers:{
    "content-type":"image/jpeg","x-file-name":encodeURIComponent(file.name),"x-previous-file":previous?.id??"",
  }});
}

/** The same prepared file is used for the local preview and the later employee save. */
export function HrProfileFileField({kind,employeeId,current,pending,editing,busy,onPick,onPreparing}:{
  kind:HrProfileFileKind;employeeId?:number;current?:HrProfileFile;pending?:PendingHrFile;
  editing:boolean;busy:boolean;onPick:(file:PendingHrFile|undefined)=>void;onPreparing:(preparing:boolean)=>void;
}) {
  const fileInput=useRef<HTMLInputElement>(null);
  const [localUrl,setLocalUrl]=useState("");
  const [preview,setPreview]=useState(false);
  const [preparing,setPreparing]=useState(false);
  const [error,setError]=useState("");
  const label=HR_FILE_LABELS[kind];
  const storedUrl=employeeId&&current?endpoint(employeeId,kind)+"/"+current.id:"";
  const imageUrl=pending?localUrl:storedUrl;
  const portrait=kind==="portrait";
  useEffect(()=>{
    if(!pending){setLocalUrl("");return;}
    const url=URL.createObjectURL(pending.jpeg);
    setLocalUrl(url);
    return ()=>URL.revokeObjectURL(url);
  },[pending]);
  useEffect(()=>{setError("");},[imageUrl]);
  async function pick(file:File) {
    setError("");
    if(!/\.(?:jpe?g|png)$/i.test(file.name)&&!["image/jpeg","image/png"].includes(file.type)){
      setError("請選擇 JPG 或 PNG 圖檔");return;
    }
    if(file.size>25*1024*1024){setError("原始圖檔不可超過 25 MB");return;}
    setPreparing(true);onPreparing(true);
    try {
      const limits=HR_PROFILE_FILE_LIMITS[kind];
      const jpeg=await resizeToJpeg(file,{maxSide:limits.side,quality:portrait ? .85 : .92});
      if(jpeg.size>limits.bytes)throw Error("圖檔太大，請縮小後再選擇");
      onPick({name:file.name,jpeg});
    } catch(cause) {setError(cause instanceof Error?cause.message:"無法處理圖檔");}
    finally {setPreparing(false);onPreparing(false);}
  }
  const actions=<div className="cy-hr-file-actions">
    {!portrait&&imageUrl?<button type="button" className="cy-op-button compact" aria-expanded={preview} onClick={()=>setPreview(open=>!open)}>{preview?"收起預覽":"預覽"}</button>:null}
    {!portrait&&storedUrl&&!pending?<a className="cy-op-button compact" href={storedUrl} download={current?.name}>下載</a>:null}
    {editing?<>
      <button type="button" className="cy-op-button compact" disabled={busy||preparing} onClick={()=>fileInput.current?.click()}>{preparing?"處理中":portrait?(current||pending?"換相片":"上傳相片"):(current||pending?"換檔":"上傳")}</button>
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" hidden disabled={busy||preparing} aria-label={"選擇"+label} onChange={event=>{
        const file=event.currentTarget.files?.[0];event.currentTarget.value="";if(file)void pick(file);
      }}/>
      {pending?<button type="button" className="cy-op-button compact" disabled={busy||preparing} onClick={()=>onPick(undefined)}>清除選擇</button>:null}
    </>:null}
  </div>;
  return <div className={portrait?"cy-hr-portrait":"cy-hr-scan"}>
    {portrait?<div className="cy-hr-portrait-image">{imageUrl&&!error?<img src={imageUrl} alt="員工相片" onError={()=>setError("相片無法載入")}/>:<span>—</span>}</div>:null}
    <div className="cy-hr-file-bar">
      {!portrait?<div>{pending?<><strong>{pending.name}</strong> <small>待儲存</small></>:current?<><strong>{current.name}</strong> <small>{formatDate(current.uploadedAt)} 上傳</small></>:"—"}</div>:pending?<small>待儲存</small>:null}
      {actions}
    </div>
    {error?<FeedbackBanner tone="danger" message={error}/>:null}
    {!portrait&&preview&&imageUrl?<img className="cy-hr-scan-image" src={imageUrl} alt="人事資料表掃描圖" onError={()=>setError("掃描圖無法載入")}/>:null}
  </div>;
}
