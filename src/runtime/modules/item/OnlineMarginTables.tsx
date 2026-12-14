import type { ReactNode } from "react";
import { categoryFeeForActivity, type OnlinePlatformMargin, type OnlineTierMargin, type CouponMarginEndpoint, type PlatformFee, type ContributionValue, type MarginCoupon, type DeliveryMethod } from "../../../../shared/item-online-margin";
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
/** 活動費率列：品類有「活動時費率」時，先說明活動時品類改用哪個費率（只影響「扣基本＋活動」）。 */
export const activityFeeText = (p: OnlinePlatformMargin) => {
  const c = p.categoryFee, activity = c ? categoryFeeForActivity(c) : null;
  const swap = c && activity && activity.value !== c.value ? `${c.name}活動時改 ${percentOrAmount(activity)}${feeBounds(activity)}` : "";
  const base = feeText(p.rules?.activityFees ?? []);
  return swap ? swap + " ＋ " + base : base;
};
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

/** 按出貨方式拆開的毛利（V0.33.36）：每種出貨方式一欄，列＝無折扣、最大滿件折扣，各分扣基本／扣基本＋活動。 */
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
  return <div className="cy-margin-detail">
    <ul className="cy-margin-help">{methods.map(m => <li key={m.name}>{T(deliveryText(m))}</li>)}</ul>
    <div className="cy-margin-scroll"><table className="cy-margin-detail-table">
      <thead><tr><th>條件</th>{methods.map(m => <th key={m.name}>{m.name}</th>)}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.label}><th scope="row">{r.label}</th>{methods.map(m => <td key={m.name} className="n">{cell(r.value, m.name)}</td>)}</tr>)}</tbody>
    </table></div>
    <p className="cy-margin-help">運費按金額比例攤到每件。未滿免運門檻時，以「跟其他商品湊單剛好滿門檻」計，是這件最多要分攤的運費；自己一張單未滿門檻時買家付運費，實際毛利會更高。</p>
  </div>;
}

function Header({ col, state }: { col: Column; state: State }) {
  const delivery = state.calculable && (col.p?.rules?.deliveryMethods?.length ?? 0) > 0;
  return <th scope="col" className="cy-margin-platform">
    <span>{col.name}</span>
    {delivery && col.p ? <MarginDialogButton label={col.name + "出貨方式毛利"} buttonText="出貨" title={col.name + "・各出貨方式毛利"} size="large"><DeliveryDetail p={col.p} /></MarginDialogButton> : null}
    {state.hasDetail && col.p ? <MarginDialogButton label={col.name + "毛利明細"} buttonText="明細" title={col.name + "・毛利明細"} size="xlarge" dialogClassName="cy-margin-detail-dialog"><PlatformDetail p={col.p} /></MarginDialogButton> : null}
  </th>;
}

