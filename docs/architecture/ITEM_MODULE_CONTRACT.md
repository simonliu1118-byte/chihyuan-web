# CY Web Item Module Contract

> **現行商品行為以本節與 [商品同步設計](ITEM_ERP_SYNC_DESIGN.md) 為準（V0.33.0 起）。** 商品主檔由高雄 ERP 同步；建立、停用、改號、刪除及 ERP 欄位編輯的網站 API 對所有角色（含超級管理員）回 403 `ERP_ITEM_READ_ONLY`。歷史品號與既有商品 ID 保留。網站可修改的欄位只有：診所價、批發價（各單位）、網路價（各平台）、蝦皮／Mo+ 平台品類、成本稅別、單位換算、備註。下文 §1–§9 的「網站新增／登記／改號」流程是 V0.33.0 之前的歷史背景，不再是現行行為。

**V0.33.x 商品頁現況（摘要，細節見 CHANGELOG V0.33.0–V0.33.6）**
- **清單**：依品號由小到大排序與分頁；Z 開頭的 ERP 費用／折讓／POS 代碼（運費、訂金、優惠券、折讓…）不顯示；分類篩選用 ERP 商品分類；清單列只顯示品號、品名、分類（ERP 已刪除的在分類位置顯示「已刪除」）。
- **門市價**由 ERP「售價定價一」帶入（空白、0 或負數視為未設定），網站不可修改（送出 `storePrice` 被拒）；成本取 ERP「標準進價」，唯讀並依 `ERP_ITEM_COST` 過濾。
- **明細**：「商品」一張表（品號、單位、單位換算、庫存數量、品名、規格、條碼、商品／會計／POS 分類以「代碼 名稱」顯示、備註）加右側整欄 ERP 商品描述；「售價與成本」分為售價、網路價、進價與成本三張卡片；「▲ 可在網站修改」標示可修改欄位，修改時格子本身就是輸入框；單位換算以 ✎ 開小視窗編輯。庫存數量、各種售價、進價、毛利金額以千分位顯示（共用元件 `GroupedNumber`，複製數字不帶逗號）。
- **毛利區**（V0.33.6）：標題旁 ⓘ 開「毛利計算說明」；毛利以「$1.53（1.16%）」表示、負值紅字；上方並排「毛利計算成本」卡片與「實體通路」表；「網路平台」為單一比較表（每平台一欄）；「明細」開 xlarge（1180px）視窗。
- **商品設定**（管理員）：第一個頁籤「ERP 同步」（全量同步、庫別設定輪替兩張狀態卡與最近紀錄），其後為平台費用與優惠等；網站自建「商品分類」頁籤已移除。
- **修改紀錄**只列網站修改；ERP 同步（含成本、停用）不寫修改紀錄。

> Status: first business/service contract for Item master before protected HTTP route wiring.

## 1. Scope

This stage defines the first Item master service boundary using the confirmed CY Web data model and validated Legacy behavior. Legacy Item remains workflow evidence only; the new UI/service is not a GAS screen replica.

Initial Item scope:

- Item search/list;
- Item detail;
- Item create/register using an already-existing SMART ERP Item number;
- ordinary Item profile edit;
- unit-conversion graph edit;
- controlled Item-number change with history + Audit;
- historical Item-number search;
- later Defect records in the same Item business workspace, but Defect mutations remain the next slice.

## 2. Identity and ERP boundary

Per BD-004/005/011/052:

- `items.id` is the immutable CY Web relationship key;
- `item_no` is a SMART ERP business identifier, not a foreign key;
- CY Web never generates a formal SMART ERP Item number;
- before direct ERP integration exists, creating/registering an Item in CY Web requires the operator to enter an existing ERP Item number;
- ordinary Item edit does not directly overwrite `item_no`;
- Item-number change uses a dedicated controlled action;
- old Item numbers remain searchable through `item_number_history` until explicitly retired in a future controlled operation.

## 3. Item profile

Initial profile follows the existing schema:

- Item number;
- name;
- spec;
- base unit;
- Item category;
- cost;
- cost tax mode;
- store reference price;
- clinic reference price;
- notes;
- active/inactive state;
- revision and last-modified metadata.

Exact SMART ERP ownership of every non-number field remains deferred to the future ERP integration project. The initial Web system uses the validated business fields now rather than blocking on future ERP schema investigation.

## 4. Decimal and money representation

Per BD-017 through BD-019:

