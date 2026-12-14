import type { ReactNode } from "react";
import { categoryFeeForActivity, effectiveFeePercent, type OnlinePlatformMargin, type OnlineTierMargin, type CouponMarginEndpoint, type PlatformFee, type ContributionValue, type MarginCoupon, type DeliveryMethod } from "../../../../shared/item-online-margin";
import { formatMargin, formatMoney, isNegativeAmount } from "./margin-format";
import { MarginDialogButton } from "./MarginDialog";
import { GroupedText } from "../../../ui/primitives/GroupedNumber";

/** Money text with copy-safe thousands separators. */
export const T = (text: string | null | undefined) => text == null ? null : <GroupedText text={text} />;

/** Kept for callers that formatted online amounts before the shared helper existed. */
export const onlineMoney = formatMoney;

/** high：有出貨方式時（V0.33.36）最好的那種出貨方式的毛利；amount／percent 是最差的那種，畫面顯示成「最差～最好」。 */
export interface MarginAmount { amount: string | null; percent: string | null; high?: MarginAmount | null }
const plain = (v: { contributionAmount: string; contributionMarginPercent: string | null }): MarginAmount => ({ amount: v.contributionAmount, percent: v.contributionMarginPercent });
/** 出貨方式裡毛利最高的那種；沒有出貨方式時就是自己。 */
const bestOf = (v: ContributionValue): MarginAmount => {
  const rows = v.byDelivery?.length ? v.byDelivery : [v];
  return plain(rows.reduce((a, b) => Number(b.contributionAmount) > Number(a.contributionAmount) ? b : a));
};
const fromContribution = (v: ContributionValue | null | undefined): MarginAmount | null =>
  v ? { ...plain(v), high: v.byDelivery?.length ? bestOf(v) : null } : null;

function SingleMargin({ value }: { value: MarginAmount }) {
  const text = <GroupedText text={formatMargin(value.amount, value.percent)} />;
  return isNegativeAmount(value.amount) ? <span className="cy-margin-neg">{text}</span> : text;
}
/** One margin value: 「$1.53（1.16%）」, red text when negative; with delivery methods 「最差～最好」. */
export function MarginText({ value }: { value: MarginAmount | null | undefined }) {
  if (!value) return <>—</>;
  if (value.high && !sameValue(value, value.high)) return <MarginRange min={{ amount: value.amount, percent: value.percent }} max={value.high} />;
  return <SingleMargin value={value} />;
}
const sameValue = (a: MarginAmount, b: MarginAmount) => a.amount === b.amount && a.percent === b.percent;
/** min～max on one line; when the cell is too narrow the browser breaks after ～ (min on top, max below). */
export function MarginRange({ min, max }: { min: MarginAmount | null; max: MarginAmount | null }) {
  if (!min || !max) return <MarginText value={min ?? max} />;
  // 端點各自可能還帶出貨方式區間：最低取最差、最高取最好，攤平成一段。
  const lo: MarginAmount = { amount: min.amount, percent: min.percent }, hi: MarginAmount = max.high ?? { amount: max.amount, percent: max.percent };
  if (sameValue(lo, hi)) return <SingleMargin value={lo} />;
  return <span className="cy-margin-range"><span className="nw"><SingleMargin value={lo} />～</span><wbr /><span className="nw"><SingleMargin value={hi} /></span></span>;
}

/** Tier-only and coupon-only entries come from the worker; older payloads without them show —. */
export function extremes(tiers: OnlineTierMargin[]): { min: MarginAmount | null; max: MarginAmount | null } {
  let min: CouponMarginEndpoint | null = null, max: CouponMarginEndpoint | null = null;
  for (const tier of tiers) {
    if (tier.minimum && (!min || Number(tier.minimum.result.contributionAmount) < Number(min.result.contributionAmount))) min = tier.minimum;
    if (tier.maximum && (!max || Number(bestOf(tier.maximum.result).amount) > Number(bestOf(max.result).amount))) max = tier.maximum;
  }
  return { min: fromContribution(min?.result), max: max ? bestOf(max.result) : null };
}
/** Deepest quantity tier = lowest discount number (95 折 → 85 折). */
export function deepestTierIndex(p: OnlinePlatformMargin): number {
  const tiers = p.rules?.tiers ?? [];
  let best = -1;
  tiers.forEach((tier, i) => { if (best < 0 || Number(tier.discount) < Number(tiers[best].discount)) best = i; });
  return best;
}

