// Fee-adjusted contribution is distinct from the merchandise gross-profit metric.
export interface ContributionValue {netSales:string;contributionAmount:string;contributionMarginPercent:string|null;negative:boolean}
export interface PlatformFee {name:string;method:'percent'|'fixed';value:string;minimum:string|null;maximum:string|null}
/** 品類費率。value＝平時（非檔期）費率，進「扣基本」；activityValue＝活動時（檔期）費率，選填，只取代「扣基本＋活動」那一側的品類費率；留空＝兩側都用 value（V0.33.35）。 */
export interface PlatformCategoryFee extends PlatformFee {id:string;activityValue?:string|null}
/** 活動時要用的品類費率：有 activityValue 就換成它，其他（計算方式、最低／最高收費）不變。 */
export const categoryFeeForActivity=(fee:PlatformCategoryFee):PlatformCategoryFee=>fee.activityValue!=null&&fee.activityValue!==''?{...fee,value:fee.activityValue}:fee;
export interface QuantityDiscount {quantity:number;discount:string}
export interface MarginCoupon {name:string;method:'percent'|'fixed';value:string;threshold:string;cap:string|null}
export interface PlatformMarginRules {platformId:number;revision:number;basicFees:PlatformFee[];categoryFees?:PlatformCategoryFee[];activityFees:PlatformFee[];shipping:{enabled:boolean;carrier:string;amount:string};tiers:QuantityDiscount[];coupons:MarginCoupon[]}
export interface CouponMarginEndpoint {coupon:string;orderAmount:string|null;discountRatio:string;itemDiscount:string;result:ContributionValue;theoretical:boolean}
export interface OnlineTierMargin {quantity:number;discount:string;/** Tier discount alone, no coupon (shipping included when enabled). */tierOnly:ContributionValue;minimum:CouponMarginEndpoint|null;maximum:CouponMarginEndpoint|null;coupons:{name:string;minimum:CouponMarginEndpoint;maximum:CouponMarginEndpoint}[]}
export interface OnlinePlatformMargin {platformId:number;name:string;price:string;configured:boolean;rules:PlatformMarginRules|null;status:string|null;categoryFee:PlatformCategoryFee|null;basic:ContributionValue|null;activity:ContributionValue|null;shipping:ContributionValue|null;basicShipping:ContributionValue|null;basicTiers:OnlineTierMargin[];tiers:OnlineTierMargin[];/** Quantity-1 coupon-only entry; present only when tiers AND coupons exist (otherwise tiers[0] already is it). */couponOnlyBasic?:OnlineTierMargin|null;couponOnly?:OnlineTierMargin|null}
export const emptyPlatformMarginRules=(platformId:number):PlatformMarginRules=>({platformId,revision:0,basicFees:[],categoryFees:[],activityFees:[],shipping:{enabled:false,carrier:'',amount:'0'},tiers:[],coupons:[]});