- quantity supports up to 4 decimal places;
- unit price/cost supports up to 4 decimal places;
- authoritative D1 storage uses scaled INTEGER values;
- API/shared contracts use decimal strings so browser/JSON floating-point behavior does not become authoritative;
- Item `cost`, `store_price`, `clinic_price` use the shared scaled4 parser/formatter;
- formal document totals remain governed separately by the money2/document-rounding rules.

## 5. Unit conversion model

The new relational model preserves the useful Legacy conversion behavior while removing page-local JSON logic.

Each conversion means:

```text
1 <fromUnit> = <quantity> <toUnit>
```

Historical Item rows may contain chained definitions, where the entire graph must resolve to the base unit. The existing rational conversion reader keeps those records usable. Under BD-058, all **new or updated** conversion rows must be direct: `toUnit == baseUnit`; a later save writes flattened rows.

Server validation of new mutations rejects:

- zero/negative quantity;
- duplicate `fromUnit` definitions;
- `fromUnit == baseUnit`;
- `toUnit != baseUnit` (single-layer rule, no new conversion chains).

The old Legacy UI limit of five rows is not treated as a business rule. The service uses a bounded safety limit while the final UI may choose an appropriate interaction design.

## 6. Search and historical numbers

Item search is server-side / D1 on demand. Keyword matching includes:

- current Item number;
- Item name;
- spec;
- Item category name;
- searchable historical Item numbers.

The browser does not preload the entire Item master.

## 7. Create and ordinary update

### Create/register

Requires:

- existing ERP Item number;
- Item name;
- base unit;
- valid active category when a category is supplied;
- valid fixed-point values;
- a valid unit-conversion graph.

Current Item number remains uniquely constrained by D1.

### Ordinary update

- uses `expectedRevision` optimistic concurrency;
- may update Item profile and conversion graph;
- does not accept Item-number overwrite;
- retains an already-used category if that lookup was later disabled, but changing to a different category requires an active category;
- ordinary field edits retain latest-modified metadata and do not create a detailed Audit event by default under BD-053.

## 8. Controlled Item-number change

Changing the current ERP Item number is a meaningful business action:

1. validate `expectedRevision`;
2. require a different non-empty new Item number;
3. reject collision with another current Item number;
4. move the old current number into `item_number_history` with its validity range;
5. update `items.item_no` and revision;
6. write `item.number.changed` through the shared Audit Core;
7. execute history insert + Item update + Audit in one D1 batch transaction.

The old number remains searchable by default.

## 9. Item deletion / retirement

No universally enabled hard-delete operation is introduced in this slice.

BD-030 remains authoritative:

- an Item may be hard-deleted only while truly never referenced by retained business/history data;
- once referenced, Item identity remains;
- removal from normal selection uses inactive/retired semantics or future ERP lifecycle rules;
- final delete eligibility must be server-derived, not a UI-only decision.

## 10. Defect boundary

Defect is related to Item but is not stored inside the Item aggregate. It has its own lifecycle and references both Customer and Item.

Confirmed next-slice semantics already exist:

```text
created -> processing -> resolved
resolved --explicit reopen--> processing
```

Edit/delete rules follow BD-028/033. Defect list/mutations will be added as an on-demand related domain, reusing Customer/Item pickers and shared Audit/history behavior where applicable.

## 11. Runtime boundary

This foundation does not yet expose protected Item HTTP routes and does not write production D1. Route wiring remains behind the established Shared Identity browser-session and local/dev Worker+D1 acceptance gates.

### BD-058: Direct-to-base unit conversions (V0.9.15)

- Every newly created/updated conversion is exactly `1 fromUnit = quantity baseUnit`.
- `toUnit` must equal the Item's current `baseUnit`; duplicate `fromUnit` and a base unit reused as `fromUnit` are rejected server-side.
- Older chained conversion rows are still **readable** using the existing exact rational `unitFactorToBase` traversal; the Item UI flattens every visible source to the base unit and submits only canonical direct-to-base entries on the next edit.
- These rules are a forward validation change only; there is no data migration or change to inventory transaction semantics.