const percentOrAmount = (fee: PlatformFee) => fee.method === "percent" ? fee.value + "%" : formatMoney(fee.value);
const feeBounds = (fee: PlatformFee) => {
  const parts = [fee.minimum != null ? "最低 " + formatMoney(fee.minimum) : "", fee.maximum != null ? "最高 " + formatMoney(fee.maximum) : ""].filter(Boolean);
  return parts.length ? "（" + parts.join("、") + "）" : "";
};
export const feeText = (rows: PlatformFee[]) => rows.length ? rows.map(r => `${r.name} ${percentOrAmount(r)}${feeBounds(r)}`).join(" ＋ ") : "無";
/** 平台費用明細（V0.33.37）：每項照使用者設定的名稱與數值列出，後面接該組合計。合計按售價換成 %（固定金額、最低／最高收費也換算）。 */
export interface FeeLine { label: string; value: string }
export interface FeeBreakdown { basic: FeeLine[]; basicTotal: string; activity: FeeLine[]; activityTotal: string }
const pct = (n: number) => String(Math.round(n * 100) / 100) + "%";
const feeValue = (fee: PlatformFee) => percentOrAmount(fee) + feeBounds(fee);
export function feeBreakdown(p: OnlinePlatformMargin): FeeBreakdown {
  const price = Number(p.price), rules = p.rules, c = p.categoryFee;
  const basicFees = rules?.basicFees ?? [], activityFees = rules?.activityFees ?? [];
  const sum = (rows: PlatformFee[]) => rows.reduce((t, f) => t + effectiveFeePercent(f, price), 0);
  const basic: FeeLine[] = [...basicFees.map(f => ({ label: f.name, value: feeValue(f) })), ...(c ? [{ label: "品類 " + c.name, value: feeValue(c) }] : [])];
  const activityCategory = c ? categoryFeeForActivity(c) : null, differs = !!c && !!activityCategory && activityCategory.value !== c.value;
  const activity: FeeLine[] = [...activityFees.map(f => ({ label: f.name, value: feeValue(f) })),
    ...(differs ? [{ label: "品類活動時 " + c!.name, value: feeValue(activityCategory!) + "（取代品類費率 " + feeValue(c!) + "）" }] : [])];
  const delta = differs ? effectiveFeePercent(activityCategory!, price) - effectiveFeePercent(c!, price) : 0;
  return { basic, basicTotal: pct(sum(basicFees) + (c ? effectiveFeePercent(c, price) : 0)), activity, activityTotal: pct(sum(activityFees) + delta) };
}
/** 出貨方式一行說明（V0.33.36）：「超商取貨 抽 6%、運費 $45」「宅配 滿 $490 付運費 $65」。 */
export const deliveryText = (m: DeliveryMethod) => {
  const parts = [Number(m.feePercent) ? `抽 ${m.feePercent}%` : "", Number(m.shippingFee) ? `${m.freeThreshold != null && Number(m.freeThreshold) > 0 ? "滿 " + formatMoney(m.freeThreshold) + " 付" : ""}運費 ${formatMoney(m.shippingFee)}` : ""].filter(Boolean);
  return `${m.name} ${parts.length ? parts.join("、") : "不另收"}`;
};
export const sellerShippingText = (p: OnlinePlatformMargin) => {
  const methods = p.rules?.deliveryMethods ?? [];
  if (methods.length) return methods.map(deliveryText).join("；");
  return p.rules!.shipping.enabled ? `${p.rules!.shipping.carrier} ${formatMoney(p.rules!.shipping.amount)}` : "不負擔";
};
export const tierText = (tier: { quantity: number; discount: string }) => `滿${tier.quantity}件 ${tier.discount}折`;
export const couponText = (c: MarginCoupon) =>
  `${Number(c.threshold) === 0 ? "無門檻" : "滿 " + formatMoney(c.threshold)} ${c.method === "percent" ? c.value + " 折" : "折 " + formatMoney(c.value)}${c.cap != null ? "（上限 " + formatMoney(c.cap) + "）" : ""}`;
