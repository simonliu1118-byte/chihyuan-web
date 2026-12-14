import { OnlineMarginTables, MarginText, T, type PlatformColumnSource } from "./OnlineMarginTables";
import { MarginDialogButton } from "./MarginDialog";
import { formatMoney } from "./margin-format";
import type { ItemMarginResult, ItemMarginRow, MarginValue } from "../../../../shared/item-margin";
import "./item-margin.css";

const channelNames = { store: "門市", clinic: "診所", wholesale: "批發" };
const warn = (text: string) => <span className="cy-margin-warn">{text}</span>;
const asAmount = (value: MarginValue | null) => value ? { amount: value.grossProfit, percent: value.grossMarginPercent } : null;

/** Assumptions behind every number in this area; plain paragraphs inside the dialog. */
export function MarginAssumptions() {
  return <div className="cy-margin-help">
    <p>依一般應稅交易、營業稅 5% 且進項可扣抵的前提計算；不計稅不拆進項稅。特殊或不可扣抵情況需另行處理。</p>
    <p>門市售價固定含稅；診所與批發同一售價分別作含稅、未稅解讀。毛利率以未稅銷售額為分母，金額與比例於最後顯示時取兩位小數。</p>
    <p>網路平台以主檔售價扣除基本費率（含品類費率）、活動費率後計算；勾選賣家負擔的運費一併計入。平台費用未設定不視為零費用。</p>
    <p>平台有設出貨方式（如 momo 超商取貨抽成＋運費、宅配滿額店家付運費）時，每種出貨方式各算一次，格子顯示「最差～最好」；按平台名稱旁的「出貨」可看各出貨方式的數字。運費按金額比例攤到每件；未滿免運門檻時以湊單剛好滿門檻計，是這件最多要分攤的運費。</p>
    <p>優惠券互斥，各自與滿件折扣並用；「最大滿件折扣」為折數最低的一段、不含優惠券；「滿件＋優惠券」為所有折扣與優惠券組合中的最低～最高毛利。</p>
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
