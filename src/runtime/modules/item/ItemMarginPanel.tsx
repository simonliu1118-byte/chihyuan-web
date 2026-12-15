import { OnlineMarginTables, MarginText, T, type PlatformColumnSource } from "./OnlineMarginTables";
import { MarginDialogButton } from "./MarginDialog";
import { formatMoney } from "./margin-format";
import type { ItemMarginResult, ItemMarginRow, MarginValue } from "../../../../shared/item-margin";
import "./item-margin.css";

const channelNames = { store: "門市", clinic: "診所", wholesale: "批發" };
const warn = (text: string) => <span className="cy-margin-warn">{text}</span>;
const asAmount = (value: MarginValue | null) => value ? { amount: value.grossProfit, percent: value.grossMarginPercent } : null;

/** Assumptions behind every number in this area; plain paragraphs inside the dialog. */
/** 毛利計算說明（user 2026-12-15 改寫）：小標＋條列，內文一般字重，方便掃讀。 */
export function MarginAssumptions() {
  return <div className="cy-margin-help">
    <h4>計算前提</h4>
    <ul>
      <li>以一般應稅交易計算：營業稅 5%，進項稅額可扣抵。</li>
      <li>成本稅別為「不計稅」時，不拆進項稅。</li>
      <li>免稅、不可扣抵等特殊情況，需另行計算。</li>
    </ul>
    <h4>實體通路</h4>
    <ul>
      <li>門市售價一律視為含稅。</li>
      <li>診所、批發的售價分別算「當未稅」與「當含稅」兩種。</li>
      <li>毛利率＝毛利 ÷ 未稅售價；金額與百分比顯示到小數兩位。</li>
    </ul>
    <h4>網路平台</h4>
    <ul>
      <li>毛利＝商品頁網路售價－基本費率（含品類費率）－活動費率。</li>
      <li>有勾選「賣家負擔運費」時，運費一併扣除。</li>
      <li>平台費用還沒設定時，不會當成 0 計算。</li>
    </ul>
    <h4>出貨方式（例：momo 超取、宅配）</h4>
    <ul>
      <li>每種出貨方式各算一次，格子顯示「最差～最好」。</li>
      <li>按平台名稱旁的「出貨」，可看每種出貨方式各自的數字。</li>
      <li>運費依金額比例攤到每件；未達免運門檻時，以剛好湊滿門檻的件數攤算，代表這件最多要分攤的運費。</li>
    </ul>
    <h4>折扣與優惠券</h4>
    <ul>
      <li>優惠券之間不能同時使用，但每張都可以和滿件折扣一起用。</li>
      <li>「最大滿件折扣」：折數最低的那一段，不含優惠券。</li>
      <li>「滿件＋優惠券」：所有折扣與優惠券組合中，毛利最低～最高。</li>
    </ul>
  </div>;
}

function ChannelRow({ row }: { row: ItemMarginRow }) {
  return <tr>
    <th scope="row" className="l">{channelNames[row.channel]}（{row.condition ? row.condition + "，" : ""}{row.unit}）</th>
    <td className="n">{T(formatMoney(row.price))}</td>
    <td className="n">{T(formatMoney(row.netCost))}</td>
    {row.status
      ? <td className="n" colSpan={2}>{warn(row.status)}</td>
      : <><td className="n"><MarginText value={asAmount(row.exclusive)} /></td><td className="n"><MarginText value={asAmount(row.inclusive)} /></td></>}
  </tr>;
}

/** Presentation only: the parent owns the same saved item and derived margin response. */
export function ItemMarginPanel({ result, platforms }: { result: ItemMarginResult; platforms?: readonly PlatformColumnSource[] }) {
  return <section aria-label="商品毛利分析">
    <h3 className="cy-item-section-title">毛利 <MarginDialogButton label="毛利計算說明" buttonText="ⓘ" title="毛利計算說明" className="cy-op-button compact soft cy-margin-info"><MarginAssumptions /></MarginDialogButton></h3>
    <div className="cy-margin-top">
      <div className="cy-item-card cost" aria-label="毛利計算成本">
        <div className="cy-item-card-head">毛利計算成本</div>
        <div className="cy-item-line"><span className="cy-item-k">進貨付款金額</span><span className="cy-item-x n">{T(formatMoney(result.payment))}</span></div>
        <div className="cy-item-line"><span className="cy-item-k">可扣抵進項稅額</span><span className="cy-item-x n">{T(formatMoney(result.inputTax))}</span></div>
        <div className="cy-item-line"><span className="cy-item-k"><strong>毛利計算成本</strong></span><span className="cy-item-x n"><strong>{T(formatMoney(result.netCost))}</strong></span></div>
        {result.costStatus ? <div className="cy-item-line cy-margin-status"><span>{warn(result.costStatus)}</span></div> : null}
      </div>
      <div className="cy-item-card cy-margin-channels" aria-label="實體通路毛利">
        <div className="cy-item-card-head">實體通路</div>
        <div className="cy-margin-scroll"><table className="cy-margin-grid cy-margin-channel-table">
          <colgroup><col className="c-channel" /><col className="c-price" /><col className="c-price" /><col /><col /></colgroup>
          <thead><tr><th scope="col">通路</th><th scope="col" className="n">售價</th><th scope="col" className="n">成本</th>
            <th scope="col" className="n">售價當未稅（毛利）</th><th scope="col" className="n">售價當含稅（毛利）</th></tr></thead>
          <tbody>{result.rows.map((row, index) => <ChannelRow key={row.channel + ":" + row.unit + ":" + index} row={row} />)}</tbody>
        </table></div>
      </div>
    </div>
    <OnlineMarginTables platforms={result.online ?? []} catalog={platforms} />
  </section>;
}