export function couponSummary(coupons: MarginCoupon[]): string {
  if (coupons.length === 1) return couponText(coupons[0]);
  const count = `${coupons.length} 張`;
  const fixed = coupons.filter(c => c.method === "fixed"), percent = coupons.filter(c => c.method === "percent");
  const span = (rows: MarginCoupon[]) => { const v = rows.map(c => Number(c.value)); return [Math.min(...v), Math.max(...v)]; };
  if (fixed.length === coupons.length) { const [lo, hi] = span(fixed); return `${count}（折 ${lo === hi ? formatMoney(String(lo)) : formatMoney(String(lo)) + "～" + formatMoney(String(hi))}）`; }
  if (percent.length === coupons.length) { const [lo, hi] = span(percent); return `${count}（${lo === hi ? lo : lo + "～" + hi} 折）`; }
  return count;
}
export function tierSummary(tiers: { quantity: number; discount: string }[]): string {
  if (tiers.length === 1) return tierText(tiers[0]);
  const ordered = [...tiers].sort((a, b) => a.quantity - b.quantity);
  return `${tiers.length} 段（${ordered[0].discount} 折～${ordered[ordered.length - 1].discount} 折）`;
}

export interface PlatformColumnSource { id: number; name: string; isActive?: boolean }
interface Column { id: number; name: string; p: OnlinePlatformMargin | null }
/** Catalog order wins; active platforms without a price still get a column so the reason is visible. */
export function platformColumns(online: OnlinePlatformMargin[], catalog?: readonly PlatformColumnSource[]): Column[] {
  const byId = new Map(online.map(p => [p.platformId, p]));
  if (!catalog?.length) return online.map(p => ({ id: p.platformId, name: p.name, p }));
  const cols: Column[] = catalog.filter(c => c.isActive !== false || byId.has(c.id)).map(c => ({ id: c.id, name: byId.get(c.id)?.name ?? c.name, p: byId.get(c.id) ?? null }));
  for (const p of online) if (!cols.some(c => c.id === p.platformId)) cols.push({ id: p.platformId, name: p.name, p });
  return cols;
}

const warn = (text: string) => <span className="cy-margin-warn">{text}</span>;
interface State { needCategory: boolean; noRules: boolean; costMissing: boolean; showRules: boolean; calculable: boolean; hasDetail: boolean }
function stateOf(p: OnlinePlatformMargin | null): State {
  const needCategory = p?.status === "請先選擇品類";
  const costMissing = p?.status === "待補成本／稅別";
  const noRules = !!p && !p.rules && !needCategory;
  const showRules = !!p?.rules && !needCategory;
  const calculable = showRules && !costMissing && !!p?.basic;
  return { needCategory, noRules, costMissing, showRules, calculable, hasDetail: calculable && ((p?.rules?.tiers.length ?? 0) > 0 || (p?.rules?.coupons.length ?? 0) > 0) };
}

/** Margin lines per condition: [基本, 基本＋活動], shipping included exactly like the former table. */
export function marginLines(p: OnlinePlatformMargin) {
  const none = [fromContribution(p.basicShipping ?? p.basic), fromContribution(p.shipping ?? p.activity)];
  const i = deepestTierIndex(p);
  const deepest = i < 0 ? null : [fromContribution(p.basicTiers[i]?.tierOnly), fromContribution(p.tiers[i]?.tierOnly)];
  const hasCoupons = (p.rules?.coupons.length ?? 0) > 0;
  const range = (tiers: OnlineTierMargin[], extra?: OnlineTierMargin | null) => extremes(extra ? [...tiers, extra] : tiers);
  const coupon = hasCoupons ? [range(p.basicTiers, p.couponOnlyBasic), range(p.tiers, p.couponOnly)] : null;
  return { none, deepest, coupon };
}

