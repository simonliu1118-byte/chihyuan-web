export interface SalaryItemLike {name:string;is_active:number;kind?:'allowance'|'bonus'}
const collator=new Intl.Collator('zh-TW-u-co-stroke',{numeric:true,sensitivity:'base'});
/** 名稱開頭：數字（0）→ 英文（1）→ 中文及其他（2）；同組內數字依數值、英文不分大小寫、中文依筆畫。 */
const rank=(name:string)=>/^[0-9]/.test(name)?0:/^[A-Za-z]/.test(name)?1:2;
/** 薪資項目排序：啟用在前 → 津貼在前、獎金在後 → 名稱依中文筆畫。設定清單與各下拉選單共用，項次跟著顯示順序。 */
export function compareSalaryItems(a:SalaryItemLike,b:SalaryItemLike):number{
 if(a.is_active!==b.is_active)return b.is_active-a.is_active;
 const ka=a.kind==='bonus'?1:0,kb=b.kind==='bonus'?1:0;
 if(ka!==kb)return ka-kb;
 const ra=rank(a.name),rb=rank(b.name);
 return ra!==rb?ra-rb:collator.compare(a.name,b.name);
}
export const sortSalaryItems=<T extends SalaryItemLike>(items:readonly T[]):T[]=>[...items].sort(compareSalaryItems);