export function OnlineMarginTables({ platforms, catalog }: { platforms: OnlinePlatformMargin[]; catalog?: readonly PlatformColumnSource[] }) {
  const cols = platformColumns(platforms, catalog);
  if (!cols.length) return <section className="cy-item-card cy-margin-online" aria-label="網路平台毛利">
    <div className="cy-item-card-head">網路平台</div>
    <p className="cy-margin-empty">{warn("尚未設定商品網路售價")}</p>
  </section>;
  const states = new Map(cols.map(c => [c.id, stateOf(c.p)]));
  const st = (c: Column) => states.get(c.id)!;
  const grouped = (node: ReactNode) => typeof node === "string" ? <GroupedText text={node} /> : node;
  const cell = (c: Column, render: (c: Column, s: State, p: OnlinePlatformMargin) => ReactNode, number = false, noPrice: ReactNode = null) =>
    <td key={c.id} className={number ? "n" : undefined}>{c.p ? grouped(render(c, st(c), c.p)) : noPrice}</td>;
  const info = (group: string, span: number, first: boolean, label: string, render: (c: Column, s: State, p: OnlinePlatformMargin) => ReactNode, number = false, noPrice: ReactNode = null) =>
    <tr key={label}>
      {first ? <th scope="rowgroup" rowSpan={span} className="g">{group}</th> : null}
      <th scope="row" colSpan={2} className="l">{label}</th>
      {cols.map(c => cell(c, render, number, noPrice))}
    </tr>;
  type Level = 0 | 1;
  const conditions: { label: string; value: (p: OnlinePlatformMargin, s: State, level: Level) => ReactNode }[] = [
    { label: "無折扣", value: (p, s, level) => s.calculable ? <MarginText value={marginLines(p).none[level]} /> : level === 0 && s.costMissing ? warn(p.status!) : "—" },
    { label: "最大滿件折扣", value: (p, s, level) => !s.calculable ? "—" : (v => v ? <MarginText value={v[level]} /> : "無")(marginLines(p).deepest) },
    { label: "滿件＋優惠券", value: (p, s, level) => !s.calculable ? "—" : (v => v ? <MarginRange min={v[level].min} max={v[level].max} /> : "無")(marginLines(p).coupon) },
  ];
  return <section className="cy-item-card cy-margin-online" aria-label="網路平台毛利">
    <div className="cy-item-card-head">網路平台</div>
    <div className="cy-margin-scroll">
      <table className="cy-margin-grid" aria-label="網路平台毛利比較" style={{ ["--cols" as string]: cols.length }}>
        <colgroup><col className="c-group" /><col className="c-label" /><col className="c-sub" />{cols.map(c => <col key={c.id} />)}</colgroup>
        <thead><tr><th colSpan={3} aria-label="項目" />{cols.map(c => <Header key={c.id} col={c} state={st(c)} />)}</tr></thead>
        <tbody>
          {info("商品", 2, true, "售價", (c, s, p) => formatMoney(p.price), true, <span className="cy-margin-muted">不比價</span>)}
          {info("商品", 2, false, "品類", (c, s, p) => s.needCategory ? warn("請先選擇品類") : p.categoryFee?.name ?? "")}
          {info("平台費用", 3, true, "基本費率", (c, s, p) => s.noRules ? warn("平台費用未設定") : s.showRules ? feeText([...p.rules!.basicFees, ...(p.categoryFee ? [p.categoryFee] : [])]) : "")}
          {info("平台費用", 3, false, "活動費率", (c, s, p) => s.showRules ? activityFeeText(p) : "")}
          {info("平台費用", 3, false, "賣家運費", (c, s, p) => s.showRules ? sellerShippingText(p) : "")}
          {info("折扣", 2, true, "滿件折扣", (c, s, p) => {
            if (!s.showRules) return "";
            const tiers = p.rules!.tiers;
            if (!tiers.length) return "無";
            return <span className="cy-margin-summary"><span>{T(tierSummary(tiers))}</span>
              {tiers.length > 1 ? <MarginDialogButton label={c.name + "滿件折扣清單"} buttonText="清單" title={c.name + "・滿件折扣"}>
                <table className="cy-margin-detail-table"><thead><tr><th>條件</th><th>折數</th></tr></thead>
                  <tbody>{tiers.map(t => <tr key={t.quantity}><th scope="row">滿 {t.quantity} 件</th><td className="n">{t.discount} 折</td></tr>)}</tbody></table>
              </MarginDialogButton> : null}</span>;
          })}
          {info("折扣", 2, false, "優惠券", (c, s, p) => {
            if (!s.showRules) return "";
            const coupons = p.rules!.coupons;
            if (!coupons.length) return "無";
            return <span className="cy-margin-summary"><span>{T(couponSummary(coupons))}</span>
              {coupons.length > 1 ? <MarginDialogButton label={c.name + "優惠券清單"} buttonText="清單" title={c.name + "・優惠券"}>
                <table className="cy-margin-detail-table"><thead><tr><th>名稱</th><th>條件</th><th>優惠</th></tr></thead>
                  <tbody>{coupons.map((x, i) => <tr key={i}><th scope="row">{x.name}</th><td>{T(Number(x.threshold) === 0 ? "無門檻" : "滿 " + formatMoney(x.threshold))}</td>
                    <td>{T((x.method === "percent" ? x.value + " 折" : "折 " + formatMoney(x.value)) + (x.cap != null ? `（上限 ${formatMoney(x.cap)}）` : ""))}</td></tr>)}</tbody></table>
              </MarginDialogButton> : null}</span>;
          })}
          {conditions.map((condition, ci) => ([0, 1] as Level[]).map(level => <tr key={condition.label + level}>
            {ci === 0 && level === 0 ? <th scope="rowgroup" rowSpan={6} className="g">毛利</th> : null}
            {level === 0 ? <th scope="rowgroup" rowSpan={2} className="l">{condition.label}</th> : null}
            <th scope="row" className="s">{level === 0 ? "扣基本" : "扣基本＋活動"}</th>
            {cols.map(c => cell(c, (col, s, p) => condition.value(p, s, level), true, "—"))}
          </tr>))}
        </tbody>
      </table>
    </div>
  </section>;
}
