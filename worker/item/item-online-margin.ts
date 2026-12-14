import {needsFeeCategory} from '../../shared/item-platform-fee-categories';
import type {ItemDetail,ItemWebPlatform} from '../../shared/item';
import {categoryFeeForActivity,type PlatformMarginRules,type PlatformFee,type MarginCoupon,type OnlinePlatformMargin,type CouponMarginEndpoint,type ContributionValue,type DeliveryMethod} from '../../shared/item-online-margin';
import {value,multiply,subtract,display,margin,itemNetCost,type Rational} from './item-margin-service';
const zero=()=>value('0');
const add=(a:Rational,b:Rational):Rational=>({numerator:a.numerator*b.denominator+b.numerator*a.denominator,denominator:a.denominator*b.denominator});
const cmp=(a:Rational,b:Rational)=>a.numerator*b.denominator-b.numerator*a.denominator;
const min=(a:Rational,b:Rational)=>cmp(a,b)<=0n?a:b;
const max=(a:Rational,b:Rational)=>cmp(a,b)>=0n?a:b;
const divide=(a:Rational,b:Rational):Rational=>({numerator:a.numerator*b.denominator,denominator:a.denominator*b.numerator});
export function couponRatio(coupon:MarginCoupon,orderAmount:string|null):Rational {
  // Last uncapped percentage coupon keeps its discount; capped/fixed coupons tend to zero.
  if(orderAmount==null)return coupon.method==='percent'&&coupon.cap==null?subtract(value('1'),multiply(value(coupon.value),1n,10n)):zero();
  const order=value(orderAmount);
  let discount=coupon.method==='fixed'?value(coupon.value):multiply(order,10n*value(coupon.value).denominator-value(coupon.value).numerator,10n*value(coupon.value).denominator);
  if(coupon.cap!=null)discount=min(discount,value(coupon.cap));
  return divide(min(discount,order),order);
}
const times=(a:Rational,b:Rational):Rational=>({numerator:a.numerator*b.numerator,denominator:a.denominator*b.denominator});
/**
 * 一件商品在某種出貨方式下要多扣的錢（V0.33.36）：抽成 %（對這件的成交價）＋這件分攤的運費。
 * 運費按金額比例攤：運費 × 單價 ÷ max(免運門檻, 訂單金額)。
 * - 訂單滿門檻（或沒有門檻）：整單運費由這張單的商品按金額分攤。
 * - 訂單未滿門檻：自己一張單時買家付運費；但跟別的商品湊單剛好滿門檻時店家要付，這件最多分攤「運費 × 單價 ÷ 門檻」，取這個最壞情況。
 * - 訂單金額無上限（理論上界）：分攤趨近 0。
 */