## V0.16.0 商品表格式單據與價格
- 商品詳情、新增、編輯共用 `src/ui/forms/RecordSheet.tsx`，由 `item/ItemSheet.tsx` 同一 render owner 提供兩列欄位：品號／品名／規格／基準單位含換算；分類／成本／成本稅別／門市／診所／批發／網路價。備註列位於表格下方；第一列的品名與規格同寬。
- 網路價以共用 `InlineGridField` 管理，每個平台單獨可空白；批發價為多個單位及價格，皆與商品版本鎖同一 mutation batch。任何價格增刪改依項目產生 `item.price.changed` Audit 記錄，曾用品號移到修改紀錄視窗。
- 新表 `item_web_platforms`（名稱唯一、順序、啟用、六個預設值）、`item_online_prices`（複合主鍵 item/platform）、`item_wholesale_prices`（item/unit 唯一）。價格和既有 items.cost 一律保存 scaled4 整數；百分之五含稅只由檢視 UI 計算，資料庫不儲存。
- 平台設定路由 `/api/admin/settings/lookups/item_platform`（建立／PATCH／排序）僅 SUPER_ADMIN；Item API `/api/business/items/platforms`、`/:id/price-history` 需 ITEMS 模組權限。停用平台不得新增未存在價格，既有價格仍可展示與編輯。
- 商品側邊入口同時提供 ITEMS/DEFECTS 權限的主頁，頁內二分頁；各自的權限獨立檢查，舊 `#defects` 深連結不變。瑕疵原版面及業務處理不在本次範圍。
- migration `0061_item_price_tables` 同步 portable backup schema/seed guard，舊備份缺新表以預設種子和空表對應。

## V0.19.0 第一階段商品毛利分析（已審查並部署）

- 商品主檔成本稅別改為必填三選一：inclusive＝含稅、exclusive＝未稅（外加）、no_tax＝不計稅；不預設。DB 允許舊待補 NULL，新建／更新由 Worker 與共用表單要求明確選擇。
- migration 0069 以 rename/add/copy/drop column 置換 CHECK，沒有 DROP items／重建親表或刪除子表；舊 none 轉 NULL，其他兩種保留。可攜備份的舊 none 同樣升級 NULL，新 no_tax 原值保留。發布前須估算整張 items 掃描／寫入與內部 DROP COLUMN 重寫成本。
- 商品資料區新增「商品資料／毛利分析」切換；只有新的毛利頁，沒有重做商品主檔。既有商品／瑕疵入口、網路售價編輯保留。編輯狀態不顯示頁籤，沿用未儲存保護。
- GET /api/business/items/:id/margin 沿用 ITEMS 權限，讀取已儲存的同一商品 aggregate。API 不接受試算成本或售價；query 中的 cost／price 不是資料來源。沒有毛利寫入表或背景重算。
- 成本以 baseUnit 為單位；含稅成本淨額 C×100/105、付款 C，外加成本淨額 C、付款 C×105/100，不計稅兩者皆 C；進項稅為付款與淨額差。依使用者指定的一般應稅 5% 且符合扣抵前提，特殊情況另案，不判定供應商開票合法性。
- 門市含稅；診所及每個批發單位同時算含稅／未稅兩種解讀。成本依既有 unitFactorToBase 精確轉至對應銷售單位；讀取支援舊鏈式，新增／更新維持 BD-058 直達基準。
- 毛利額＝未稅銷售額－同單位淨成本，毛利率＝毛利額／未稅銷售額×100%。Worker BigInt 有理數運算，最後輸出金額及百分比兩位小數（半數遠離零），前端只格式化十進位字串，不重算。
- 缺成本／稅別、缺售價或換算無效顯示待補；個別單位缺漏不阻斷其他通路。成本零可算；售價零毛利率 NULL（畫面 —），負毛利顯示原值及共用危險色。
- 調整成本或成本稅別以共用 item.price.changed Audit 記錄前後值；商品更新先鎖 revision 並檢查 changes()，失敗整批回滾／409。稅別待補時啟停操作導回同一商品編輯補正，不繞過必填。
- 網路毛利（含基本毛利）、優惠、費率、區間與 AI API 全部留第二階段，本版未實作。

### V0.19.0 Build1：商品成本及毛利次級權限

新增ITEMS_COST_MARGIN（商品－成本及毛利分析），route:null且依附ITEMS，授權／群組勾選及連動取消比照ORDERING_CN_PURCHASE。SUPER_ADMIN依既有全授權；USER／ADMIN不自動取得。僅ITEMS者成本及稅別兩欄保留位置、內容空白（非破折號或待補），毛利入口及內容完全不顯示。商品列表／詳情／修改／改號回應的cost與costTaxMode為null，margin回403，成本歷史及全域Audit的成本事件不提供（含搜尋）。

