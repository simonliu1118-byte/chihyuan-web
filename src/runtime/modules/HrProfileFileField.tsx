import {useEffect,useRef,useState} from "react";
import {apiRequest} from "../../api/client";
import {formatDate} from "../../ui/foundation/format";
import {Dialog} from "../../ui/overlays/Dialog";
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
export function HrProfileFileField({kind,employeeId,current,pending,canUpload,busy,onPick,onPreparing}:{
  kind:HrProfileFileKind;employeeId?:number;current?:HrProfileFile;pending?:PendingHrFile;
  canUpload:boolean;busy:boolean;onPick:(file:PendingHrFile|undefined)=>void|Promise<void>;onPreparing:(preparing:boolean)=>void;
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
      await onPick({name:file.name,jpeg});
    } catch(cause) {setError(cause instanceof Error?cause.message:"無法處理圖檔");}
    finally {setPreparing(false);onPreparing(false);}
  }
  const actions=<div className="cy-hr-file-actions">
    {/* 人事資料表 is one button (user 2026-12-10): it opens the preview, and 更換 lives in that dialog. */}
    {!portrait&&imageUrl?<button type="button" className="cy-op-button" aria-haspopup="dialog" onClick={()=>setPreview(true)}>人事資料表</button>:null}
    {canUpload?<>
      {portrait||!imageUrl?<button type="button" className={"cy-op-button"+(portrait?" compact":"")} disabled={busy||preparing} onClick={()=>fileInput.current?.click()}>{preparing?"處理中":portrait?(current||pending?"換相片":"上傳相片"):"上傳人事資料表"}</button>:null}
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" hidden disabled={busy||preparing} aria-label={"選擇"+label} onChange={event=>{
        const file=event.currentTarget.files?.[0];event.currentTarget.value="";if(file)void pick(file);
      }}/>
      {pending?<button type="button" className="cy-op-button compact" disabled={busy||preparing} onClick={()=>onPick(undefined)}>清除選擇</button>:null}
    </>:null}
  </div>;
  if(portrait)return <div className="cy-hr-portrait">
    <div className="cy-hr-portrait-image">{imageUrl&&!error?<img src={imageUrl} alt="員工相片" onError={()=>setError("相片無法載入")}/>:<span>—</span>}</div>
    {pending?<small>待儲存</small>:null}
    {actions}
    {error?<FeedbackBanner tone="danger" message={error}/>:null}
  </div>;
  return <div className="cy-hr-scan-actions">
    {actions}{pending?<small role="status">待儲存</small>:null}
    {error&&!preview?<FeedbackBanner tone="danger" message={error}/>:null}
    {preview&&imageUrl?<Dialog open size="medium" title="人事資料表" onClose={()=>setPreview(false)} showCloseButton={false}
      footer={<div className="cy-dialog-action-row">
        {canUpload?<button type="button" className="cy-op-button" disabled={busy||preparing} onClick={()=>{setPreview(false);fileInput.current?.click();}}>更換</button>:null}
        {storedUrl&&!pending?<a className="cy-op-button" href={storedUrl} download={current?.name}>下載</a>:null}
        <button type="button" className="cy-op-button" onClick={()=>setPreview(false)}>關閉</button>
      </div>}>
      <div className="cy-hr-scan-meta"><strong>{pending?.name??current?.name}</strong>{current&&!pending?<small>{formatDate(current.uploadedAt)} 上傳</small>:null}</div>
      {error?<FeedbackBanner tone="danger" message={error}/>:<img className="cy-hr-scan-image" src={imageUrl} alt="人事資料表掃描圖" onError={()=>setError("掃描圖無法載入")}/>}
    </Dialog>:null}
  </div>;
}
