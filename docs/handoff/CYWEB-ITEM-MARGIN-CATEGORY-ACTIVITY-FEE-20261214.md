# CYWEB V0.33.35 品類「活動時費率」交接

- 日期：2026-12-14（台灣）。版本 V0.33.35，BUILD 0。
- 分支：`cyweb/feature-category-activity-fee`，基於 main `f61e339`（V0.33.34）。
- 狀態：程式、測試、文件完成，draft PR；**未合併、未部署**。正式 D1 讀 0／寫 0，沒有 migration。
- 由 Claude 直接實作（使用者交辦，不是工作單轉交）。

## 為什麼要改

要讓商品毛利分析算出蝦皮、momo 的實際手續費，需要填品類費率。查兩平台後台時發現：

- **momo** 的品類手續費分「非檔期」和「檔期」兩種（例：保健用品 12%／13%，圖書 6%／6.5%）。商品有沒有算檔期，看那個商品有沒有報名 momo 的活動。
- **蝦皮** 的品類費率只有一種（一般賣家與商城兩欄，志遠書局是一般賣家），促銷檔期是另外加收 4%（長期參加蝦幣回饋可免），跟品類無關。

V0.33.34 以前品類只能填一個費率，momo 只能二選一，毛利表的「扣基本＋活動」那欄會不準。使用者 2026-12-14 定案：「可以 文件要寫清楚」，採用下面的做法。

## 欄位意義

商品設定 → 平台費用，選蝦皮或 MO 時，「蝦皮品類費率」「Mo+品類費率」表每列：

| 欄位 | 意義 | 必填 |
| --- | --- | --- |
| 品類名稱 | 平台上的品類名，同平台不可重複 | 是 |
| 計算方式 | % 或 元 | 是 |
| 平時費率 | 沒有參加平台活動時的品類費率（原「數值」欄，資料欄位仍是 `value`） | 是 |
| **活動時費率** | 參加平台活動時改收的品類費率（新欄位 `activityValue`） | 否 |
| 最低收費／最高收費 | 兩個費率共用 | 否 |

基本費率、活動費率兩張表沒有「活動時費率」欄，照舊。

## 怎麼填

**momo（Mo+品類費率）**

- 平時費率：填後台「商店規則中心」品類手續費表的**非檔期**費率。
- 活動時費率：填同一列的**檔期**費率。
- 例：保健食品／用品›保健用品 → 平時 12、活動時 13。
- 平台「基本費率」放金流服務費等每筆都收的費用（目前 2%，2027/01/04 起 2.5%，到時改基本費率那一列即可）。

**蝦皮（蝦皮品類費率）**

- 平時費率：填後台費率表的「一般賣家」欄（志遠書局是一般賣家；優選賣家沒有另一套費率）。
- 活動時費率：**留空**。
- 促銷檔期另收的 4% 放平台「活動費率」（不是品類表）。
- 平台「基本費率」放金流服務費 2.5%、免運計畫 6.5% 等每筆都收的費用。

## 毛利怎麼算

毛利表有兩欄：

- **扣基本**＝售價扣 平台基本費率 ＋ 品類**平時費率**。
- **扣基本＋活動**＝售價扣 平台基本費率 ＋ 品類**活動時費率**（沒填就用平時費率）＋ 平台活動費率。

品類費率在每一欄只算一次，不會平時、活動時兩個都加。運費、滿件、優惠券的各個區間跟著所在那一欄用同一組費用（「扣基本」那組區間用平時費率，另一組用活動時費率）。

毛利表上方「活動費率」那一列，品類有填活動時費率且跟平時不同時，會先寫「〈品類〉活動時改 13%」，再列平台活動費用，看得出活動那欄是怎麼算的。

## 留空時

- 活動時費率留空（或舊資料根本沒有這個欄位）＝兩欄都用平時費率，結果和 V0.33.34 完全一樣。
- 所以已經存好的品類不用重填；只有 momo 需要補活動時費率。
- 儲存時空白不存進 JSON；負數或非數字會被擋下（同平時費率的驗證：0 以上、最多 4 位小數）。

## 為什麼不依日期自動切換

momo 的「檔期」不是固定日期，而是商品有沒有報名某個活動；同一天有的商品在檔期、有的不在。網站沒有「這個商品這段時間有沒有報名活動」的資料，用日期猜反而會錯。現在的做法是兩個情境都算出來並排，由看表的人依實際情況看對應那一欄。日後若要依活動報名紀錄切換，需要另外的資料來源，另開需求。

## 資料與相容

- 只在平台規則 JSON 多一個選填欄位：`item_platform_margin_rules.rules_json` 的 `categoryFees[].activityValue`（版本表 `item_platform_margin_rule_versions` 同樣保存）。
- 沒有 migration、沒有新表；`item_platform_fee_categories` 鍵投影只存 id，不受影響。
- 可攜備份照舊包含 rules_json，所以新欄位隨備份還原。
- 權限不變：只有 SUPER_ADMIN 能存平台費率；一般 ITEMS 使用者看不到費率金額。

## 逐檔變更

| 檔案 | 修改 |
| --- | --- |
| VERSION、package.json | 0.33.34 → 0.33.35，BUILD 0 不變 |
| shared/item-online-margin.ts | `PlatformCategoryFee` 加選填 `activityValue`；新增 `categoryFeeForActivity()`（有活動時費率就換掉 value，其餘不變） |
| worker/item/item-platform-margin-rules.ts | 驗證並保存 `activityValue`（選填，同 value 格式；空白不存） |
| worker/item/item-online-margin.ts | 「扣基本＋活動」那組費用改用 `categoryFeeForActivity(categoryFee)` |
| src/runtime/modules/item/PlatformMarginSettings.tsx | 品類表「數值」改稱「平時費率」，新增「活動時費率」欄 |
| src/runtime/modules/item/OnlineMarginTables.tsx | 新增 `activityFeeText()`，「活動費率」列寫出品類活動時費率 |
| scripts/item-online-margin.test.mjs | 活動時費率只影響活動側（含滿件區間）、留空同舊行為、驗證 |
| scripts/item-margin-ui.test.mjs | 活動費率列文字（有填、留空、null、與平時相同） |
| CHANGELOG.md、TODO.md | V0.33.35 條目與部署後待辦 |
| docs/architecture/API_CONTRACT.md、ITEM_MODULE_CONTRACT.md、FINAL_DATA_DICTIONARY.md | 新欄位契約 |
| docs/development/ITEM_MARGIN_PHASE2_DESIGN.md | 使用者定案段落 |
| docs/handoff/README.md、本檔 | 交接入口與本說明 |

## 驗證

- `npm run typecheck` 通過。
- `node --test scripts/*.test.mjs`、`npm run validate:source`：結果見 PR。

## 部署後待辦（需使用者同意才寫入正式資料）

1. SUPER_ADMIN 在商品設定填蝦皮、momo 的基本費率、活動費率與品類費率列。
2. 商品逐一選蝦皮品類、Mo+品類。
3. 打開幾個商品看毛利表兩欄是否合理。

## Claude 審查

（待填）