function Endpoint({ point }: { point: CouponMarginEndpoint | null }) {
  if (!point) return <>—</>;
  return <>
    <MarginText value={fromContribution(point.result)} />
    <div>折讓占比 {point.discountRatio}%</div><div>商品折抵 {T(formatMoney(point.itemDiscount))}</div>
    {point.theoretical ? <div>理論上界</div> : null}
  </>;
}
function CouponTierDetail({ basic, activity, title }: { basic: OnlineTierMargin; activity: OnlineTierMargin; title: string }) {
  return <section aria-label={title}>
    <h4>{title}</h4>
    <div className="cy-margin-scroll"><table className="cy-margin-detail-table">
      <thead><tr><th>優惠券</th><th>比較門檻</th><th>基本費率－最低毛利</th><th>基本費率－最高毛利</th><th>基本＋活動－最低毛利</th><th>基本＋活動－最高毛利</th></tr></thead>
      <tbody>
        {activity.coupons.map((row, i) => <tr key={i}>
          <th scope="row">{row.name}</th>
          <td>{T(row.minimum.orderAmount ?? "—")}～{T(row.maximum.orderAmount ?? "無上限")} 元</td>
          <td className="n"><Endpoint point={basic.coupons[i]?.minimum ?? null} /></td>
          <td className="n"><Endpoint point={basic.coupons[i]?.maximum ?? null} /></td>
          <td className="n"><Endpoint point={row.minimum} /></td>
          <td className="n"><Endpoint point={row.maximum} /></td>
        </tr>)}
        {activity.coupons.length ? <tr>
          <th scope="row">全部優惠券區間</th><td />
          <td className="n" colSpan={2}><MarginRange min={extremes([basic]).min} max={extremes([basic]).max} /></td>
          <td className="n" colSpan={2}><MarginRange min={extremes([activity]).min} max={extremes([activity]).max} /></td>
        </tr> : null}
      </tbody>
    </table></div>
  </section>;
}
/** Everything the old expandable rows showed, in one dialog: per tier and per coupon, min / max for both fee levels. */
export function PlatformDetail({ p }: { p: OnlinePlatformMargin }) {
  const tiers = p.rules?.tiers ?? [];
  const noCoupons = (p.rules?.coupons.length ?? 0) === 0;
  const none = marginLines(p).none;
  return <div className="cy-margin-detail">
    <section aria-label="滿件折扣">
      <h4>滿件折扣（不使用優惠券）</h4>
      <div className="cy-margin-scroll"><table className="cy-margin-detail-table">
        <thead><tr><th>條件</th><th>扣基本費率</th><th>扣基本＋活動費率</th></tr></thead>
        <tbody>
          <tr><th scope="row">無折扣</th><td className="n"><MarginText value={none[0]} /></td><td className="n"><MarginText value={none[1]} /></td></tr>
          {tiers.map((tier, i) => <tr key={tier.quantity}><th scope="row">{tierText(tier)}</th>
            <td className="n"><MarginText value={fromContribution(p.basicTiers[i]?.tierOnly)} /></td>
            <td className="n"><MarginText value={fromContribution(p.tiers[i]?.tierOnly)} /></td></tr>)}
        </tbody>
      </table></div>
    </section>
    {noCoupons ? null : <>
      {p.couponOnly && p.couponOnlyBasic ? <CouponTierDetail title="優惠券（無滿件折扣）" basic={p.couponOnlyBasic} activity={p.couponOnly} /> : null}
      {p.tiers.map((tier, i) => <CouponTierDetail key={tier.quantity} title={tiers.length ? tierText(tier) + " ＋ 優惠券" : "優惠券（無滿件折扣）"} basic={p.basicTiers[i]} activity={tier} />)}
    </>}
  </div>;
}

/** 按出貨方式拆開的毛利（V0.33.36；V0.33.37 起直接放在平台卡片內）：每種出貨方式一欄，列＝無折扣、最大滿件折扣，各分扣基本／扣基本＋活動。 */
export function DeliveryDetail({ p }: { p: OnlinePlatformMargin }) {
  const methods = p.rules?.deliveryMethods ?? [];
  const i = deepestTierIndex(p);
  const rows: { label: string; value: ContributionValue | null | undefined }[] = [
    { label: "無折扣・扣基本", value: p.basicShipping ?? p.basic },
    { label: "無折扣・扣基本＋活動", value: p.shipping ?? p.activity },
    ...(i < 0 ? [] : [
      { label: tierText(p.rules!.tiers[i]) + "・扣基本", value: p.basicTiers[i]?.tierOnly },
      { label: tierText(p.rules!.tiers[i]) + "・扣基本＋活動", value: p.tiers[i]?.tierOnly },
    ]),
  ];
  const cell = (v: ContributionValue | null | undefined, name: string) => { const d = v?.byDelivery?.find(x => x.name === name); return d ? <SingleMargin value={plain(d)} /> : <>—</>; };
  return <table className="cy-margin-card-table cy-margin-delivery" aria-label={"各出貨方式毛利"}>
    <thead><tr><th scope="col">各出貨方式</th>{methods.map(m => <th key={m.name} scope="col">{m.name}</th>)}</tr></thead>
    <tbody>{rows.map(r => <tr key={r.label}><th scope="row">{r.label}</th>{methods.map(m => <td key={m.name} className="n">{cell(r.value, m.name)}</td>)}</tr>)}</tbody>
  </table>;
}