無次級權限的一般商品PATCH不得提供cost／costTaxMode（即使null）；由server保留現存值，舊待補NULL亦不猜測，其他欄位／售價仍可更新。具權限者成本稅別維持三選一必填。新增商品需選成本稅別，故無成本權限者新增停用、POST403，交具權限者建立。0070擴充既有授權表CHECK且保留原授權，不自動替員工加授權；由既有權限管理者自行設定。

## V0.20.0 網路毛利與同頁閱讀（已審查並部署）

本節取代V0.19.0的商品資料／毛利子頁切換：詳情下方同頁顯示毛利，瑕疵獨立。詳情GET同次回應包含Worker權威計算，不額外查商品；無ITEMS_COST_MARGIN仍成本及稅別留白、毛利完全隱藏。

網路每平台以共用表格並排基本與基本＋活動兩費率，無折扣與每個滿件折數分列，全部互斥券各算後取整體最低／最高；展開逐券分欄加粗顯示。商品設定的簡化平台費用與優惠限SUPER_ADMIN管理，設定儲存立即生效並重讀商品owner。主檔售價／成本維持唯一來源，不增加試算、搭購或AI接口。

0071新增共用規則及歷史版本，revision／Audit原子寫入。費率基礎、門檻比例、最後理論界及運費約定完整見[當前規格](../development/ITEM_MARGIN_PHASE2_DESIGN.md)；原第一階段「全部網路留下一階段」現在由本節接續，AI仍延後。

## V0.20.1 商品平台品類與獨立費率（已審查並部署）

商品主檔RecordSheet新增蝦皮品類、Mo+品類選填下拉；兩平台獨立清單、先完成費率設定才能選。普通商品分類不等於平台品類。所選品類費率僅加入該平台基本費率，兩費率欄均計入；同時只套用一個品類，不加總所有品類。未選蝦皮只隱藏蝦皮毛利並提示「請先選擇品類」，Mo+及其他通路照常；Mo+同理。

選項由既有platforms資料owner取得（僅id／name），商品選擇與詳情同次回應，不為品類另查一次商品。商品revision／成本次級權限／SUPER_ADMIN設定權限不變。品類以平台身分＋穩定字串id關聯，平台或品類改名不重選；使用中品類不可直接刪除。完整契約見[第二階段規格](../development/ITEM_MARGIN_PHASE2_DESIGN.md)與[handoff](../handoff/CYWEB-ITEM-MARGIN-CATEGORIES-20261114.md)。

## V0.33.22 品名標籤（資料化，migration 0101）

ERP 品名開頭可有 `<停售>勤達 PVC無粉手套(M)` 這種標籤（只在最開頭、半形 `< >`，標籤文字 1～20 字、不含巢狀 `< >`）。**只影響畫面，品名本身（`items.name`）永遠不改。**

