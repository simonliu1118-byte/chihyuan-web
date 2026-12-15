import {useEffect,useRef,useState} from "react";
import {OFFICIAL_DOWNLOAD_POLL_MAX_MS,OFFICIAL_UPDATE_POLL_MS} from "../../../shared/hr-official-updates";

/** What the POST of a 立即更新 pane answers: the update itself runs in the background on the server. */
export interface OfficialRunStart{started:boolean;running:boolean;message:string;startedAt:string}
/** HH:mm in Taiwan time. */
export const taipeiTime=(iso:string)=>new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Taipei",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(iso));
/** The latest of several ISO timestamps (null when none). */
export const latestTime=(values:Array<string|null|undefined>)=>values.reduce<string|null>((a,v)=>v&&(!a||v>a)?v:a,null);
/**
 * Background 立即更新 for one pane. `serverRunning` comes from the pane's status (a live lease on the server), so
 * leaving the pane and coming back still shows 更新中… while it runs. While running it polls `reload` every few seconds;
 * when the server is idle again (and has checked at/after our start) it calls `onDone` so the pane can refresh and report.
 * Nothing here cancels the update: unmounting only stops the polling.
 */
export function useOfficialUpdateRun({serverRunning,backgroundActive=false,latestCheck,reload,onDone}:{serverRunning:boolean;/** A company-PC download is queued/running: keep polling (without the 更新中 button state) for up to 5 minutes. */backgroundActive?:boolean;latestCheck:string|null;reload:()=>Promise<unknown>;onDone:(startedAt:string)=>void}){
 const [awaiting,setAwaiting]=useState<string|null>(null),polls=useRef(0);
 const reloadRef=useRef(reload),doneRef=useRef(onDone);reloadRef.current=reload;doneRef.current=onDone;
 const running=serverRunning||awaiting!==null;
 const [expired,setExpired]=useState(false);
 useEffect(()=>{
  setExpired(false);
  if(!backgroundActive)return;
  const cap=setTimeout(()=>setExpired(true),OFFICIAL_DOWNLOAD_POLL_MAX_MS);
  return()=>clearTimeout(cap);
 },[backgroundActive]);
 const polling=running||(backgroundActive&&!expired);
 useEffect(()=>{
  if(!polling)return;
  const timer=setInterval(()=>{polls.current+=1;void Promise.resolve(reloadRef.current()).catch(()=>{})},OFFICIAL_UPDATE_POLL_MS);
  return()=>clearInterval(timer);
 },[polling]);
 useEffect(()=>{
  // Done once idle and the server checked at/after our start (a few polls without that also ends it, so it never spins forever).
  if(awaiting===null||serverRunning)return;
  if((latestCheck!==null&&latestCheck>=awaiting)||polls.current>=3){const startedAt=awaiting;setAwaiting(null);doneRef.current(startedAt)}
 },[awaiting,serverRunning,latestCheck]);
 /** Call with the POST answer; a refused start (already running) just keeps polling. */
 function begin(start:OfficialRunStart){polls.current=0;setAwaiting(start.startedAt)}
 return {running,begin};
}