type Level = 0 | 1;
const conditions: { label: string; value: (p: OnlinePlatformMargin, s: State, level: Level) => ReactNode }[] = [
  { label: "無折扣", value: (p, s, level) => s.calculable ? <MarginText value={marginLines(p).none[level]} /> : "—" },
  { label: "最大滿件折扣", value: (p, s, level) => !s.calculable ? "—" : (v => v ? <MarginText value={v[level]} /> : "無")(marginLines(p).deepest) },
  { label: "滿件＋優惠券", value: (p, s, level) => !s.calculable ? "—" : (v => v ? <MarginRange min={v[level].min} max={v[level].max} /> : "無")(marginLines(p).coupon) },
];
const feeLine = (title: string, rows: FeeLine[], totalLabel: string, total: string) =>
  <p className="cy-margin-fees"><strong>{title}：</strong>{rows.length ? <GroupedText text={rows.map(r => r.label + " " + r.value).join("、")} /> : "無"}，<strong>{totalLabel} {total}</strong></p>;

/** 一個有售價的平台一張卡片（V0.33.37）：標頭（平台、售價、品類全名）、費用明細、3×2 毛利表、有出貨方式時各出貨方式毛利。 */
export function PlatformMarginCard({ p }: { p: OnlinePlatformMargin }) {
  const s = stateOf(p);
  const fees = s.showRules ? feeBreakdown(p) : null;
  const tiers = p.rules?.tiers ?? [], coupons = p.rules?.coupons ?? [];
  const delivery = s.calculable && (p.rules?.deliveryMethods?.length ?? 0) > 0;
  return <article className="cy-margin-card" aria-label={p.name + "毛利"}>
    <header className="cy-margin-card-head">
      <div className="cy-margin-card-title"><strong>{p.name}</strong><span className="cy-margin-card-price">售價 {T(formatMoney(p.price))}</span></div>
      {p.categoryFee ? <div>品類：{p.categoryFee.name}</div> : null}
      {s.hasDetail ? <MarginDialogButton label={p.name + "毛利明細"} buttonText="明細" title={p.name + "・毛利明細"} size="xlarge" dialogClassName="cy-margin-detail-dialog"><PlatformDetail p={p} /></MarginDialogButton> : null}
    </header>
    <div className="cy-margin-card-body">
      {s.needCategory ? <p>{warn("請先選擇品類")}</p> : s.noRules ? <p>{warn("平台費用未設定")}</p> : null}
      {s.costMissing ? <p>{warn(p.status!)}</p> : null}
      {fees ? <>
        {feeLine("基本", fees.basic, "基本合計", fees.basicTotal)}
        {feeLine("活動", fees.activity, "活動合計", fees.activityTotal)}
        <p><strong>賣家運費：</strong>{T(sellerShippingText(p))}</p>
        <p><strong>折扣：</strong>{T([tiers.length ? "滿件 " + tierSummary(tiers) : "無滿件折扣", coupons.length ? "優惠券 " + couponSummary(coupons) : "無優惠券"].join("；"))}</p>
      </> : null}
      <table className="cy-margin-card-table" aria-label={p.name + "毛利"}>
        <thead><tr><th scope="col">條件</th><th scope="col">扣基本</th><th scope="col">扣基本＋活動</th></tr></thead>
        <tbody>{conditions.map(c => <tr key={c.label}><th scope="row">{c.label}</th>
          <td className="n">{c.value(p, s, 0)}</td><td className="n">{c.value(p, s, 1)}</td></tr>)}</tbody>
      </table>
      {delivery ? <DeliveryDetail p={p} /> : null}
    </div>
  </article>;
}

export function OnlineMarginTables({ platforms, catalog }: { platforms: OnlinePlatformMargin[]; catalog?: readonly PlatformColumnSource[] }) {
  const cols = platformColumns(platforms, catalog);
  const priced = cols.filter(c => c.p), unpriced = cols.filter(c => !c.p);
  return <section className="cy-margin-online" aria-label="網路平台毛利">
    <h3 className="cy-item-section-title">網路平台毛利</h3>
    {priced.length ? <div className="cy-margin-cards">{priced.map(c => <PlatformMarginCard key={c.id} p={c.p!} />)}</div>
      : <p className="cy-margin-empty">{warn("尚未設定商品網路售價")}</p>}
    {unpriced.length ? <p className="cy-margin-unpriced">不比價：{unpriced.map(c => c.name).join("、")}</p> : null}
  </section>;
}
