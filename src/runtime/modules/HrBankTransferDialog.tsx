import {useEffect,useState} from "react";
import {Dialog} from "../../ui/overlays/Dialog";
import {BANK_TRANSFER_REVEAL_SECONDS,type BankTransferRow} from "../../../shared/hr-bank";
import "./hr-bank-account.css";

const money=(v:number)=>"$"+(v||0).toLocaleString("zh-TW");
const pair=(code:string,name:string)=>code+" "+name;

/**
 * 薪資匯款資料 (V0.33.31): the confirmed, not yet paid payroll of one month with each person's bank account in full.
 * The server audits every load; the table closes by itself after BANK_TRANSFER_REVEAL_SECONDS and drops the data from memory.
 */
export function HrBankTransferDialog({month,rows,onClose}:{month:string;rows:BankTransferRow[];onClose:()=>void}){
 const [left,setLeft]=useState(BANK_TRANSFER_REVEAL_SECONDS);
 useEffect(()=>{
  const end=Date.now()+BANK_TRANSFER_REVEAL_SECONDS*1000;
  const timer=window.setInterval(()=>{const rest=Math.ceil((end-Date.now())/1000);if(rest<=0){window.clearInterval(timer);onClose()}else setLeft(rest)},1000);
  return()=>window.clearInterval(timer);
 },[]);
 const minutes=Math.floor(left/60),seconds=String(left%60).padStart(2,"0");
 return <Dialog open size="xlarge" title={month.replace("-"," 年 ")+" 月匯款資料"} description={"已確認、尚未發放的薪資；"+minutes+":"+seconds+" 後自動隱藏。"} showCloseButton={false} onClose={onClose}
  footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button primary" onClick={onClose}>關閉</button></div>}>
  <div className="cy-op-table-wrap">
   <table className="cy-op-table cy-bank-table"><thead><tr><th>員工</th><th>銀行</th><th>分行</th><th>帳號</th><th>戶名</th><th className="num">實發金額</th></tr></thead>
    <tbody>{rows.map(r=><tr key={r.employeeId}>
     <td data-label="員工" data-priority="title">{r.employeeNo} {r.name}{r.changed?<> <span className="cy-bank-changed">本月帳戶已變更</span></>:null}</td>
     {r.account?<>
      <td data-label="銀行">{pair(r.account.bankCode,r.account.bankName)}</td>
      <td data-label="分行">{pair(r.account.branchCode,r.account.branchName)}</td>
      <td data-label="帳號">{r.account.accountNo}</td>
      <td data-label="戶名">{r.account.accountName}</td>
     </>:<td data-label="帳戶" colSpan={4}>未設定帳戶</td>}
     <td data-label="實發金額" className="num">{money(r.net)}</td>
    </tr>)}</tbody></table>
  </div>
 </Dialog>;
}