export function deliveryCost(method:DeliveryMethod,price:Rational,order:Rational|null):Rational {
  const percent=value(method.feePercent);
  let result=multiply(price,percent.numerator,percent.denominator*100n);
  const fee=value(method.shippingFee);
  if(fee.numerator===0n||order==null)return result;
  const threshold=method.freeThreshold==null?null:value(method.freeThreshold);
  const base=threshold==null||threshold.numerator===0n?order:max(threshold,order);
  if(base.numerator<=0n)return add(result,fee);
  return add(result,divide(times(fee,price),base));
}
function feeAmount(fee:PlatformFee,price:Rational):Rational {
  const v=value(fee.value);
  let result=fee.method==='fixed'?v:multiply(price,v.numerator,v.denominator*100n);
  if(fee.minimum!=null)result=max(result,value(fee.minimum));
  if(fee.maximum!=null)result=min(result,value(fee.maximum));
  return result;
}
export function onlineMargins(item:ItemDetail,platforms:readonly ItemWebPlatform[],rules:readonly PlatformMarginRules[]):OnlinePlatformMargin[] {
 const cost=itemNetCost(item);const byId=new Map(rules.map(r=>[r.platformId,r]));
 // 網路價留空或填 0 意思一樣：這個平台不比價（使用者 2026-12-13），不算毛利，畫面和留空一樣。
 return item.onlinePrices.filter(entry=>Number(entry.price)>0).map(entry=>{
  const rule=byId.get(entry.platformId)??null;
  const selected=item.platformFeeCategories?.find(c=>c.platformId===entry.platformId);
  const categoryFee=rule?.categoryFees?.find(c=>c.id===selected?.categoryId)??null;
  const missingCategory=needsFeeCategory(entry.platformId)&&categoryFee==null;
  const output:OnlinePlatformMargin={platformId:entry.platformId,name:platforms.find(p=>p.id===entry.platformId)?.name??String(entry.platformId),price:entry.price,configured:!!rule,rules:rule,categoryFee,status:missingCategory?'請先選擇品類':cost==null?'待補成本／稅別':rule==null?'費率待設定':null,basic:null,activity:null,shipping:null,basicShipping:null,basicTiers:[],tiers:[],couponOnlyBasic:null,couponOnly:null};
  if(!cost||!rule||missingCategory)return output;
  const methods=rule.deliveryMethods??[];
  // order＝這件所在訂單的總金額（未稅前、扣完折扣）；null＝理論上無上限的大單。只用來攤出貨方式的運費（V0.33.36）。
  const calculate=(price:Rational,fees:PlatformFee[],shipping:boolean,order:Rational|null=price):ContributionValue=>{
   let deductions=cost;
   for(const fee of fees)deductions=add(deductions,feeAmount(fee,price));
   if(shipping&&rule.shipping.enabled)deductions=add(deductions,value(rule.shipping.amount));
   const toValue=(d:Rational)=>{const result=margin(multiply(price,100n,105n),d);return {netSales:result.netSales,contributionAmount:result.grossProfit,contributionMarginPercent:result.grossMarginPercent,negative:result.negative}};
   if(!methods.length)return toValue(deductions);
   // 每種出貨方式各算一次；外層值取扣最多（毛利最低）的那種，保守。
   let worst:Rational|null=null;
   const byDelivery=methods.map(m=>{const d=add(deductions,deliveryCost(m,price,order));if(worst==null||cmp(d,worst)>0n)worst=d;return {name:m.name,...toValue(d)}});
   return {...toValue(worst!),byDelivery};
  };
  const price=value(entry.price),basicFees=[...rule.basicFees,...(categoryFee?[categoryFee]:[])],allFees=[...rule.basicFees,...(categoryFee?[categoryFeeForActivity(categoryFee)]:[]),...rule.activityFees];
  output.basic=calculate(price,basicFees,false);output.activity=calculate(price,allFees,false);
  output.shipping=rule.shipping.enabled?calculate(price,allFees,true):null;
  output.basicShipping=rule.shipping.enabled?calculate(price,basicFees,true):null;
  const thresholds=[...new Set(rule.coupons.map(c=>Number(c.threshold)))].sort((a,b)=>a-b);
  const tierResults=(fees:PlatformFee[],list:readonly {quantity:number;discount:string}[]=rule.tiers.length?rule.tiers:[{quantity:1,discount:'10'}])=>list.map(tier=>{
   const fold=value(tier.discount),tierPrice=multiply(price,fold.numerator,fold.denominator*10n);
   const candidates:{endpoint:CouponMarginEndpoint;ratio:Rational}[]=[];
   const endpoint=(coupon:string,orderAmount:string|null,ratio:Rational,theoretical:boolean)=>{
    const itemDiscount=multiply(tierPrice,ratio.numerator,ratio.denominator);
    const net=subtract(tierPrice,itemDiscount),own=multiply(net,BigInt(tier.quantity),1n);
    // 訂單金額：優惠券比較門檻（扣券前）與這幾件自己的金額取大；無上限＝null。
    const order=orderAmount==null?null:max(value(orderAmount),own);
    candidates.push({ratio,endpoint:{coupon,orderAmount,discountRatio:display(multiply(ratio,100n)),itemDiscount:display(itemDiscount),result:calculate(net,fees,true,order),theoretical}});
   };
   if(!rule.coupons.length)endpoint('無優惠券',null,zero(),false);
   const couponRanges:OnlinePlatformMargin["tiers"][number]["coupons"]=[];
   for(const coupon of rule.coupons){
    const next=thresholds.find(t=>t>Number(coupon.threshold));
    const begin=candidates.length;
    // 無門檻券 (0, user 2026-11-16): the smallest order is this one item, not a zero-amount order.
    const low=Number(coupon.threshold)===0?display(tierPrice):coupon.threshold;
    endpoint(coupon.name,low,couponRatio(coupon,low),false);
    const upper=next==null?null:Number(low)>next-1?low:String(next-1);
    endpoint(coupon.name,upper,couponRatio(coupon,upper),next==null&&!(coupon.method==='percent'&&coupon.cap==null));
    couponRanges.push({name:coupon.name,minimum:candidates[begin].endpoint,maximum:candidates[begin+1].endpoint});
   }
   // Nonnegative costs and capped/nonnegative fees make margin monotone with net proceeds.
   // Compare exact coupon ratios, not rounded display percentages or rounded money.
   let low=candidates[0],high=candidates[0];
   if(methods.length){
    // 有出貨方式時，運費分攤也隨訂單金額變，不能只比折讓占比：直接比毛利（最低＝最壞出貨方式；最高＝最好出貨方式）。
    const best=(c:typeof low)=>Math.max(...(c.endpoint.result.byDelivery??[c.endpoint.result]).map(v=>Number(v.contributionAmount)));
    for(const candidate of candidates){if(Number(candidate.endpoint.result.contributionAmount)<Number(low.endpoint.result.contributionAmount))low=candidate;if(best(candidate)>best(high))high=candidate;}
   }else for(const candidate of candidates){if(cmp(candidate.ratio,low.ratio)>0n)low=candidate;if(cmp(candidate.ratio,high.ratio)<0n)high=candidate;}
   return {...tier,tierOnly:calculate(tierPrice,fees,true,multiply(tierPrice,BigInt(tier.quantity),1n)),minimum:low.endpoint,maximum:high.endpoint,coupons:couponRanges};
  });
  output.basicTiers=tierResults(basicFees);output.tiers=tierResults(allFees);
  const couponOnly=rule.tiers.length>0&&rule.coupons.length>0;
  output.couponOnlyBasic=couponOnly?tierResults(basicFees,[{quantity:1,discount:'10'}])[0]:null;output.couponOnly=couponOnly?tierResults(allFees,[{quantity:1,discount:'10'}])[0]:null;
  return output;
 });
}
