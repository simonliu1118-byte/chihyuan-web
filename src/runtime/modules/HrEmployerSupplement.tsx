import {CompactTable} from "../../ui/data/CompactTable";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {useEffect,useState} from 'react';
import {apiRequest} from '../../api/client';
import {useLatestRequest} from '../../ui/foundation/useLatestRequest';
import {DataViewToolbar} from '../../ui/data/DataViewToolbar';
import {MonthPicker} from '../../ui/forms/MonthPicker';
import {taipeiToday} from '../../../shared/erp-query-history';
interface Result {units:string[];statement:null|{month:string;unit:string;income:number;basis:number;rate:number|null;premium:number|null;issues:string[];payments:{id:number;employeeNo:string;name:string;income:number}[];insured:{employeeNo:string;name:string;profileId:number;basis:number}[]}}
/** 公司補充保費（獨立子頁）：以給付月選擇，計算與清冊邏輯不變。 */
export function HrEmployerSupplement({initialMonth,refreshToken=0}:{initialMonth?:string;refreshToken?:number}){
 const compact=useCompactLayout();
 const [month,setMonth]=useState(initialMonth??taipeiToday().slice(0,7));
 const [search,setSearch]=useState('');
 const [unit,setUnit]=useState(''),[result,setResult]=useState<Result|null>(null),[error,setError]=useState(''),[expanded,setExpanded]=useState(false);const request=useLatestRequest(month+'|'+unit);
 async function load(){const t=request.begin();try{const r=await apiRequest<Result>('/api/business/hr/payroll/employer-supplement?month='+month+'&unit='+encodeURIComponent(unit));if(t.current()){setResult(r);setError('');}}catch(e){if(t.current()){setResult(null);setError(e instanceof Error?e.message:'讀取公司補充保費失敗');}}}
 useEffect(()=>{void load();},[month,unit,refreshToken]);const s=result?.statement;
 const match=(p:{employeeNo:string;name:string})=>(p.employeeNo+' '+p.name).includes(search.trim()),payments=(s?.payments??[]).filter(match),insured=(s?.insured??[]).filter(match);
 return <section className="cy-op-panel"><h3>公司補充保費（給付月）</h3>
  <DataViewToolbar beforeSearch={<MonthPicker label="給付月" value={month} onChange={setMonth}/>} searchValue={search} onSearchChange={setSearch} searchLabel="搜尋補充保費來源員工" resultSummary={month+'給付月'} filters={<select aria-label="公司投保單位" className="cy-op-input" value={unit} onChange={e=>setUnit(e.target.value)}><option value="">請選擇投保單位</option>{result?.units.map(u=><option key={u} value={u}>{u}</option>)}</select>} actions={<button type="button" className="cy-op-button" onClick={()=>void load()}>更新清冊</button>}/>
  {error?<p role="alert" className="cy-op-notice danger">{error}</p>:null}
  {!s&&!error?<p className="cy-op-empty">{unit?'讀取中…':'請先選擇投保單位，再查看本月的公司補充保費。'}</p>:null}
  {s?<>{compact?<CompactTable label="公司補充保費試算" columns={[{key:"name",label:"項目"},{key:"value",label:"數值",width:130,align:"right"}]}
    rows={[["薪資所得總額",s.income.toLocaleString('zh-TW')],["受僱者投保總額",s.basis.toLocaleString('zh-TW')],["費率",(s.rate??'待確認')+"%"],["公司補充保費",<strong key="v">{s.issues.length?'待確認':s.premium?.toLocaleString('zh-TW')}</strong>]].map(([name,value],i)=>({key:i,label:String(name),cells:{name,value}}))}/>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt"><thead><tr><th>薪資所得總額</th><th>受僱者投保總額</th><th>費率</th><th>公司補充保費</th></tr></thead><tbody><tr><td data-label="薪資所得總額">{s.income.toLocaleString('zh-TW')}</td><td data-label="受僱者投保總額">{s.basis.toLocaleString('zh-TW')}</td><td data-label="費率">{s.rate??'待確認'}%</td><td data-label="公司補充保費"><strong>{s.issues.length?'待確認':s.premium?.toLocaleString('zh-TW')}</strong></td></tr></tbody></table></div>}
   {s.issues.map((v,i)=><p key={i} role="alert" className="cy-op-notice danger">{v}</p>)}<button type="button" className="cy-op-button" aria-expanded={expanded} onClick={()=>setExpanded(x=>!x)}>{expanded?'收合':'展開'}來源明細</button>
   {expanded?<>{compact?<CompactTable label="發薪來源" columns={[{key:"id",label:"快照",width:64},{key:"name",label:"員工"},{key:"sum",label:"計費所得",width:90,align:"right"}]} rows={payments.map(p=>({key:p.id,label:p.name,cells:{id:p.id,name:p.employeeNo+" "+p.name,sum:p.income.toLocaleString("zh-TW")}}))}/>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt"><thead><tr><th>發薪快照</th><th>員工</th><th>計費所得</th></tr></thead><tbody>{payments.map(p=><tr key={p.id}><td data-label="發薪快照">{p.id}</td><td data-label="員工">{p.employeeNo} {p.name}</td><td data-label="計費所得">{p.income}</td></tr>)}</tbody></table></div>}{compact?<CompactTable label="投保來源" columns={[{key:"name",label:"員工"},{key:"id",label:"設定版本",width:72},{key:"sum",label:"投保金額",width:90,align:"right"}]} rows={insured.map(p=>({key:p.profileId,label:p.name,cells:{name:p.employeeNo+" "+p.name,id:p.profileId,sum:p.basis.toLocaleString("zh-TW")}}))}/>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt"><thead><tr><th>員工</th><th>投保設定版本</th><th>投保金額</th></tr></thead><tbody>{insured.map(p=><tr key={p.profileId}><td data-label="員工">{p.employeeNo} {p.name}</td><td data-label="投保設定版本">{p.profileId}</td><td data-label="投保金額" className="cy-nowrap">{p.basis}</td></tr>)}</tbody></table></div>}</>:null}</>:null}
 </section>;
}