- 資料表 `item_name_tags`：`tag`（主鍵）、`kind`（`ended` 已結束／`outOfStock` 暫時沒貨／`lastFew` 剩最後幾個／`changed` 有變更／`special` 特殊處理／`notTag` 不是標籤）、`status`（`confirmed`／`pending`）、`suggested_kind`、`first_seen_at`、`confirmed_at`、`confirmed_by`、`updated_at`。migration 0101 以正式環境原有的 25 個標籤預先確認，並把「輔行訣五臟用藥法要」（書名「<輔行訣五臟用藥法要>解讀」的一部分）放成 `notTag`。
- 顯示：只有 `status='confirmed'` 且 `kind≠notTag` 的標籤才顯示成彩色標籤（顏色沿用：已結束灰、暫時沒貨橘、剩最後幾個紅、有變更藍、特殊處理紫）；待確認、不是標籤與未知標籤一律照原樣當文字。已確認對照由 `GET /api/business/items/lookups` 的 `nameTags`（標籤 → 分類）一次送出，清單不逐列查詢。
- 清單篩選（V0.34.21）：`GET /api/business/items` 可重複帶 `nameTag=<標籤>`（任一符合），`<ERP已刪除>`＝ERP 已刪除的品號（不帶時一律不列出），空字串＝「正常」：商品仍在 ERP，且品名沒有顯示標籤（待確認、不是標籤也算）。最多 200 個、每個 20 字內，超過回 422。畫面用 `CheckFilter`，選項是 lookups 的 `nameTagsInUse`（已確認且目前有商品在用），ERP 拿掉標籤後自動消失，不寫死。
- 建議規則（`shared/item-name-tag.ts` 的 `suggestItemNameTagKind`，依序、先符合先用）：①含「最後」→剩最後幾個；②含「缺」「無貨」「再版」「未出版」→暫時沒貨；③含「絕版」「停售」「停產」，或整個標籤等於「無代理」「無經銷」「無生產」→已結束；④以「改」開頭或含「升級」→有變更；⑤含「特訂」「需確認」→特殊處理；都不符合沒有建議。
- 偵測：見 [商品同步設計](ITEM_ERP_SYNC_DESIGN.md) §2.1。新標籤先是待確認（附建議）；鈴鐺即時顯示「品名標籤待確認 N 個」給有「品名標籤通知」權限的人（含超級管理員），點一下直接打開商品設定的「品名標籤」頁籤（V0.33.28）。
- 商品設定 › 品名標籤（管理員以上，或有「品名標籤通知」權限的人；後者的商品設定只有這一個頁籤，不載入全站設定）：表格 標籤｜分類｜狀態｜筆數｜操作；待確認排最前面並預選建議分類，按「確認」生效；已確認的可「修改分類」（含改成「不是標籤」）。筆數＝品名以該標籤開頭的商品數，一次 GROUP BY 取得。確認與修改寫 Audit（`item_name_tag.confirmed`／`item_name_tag.kind_changed`，記前後分類與操作者；同值不寫）。
- 新增次級權限 `ITEMS_NAME_TAG_NOTICE`（商品－品名標籤通知，route:null、依附 ITEMS）；見 API_CONTRACT.md「品名標籤」。

## V0.33.26 價格觀測室連動（第一階段）

- 價格觀測室依 CY Web 品號讀商品與網路售價；售價只在 CY Web 修改，調價紀錄只存在 CY Web 的 `item.price.changed` Audit。CY Web 不讀、不顯示價格觀測室的市場價格。
- 讀取只經 Service Binding 到具名 entrypoint `PriceDeskReader`（`worker/index.ts`，實作 `worker/item/item-price-desk-reader.ts`），沒有 HTTP 路由：
  - `getItemByNo(itemNo)` → `{itemNo,name,spec,unit,active,prices:{"1","2","3"}}` 或 `null`；`getItemsByNos(itemNos)` 一次最多 100 個，找不到的不回。
  - `getPriceChanges(itemNo)` → `[{platformId,at,before,after,actorName}]`，時間由舊到新，最多 500 筆，只含平台 1–3 的網路價。
  - 欄位清單寫死（`PRICE_DESK_ITEM_COLUMNS`／`PRICE_DESK_ITEM_KEYS`）；成本、毛利、批發價、門市價、診所價不讀不回，由 `scripts/price-desk-reader.test.mjs` 把關。平台以 id 對應，不用名稱。價格由 scaled4 轉為一般數字。
- 網路價 Audit 帶 `metadata.onlinePlatformId`；舊紀錄以 `網路價/平台N`（新增）或 `網路價/<平台名稱>`（修改，依目前名稱）對應。
- 商品詳情「網路價」卡片的「價格觀測室」按鈕開 `<價格觀測室>/?cyweb=<品號>`（新分頁）；網址取自已驗證程式目錄 `price-desk`，App 權限依 `/api/sso/applications`。沒有權限時停用並顯示「沒有價格觀測室權限」。修改網站欄位時不顯示。

## V0.33.27 網路價 0＝不比價

- 網路價留空（沒有 `item_online_prices` 列）或填 0 都表示該平台不比價。`onlineMargins` 只計算售價大於 0 的平台；毛利表該平台的售價列顯示「不比價」，不算毛利、不顯示警示。資料照存，`PriceDeskReader` 照樣回傳 0，由價格觀測室自行當作不比價。

## V0.33.29 價格觀測室通知（第二階段）

- 具名 entrypoint `PriceDeskNotifier`（`worker/index.ts`）只有 `replaceAlerts(alerts)`：`[{itemNo,signature}]`，最多 1000 筆，`itemNo` 同 `PriceDeskReader` 的品號規則，`signature` 為 1–64 個英數、`_`、`-`。回傳 `{flagged,changed,cleared,total}`。只寫 `price_desk_alerts`／`price_desk_alert_reads`，不碰商品資料，不接收任何價格。與唯讀的 `PriceDeskReader` 分開。
- 鈴鐺行為、收件人與看過紀錄見 HOME_HUB.md「V0.33.29」。

