/** 搜尋等待時間的驗證頁（search-wait-check.mjs 用）：只有一個共用搜尋框，記下每次送出的時間與內容。 */
import {useState} from "react";
import {createRoot} from "react-dom/client";
import {SearchInput} from "../../src/ui/forms/SearchInput";
const log:{text:string;at:number}[]=[];
Object.assign(window,{sentLog:log});
function Page(){const [q,setQ]=useState("");
 return <><SearchInput wait aria-label="搜尋" value={q} onChange={v=>{log.push({text:v,at:performance.now()});setQ(v)}}/><button type="button" onClick={()=>setQ("")}>重設</button><output>{q}</output></>}
createRoot(document.getElementById("root")!).render(<Page/>);
