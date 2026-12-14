// Fee-adjusted contribution is distinct from the merchandise gross-profit metric.
export interface ContributionValue {netSales:string;contributionAmount:string;contributionMarginPercent:string|null;negative:boolean;/** 平台設了出貨方式時（V0.33.36）：每種出貨方式各自的毛利；外層的值＝其中最低的那個。沒設出貨方式就不會有這欄。 */byDelivery?:DeliveryMargin[]}
/** 一種出貨方式算出的毛利（V0.33.36）。 */
export interface DeliveryMargin {name:string;netSales:string;contributionAmount:string;contributionMarginPercent:string|null;negative:boolean}
/**
 * 出貨方式（V0.33.36）：同一平台有幾種出貨方式、各自另收抽成或運費時用，例如 momo 店+ 免運計畫
 * 「超商取貨：每筆抽 6%、店家付 $45；宅配：滿 $490 店家付 $65」。
 * feePercent＝這種出貨方式另抽的 %（對成交價）；shippingFee＝店家每單付的運費；
 * freeThreshold＝滿多少元店家才付運費（留空＝每單都付）。
 * 運費按金額比例攤到每件：每件分攤＝運費 × 單價 ÷ max(免運門檻, 訂單金額)。
 * 訂單未滿門檻時，買家自付運費；但可能跟其他商品湊單剛好滿門檻，所以按「剛好湊滿」最壞情況攤（見交接文件）。
 */
export interface DeliveryMethod {name:string;feePercent:string;shippingFee:string;freeThreshold:string|null}
export interface PlatformFee {name:string;method:'percent'|'fixed';value:string;minimum:string|null;maximum:string|null}
/** 品類費率。value＝平時（非檔期）費率，進「扣基本」；activityValue＝活動時（檔期）費率，選填，只取代「扣基本＋活動」那一側的品類費率；留空＝兩側都用 value（V0.33.35）。 */
export interface PlatformCategoryFee extends PlatformFee {id:string;activityValue?:string|null}
/** 活動時要用的品類費率：有 activityValue 就換成它，其他（計算方式、最低／最高收費）不變。 */
export const categoryFeeForActivity=(fee:PlatformCategoryFee):PlatformCategoryFee=>fee.activityValue!=null&&fee.activityValue!==''?{...fee,value:fee.activityValue}:fee;
export interface QuantityDiscount {quantity:number;discount:string}
export interface MarginCoupon {name:string;method:'percent'|'fixed';value:string;threshold:string;cap:string|null}
export interface PlatformMarginRules {platformId:number;revision:number;basicFees:PlatformFee[];categoryFees?:PlatformCategoryFee[];activityFees:PlatformFee[];shipping:{enabled:boolean;carrier:string;amount:string};/** V0.33.36；舊資料沒有這欄＝沒有出貨方式。 */deliveryMethods?:DeliveryMethod[];tiers:QuantityDiscount[];coupons:MarginCoupon[]}
export interface CouponMarginEndpoint {coupon:string;orderAmount:string|null;discountRatio:string;itemDiscount:string;result:ContributionValue;theoretical:boolean}
export interface OnlineTierMargin {quantity:number;discount:string;/** Tier discount alone, no coupon (shipping included when enabled). */tierOnly:ContributionValue;minimum:CouponMarginEndpoint|null;maximum:CouponMarginEndpoint|null;coupons:{name:string;minimum:CouponMarginEndpoint;maximum:CouponMarginEndpoint}[]}
export interface OnlinePlatformMargin {platformId:number;name:string;price:string;configured:boolean;rules:PlatformMarginRules|null;status:string|null;categoryFee:PlatformCategoryFee|null;basic:ContributionValue|null;activity:ContributionValue|null;shipping:ContributionValue|null;basicShipping:ContributionValue|null;basicTiers:OnlineTierMargin[];tiers:OnlineTierMargin[];/** Quantity-1 coupon-only entry; present only when tiers AND coupons exist (otherwise tiers[0] already is it). */couponOnlyBasic?:OnlineTierMargin|null;couponOnly?:OnlineTierMargin|null}
export const emptyPlatformMarginRules=(platformId:number):PlatformMarginRules=>({platformId,revision:0,basicFees:[],categoryFees:[],activityFees:[],shipping:{enabled:false,carrier:'',amount:'0'},deliveryMethods:[],tiers:[],coupons:[]});
/** 這項費用在這個售價下相當於幾 %（含最低／最高收費）；用來顯示基本／活動合計。 */
export function effectiveFeePercent(fee:PlatformFee,price:number):number{
 if(!(price>0))return fee.method==='percent'?Number(fee.value):0;
 let amount=fee.method==='fixed'?Number(fee.value):price*Number(fee.value)/100;
 if(fee.minimum!=null)amount=Math.max(amount,Number(fee.minimum));
 if(fee.maximum!=null)amount=Math.min(amount,Number(fee.maximum));
 return amount/price*100;
}