## V0.33.35 品類活動時費率

品類費率每列多一個選填「活動時費率」。「扣基本」用平時費率，「扣基本＋活動」在有填時改用活動時費率，留空就兩欄都用平時費率。用於 momo 檔期與非檔期費率不同；蝦皮品類只填平時費率，促銷另加的費用仍放平台「活動費率」。不依日期切換。詳見[交接](../handoff/CYWEB-ITEM-MARGIN-CATEGORY-ACTIVITY-FEE-20261214.md)。

## V0.33.36 出貨方式（免運計畫）毛利區間

平台規則可設「出貨方式」（如 momo 店+ 的超商取貨、宅配），每種有自己的抽成%、運費、免運門檻。設了以後毛利每格算每種出貨方式一次，外層顯示最差的那種，畫面寫成「最差～最好」，平台名稱旁「出貨」按鈕看各出貨方式的數字。運費按金額比例攤到每件；未滿免運門檻時以湊單剛好滿門檻計。和舊的「賣家負擔運費」（每件固定扣一筆）不能同時開。詳見[交接](../handoff/CYWEB-ITEM-MARGIN-DELIVERY-RANGE-20261214.md)。

## V0.33.37 售價／網路價／毛利卡片

- 售價卡右欄：零售價、診所價、「批發價」小標，每筆批發價一列（條件 `unit` 可換行、金額靠右）；無資料一列「—」。修改為「批發條件｜金額｜移除」小表格＋「＋ 批發價」。API 與 `wholesalePrices` 欄位不變。
- 網路價卡：檢視只列有售價（非空且非 0）的平台，兩列（平台＋售價、品類全名）；其餘併成「不比價：…」。修改列出全部平台「平台｜售價｜品類」。
- 毛利分析：V0.33.39 已還原成 V0.33.36 的大表格（平台為欄、「出貨」按鈕）；V0.33.37 的平台卡片版作廢。商品設定（超級管理員）視窗仍為 xlarge。

## V0.33.39 售價／網路價／進價三卡與批發單位

- 三張卡（售價、網路價、進價與成本）同一列，桌面 5fr 4fr 3fr，手機堆疊；標題同高、內容列同高（32px）、同樣的格線。「價格觀測室」是網路價標題列內的文字連結。網路價是「平台｜售價｜品類」表，檢視只列有售價的平台，最後一列「不比價：…」。
- 批發價 `wholesalePrices[]` 為 `{condition, unit, price, sortOrder}`：`condition` 自由文字（≤200 字，可空），`unit` 是真正的銷售單位（基本單位或單位換算裡的單位），毛利用 `unit` 換算成本。同一商品 (condition, unit) 不可重複。實體通路毛利列標「批發（條件，單位）」。Migration 0107 把舊資料裡塞在 `unit` 的條件文字搬到 `condition`、`unit` 設為基本單位。

## V0.33.47 商品照片

- 每個商品最多 3 張照片；第 1 張是封面，只有封面的 320px 縮圖顯示在「基本資料」最右欄「商品照片」（146×146 方框，V0.33.48 起 `object-fit: contain`，2 張以上在方框右下角顯示「1/N」）。點方框開啟標準對話框（標題「品號｜品名」，頁首 × 為唯一關閉；‹ › 切換；頁尾「寬×高　KB　YYYY/MM/DD 上傳：姓名」與「下載」，檔名 `<品號>-<n>.jpg`，只有 1 張時 `<品號>.jpg`）。手機（≤820px）照片欄排在描述之後、基本資料表格下方。
- 照片是網站欄位：修改模式下「基本資料」下方出現 3 個欄位（上傳／更換／移除／設為第一張；空欄為虛線「＋ 上傳照片」，可拖放）。變更先留在瀏覽器，按「儲存修改」時先送照片、再送其他欄位；「取消」全部丟棄。
- 瀏覽器端先解碼（套用 EXIF 方向）、長邊縮到 1080px、JPEG 品質 0.85，另產 320px 縮圖；只上傳這兩張，不傳原圖。非圖片或超過 20 MB 顯示中文錯誤。
- 儲存：私有 R2 bucket 綁定 `ITEM_FILES`（與 `HR_FILES` 分開），key 為 `items/<itemId>/<fileId>.jpg` 與 `…-thumb.jpg`；D1 `item_photos(item_id, position 1–3, file_id UNIQUE, width, height, bytes, thumb_bytes, created_at, created_by, created_by_name)` 只存中繼資料，主鍵 `(item_id, position)`。一次儲存整組（PUT）在單一 D1 batch 換掉整組，commit 後才刪除被取代／移除的 R2 物件。稽核 `item.photos_changed`（新增、更換、移除、調整順序的數量）。
- 權限：讀取與儲存都要 ITEMS 模組權限（與修改網站欄位相同）；位元組只經由需登入的 Worker 路由供應，沒有公開網址。未設定 `ITEM_FILES` 時上傳回 503。

### V0.33.48–V0.33.49 照片顯示與操作（取代上方的方框與修改欄位描述）

- 所有照片格 `object-fit: contain`、白底置中，不裁切。
- **存檔比對**（V0.35.8）：照片清單隨 `GET /items/:id` 的 `photos` 一起回來（V0.35.9）；有清單才建立編輯草稿，並以當時的清單為準（`useItemPhotos` 的 `base`）；沒有清單或沒改過都不送 `PUT /photos`。不得拿後來載入的清單和草稿比對。`item.photos_changed` 列在商品修改紀錄。
- 查看：照片欄為「一大兩小」——上方 146px 大圖（‹ › 切換哪張放大、右下「n/N」），下方兩張 70px 小圖；點大圖或小圖開大圖視窗並停在該張。
- 大圖視窗：圖下「‹　n/N　›」（只有一張時不顯示），頁尾資訊以「｜」分隔：「寬×高｜KB｜YYYY/MM/DD 上傳：姓名」，「下載」存成 `品號.jpg` 或 `品號-n.jpg`。
- 修改：在同一格以一大兩小操作；滑過照片在角落顯示刪除（觸控與窄螢幕常駐）、點照片開檔案視窗替換、拖曳排序；第一張就是封面，不另顯示「封面」標籤、也沒有「設為封面」。下方「上傳」可多選，只收剩餘張數（0 張可選 3、1 張可選 2、2 張可選 1、滿 3 張停用），多選超過時只收前 N 張並提示「最多 3 張，已加入前 N 張」；拖放檔案到格內同樣受限。仍在「儲存修改」時一次送出。
- 正式環境：R2 bucket `cyweb-item-files` 已於 2026-12-15 建立並由使用者在 Cloudflare 綁定為 `ITEM_FILES`，之後部署從 live bindings 保留。

## V0.33.50 毛利計算說明

- 毛利標題旁「ⓘ」開啟「毛利計算說明」：分五個小標——計算前提（營業稅 5%、進項可扣抵；不計稅不拆進項；特殊情況另計）、實體通路（門市含稅；診所／批發分別當未稅／含稅；毛利率以未稅售價為分母、顯示兩位小數）、網路平台（網路售價扣基本費率含品類、活動費率；賣家負擔運費一併扣；費用未設定不當 0）、出貨方式（各算一次顯示最差～最好；「出貨」看各方式；運費依金額比例攤、未滿免運門檻以湊滿門檻件數攤）、折扣與優惠券（優惠券互斥、可與滿件並用；最大滿件折扣不含優惠券；滿件＋優惠券為所有組合最低～最高）。內文一般字重。

## V0.34.48 品號只有現行品號

- 使用者 2026-12-29：新品號（預定）與舊品號全部暫時隱藏，**現行品號就是唯一品號**。明細、修改紀錄都不顯示，搜尋也不比對；`items.planned_item_no`、`item_number_history` 的資料與寫入保留。
- 之後的順序：系統完成後，由使用者提供台北 ERP 品號品名檔，標上台北品號；重編品號全面更新後，才同時有現行品號（新編）、舊品號（目前使用的）、台北／台中品號。

## V0.34.41 完整清單

- 清單欄位（品號、品名、規格、分類、條碼、是否刪除）都來自 ERP，所以用 `items.erp_synced_at` 判斷變動；網站改價格、備註、照片不會觸發補讀。日後若有網站可改的欄位要放進清單，必須改用能反映該修改的時間。
- **直接在資料庫修改清單欄位時，要同時更新 `erp_synced_at`**，否則已打開的畫面與清單都看不到。
- 搜尋與篩選規則在 `shared/item-list.ts`，與 `ItemRepository.search` 必須結果相同（`scripts/list-snapshot.test.mjs` 逐一比對）；改其中一邊就要改另一邊。
