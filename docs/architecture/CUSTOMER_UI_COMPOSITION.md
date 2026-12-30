# CY Web Customer UI Composition — Approved Search-Pane Direction

## V0.9.95 表格式單據（2026-11-03，取代下方衝突的排列）

依使用者 2026-11-03 定案（`PROJECT_RULES.md` §5「主檔頁採表格式單據」），客戶主頁面與新增、修改是同一張表，按「修改」原地切換：
- 第一列：客戶編號、客戶簡稱、客戶全稱、統一編號、狀態。統編剛好放 8 碼，其左格線對齊第二列「負責業務」；其餘寬度給全稱。ERP 客戶（使用者 2026-12-30）：第一列加法人別，第二列為分類（型態）、地區（通路）、負責部門、負責業務，第三列為付款條件、發票開立、課稅別、交易幣別，第四列為單據發送方式、預計收款日、資金實現日、收入遞延天數；分類、地區、負責部門的名稱前附 ERP 編號。其他 ERP 欄位收在有外框的「其他 ERP 欄位」，不重複列出上面已有的欄位，也不讓單獨一格自己佔一列（`packSheetRows`，與供應商共用）。網站自建客戶的第二列：分類、地區、負責部門、負責業務（四等分，修改時可選）。
- 聯絡電話與傳真左右並列，各有項次；兩者備註寬度約 2:1。電話不拆分機，輸入後顯示 `(02)2345-6789 #12345`、手機 `0912-345-678`。傳真不限筆數（V0.34.26 取消 3 筆上限，電話與傳真合計最多 50 筆）。有 ERP 資料的客戶，ERP 的電話、傳真、聯絡人、地址固定排在各表第一筆且不能改，網站填的排在後面；與 ERP 完全相同的電話、傳真、地址在同步時自動刪掉網站那筆。
- 聯絡人：姓名、部門、職稱、電話、手機、備註，有項次。地址：郵遞區號、地址、備註，有項次；輸入地址自動帶 3 碼郵遞區號，可改成 6 碼。
- 重要註記：修改時單行、有項次、最多 5 筆；主頁面在黃色提示框同一行接續顯示「1. …　2. …」，放不下整筆換行。
- 相關紀錄三張卡片改為小表格、等高，各顯示最新 5 筆（常用商品依最近加入），「查看全部」在標題右側。拜訪：日期、聯絡人、主旨；報價：日期、商品、價格（多級距分行）；常用商品：品號、品名。
- 「查看全部」開右側抽屜（約一半寬），三個頁籤；清單只列主旨等摘要，點一列在上方表格修改，拜訪紀錄多「主旨」欄（最多 16 字）。報價的新增與修正表單暫維持原樣，隨商品改版一起換成表格。
- 修改紀錄按鈕使用共用 `Icons.history`。

## V0.9.87 operational 呈現修訂（2026-11-02）

以下為目前客戶頁修訂，取代下方歷史 preview 的衝突排列：
- 左側編號與簡稱單行、狀態靠右，直線分隔與中性灰選取。保留 bounded server search 及既有分頁。
- 頂部編號／簡稱／全稱後接統編；分類／地區／負責部門／業務以標籤值同行呈現。電話含分機、備註並與傳真集中；地址獨立整列，保留郵遞區號與備註。
- 有效聯絡人以既有共通表格列出姓名、部門／職稱、電話、手機與備註，手機重排。電話與手機同時存在時均顯示。
- 拜訪／報價／常用商品維持三張 RelatedCard，摘要上限三筆；報價呈現數量單位與前二單價級距，常用商品呈現規格或未建檔分類。完整資料沿用查看全部與新增視窗。無固定卡片內容最小高度，原字級不縮小。
- 現行選客戶會以四個既有 bounded endpoint 載入主檔與三類摘要；此 UI 修訂不改載入、權限、寫入、schema 或共通卡片在其他模組的外觀。



> Status: Desktop-first Customer composition direction approved through UI preview review.
>
> This document defines the first **new-Web** information architecture for Customer. It is intentionally not a reproduction of the Legacy GAS screen, and it does not freeze final colors, typography, spacing, or all Tablet/Mobile details.

## 1. Design intent

Customer is the first real CY Web business screen and therefore sets the reusable master-record pattern for later Item, Contractor and related modules.

The composition optimizes for:

- fast office search and selection;
- high information density without the old desktop-form appearance;
- clear separation between identity/ownership data and contact/address details;
- related records available in context without forcing every history dataset to load at once;
- one shared data/interaction model that can adapt to Tablet/Mobile later;
- keyboard efficiency where it is useful;
- visible status and save state without routine blocking dialogs.

Legacy Customer remains workflow evidence only. Useful field grouping and workflow knowledge may be retained, but the tab strip, fixed-width form rows, old button placement and GAS-specific loading/refresh behavior are not carried forward as layout requirements.

## 2. Approved Desktop workspace model

The approved first Desktop composition uses a **Master–Detail search workspace** rather than a sequence of independent Legacy tabs.

The important refinement confirmed during browser preview review is that Customer search controls belong to the **left Search Pane**, because those controls govern only the Customer result set. They are not a page-wide toolbar and do not govern the selected Customer detail.

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Page title: 客戶管理                              [新增客戶]         │
├───────────────────────┬──────────────────────────────────────────────┤
│ Search Pane           │ Selected Customer                            │
│                       │ header / identity / status / actions          │
│ keyword search        ├──────────────────────────────────────────────┤
│ filters               │ Overview                                     │
│ result count          │  基本資料       負責資訊                       │
│───────────────────────│  電話/傳真      聯絡人                         │
│ Customer result list  │  地址           重要備註                       │
│ no. / short name      ├──────────────────────────────────────────────┤
│ category / region     │ Related records                               │
│ owner / status        │ [拜訪] [報價] [常用品] [動態/歷史]             │
│                       │ bounded list loaded on demand                 │
└───────────────────────┴──────────────────────────────────────────────┘
```

The exact left/right width ratio remains tunable during later browser/device review, but the ownership of search controls is now established:

> **Search / filter / result count / result list are one Search Pane. Detail is an independent Detail Pane.**

This pattern should be reused for later master-record modules where the same interaction semantics apply, rather than rebuilding a page-wide search toolbar per module.

## 3. Search Pane

Desktop keeps Customer search visible while a record is open.

Initial search/filter controls:

- keyword;
- category;
- status;
- region;
- owner department / employee when useful;
- result count;
- explicit clear/reset action.

The result list is a compact `DataView` projection. It should prioritize fields useful for recognition rather than reproducing the Legacy 11-column search table.

Recommended result emphasis:

1. Customer short name;
2. Customer number when assigned;
3. status;
4. category / region;
5. responsible employee or department;
6. optional Tax ID secondary text when useful.

Phone, contact and address do not need permanent full-width columns in the main result list. They remain searchable/detail information when later usage proves that cross-field search is needed.

The Search Pane may remain sticky on Desktop so a user can continue changing Customer selection while reviewing a long Customer detail.

## 4. Customer detail header

The selected Customer header should make identity and current state immediately scannable:

- short name as the primary title;
- full name as secondary identity text when present;
- Customer number if assigned, otherwise a clear `尚未建立 ERP 客戶編號` state;
- status chip;
- category / region summary;
- current owner summary;
- last-updated metadata kept secondary;
- action area for `修改` and other allowed actions.

Technical `customers.id` is not shown to normal users.

Create mode uses the same detail surface rather than opening an unrelated full-screen Legacy-style form.

## 5. Profile sections

The first Desktop detail uses semantic sections rather than one long fixed-width row form.

### A. 基本資料

- Customer number;
- short name;
- full name;
- Tax ID;
- category;
- status.

### B. 負責資訊

- geographic region;
- owner department;
- owner employee.

Geographic region remains separate from individual addresses.

### C. 聯絡方式

- phone rows;
- fax;
- contacts.

Phone and Contact repeated rows use shared editable-list mechanics in edit mode. View mode renders compact readable values rather than disabled inputs everywhere.

### D. 地址

Addresses are repeated rows with postal code, address and note.

Editing an address never silently changes Customer region. A future address parser may offer a suggestion only.

### E. 重要備註

Important notes are visible in normal Customer context and are not hidden behind a special Legacy-only settings modal. Their final visual emphasis should distinguish genuinely important information without making the whole screen visually noisy.

## 6. View mode versus edit mode

CY Web does not imitate the Legacy pattern of rendering every field as disabled input controls during normal viewing.

### View mode

- readable label/value presentation;
- empty values shown deliberately and quietly;
- repeated data rendered as compact rows/cards;
- primary actions remain obvious;
- no disabled-input visual clutter.

### Edit/create mode

- relevant sections switch to shared form primitives;
- same information hierarchy and screen location are retained where practical;
- shared record-editor dirty detection is used;
- `儲存` / `取消` use the shared action pattern;
- field errors appear inline;
- successful save uses non-blocking feedback;
- revision conflict uses the shared 409/conflict handling rather than silent overwrite.

## 7. Related-record area

Visits, Customer+Item Quote history and Frequent Items are contextual Customer data, but are not part of the Customer-detail payload.

The Desktop composition keeps them in a dedicated related-record area in Customer context.

Initial navigation labels:

- 拜訪紀錄;
- 報價紀錄;
- 常用商品;
- 動態 / 歷史 when the concise Audit timeline becomes available.

Only the selected related section is queried on demand. Switching related sections does not reload the Customer master or whole application.

The old term `頁內表單` is not used as the new component identity.

## 8. Add/edit action behavior

- `新增客戶` is a page-level primary action.
- selecting a Customer opens it in the Detail Pane without losing current Search Pane state.
- `修改` is record-level.
- hard delete is shown only when the server confirms the Customer is never-used/deletable.
- Customer-number correction is a controlled meaningful action when it exists, not an ordinary silent field overwrite.
- duplicate Tax ID warning uses the shared confirmation/notice pattern and explicit acknowledgement contract.

## 9. Responsive direction

Desktop is reviewed first, but the structure must remain adaptable.

### Tablet

Likely direction:

- Search Pane may narrow or collapse;
- detail remains the main workspace;
- related records become stacked sections or a local sub-navigation.

### Mobile

Likely direction:

- Search Pane and Detail Pane become sequential views over the same query/selection state;
- profile sections become stacked cards/sections;
- editing may use full-screen or Bottom Sheet patterns depending on field density;
- no separate Mobile business implementation.

These remain direction until later Tablet/Mobile review.

## 10. Explicit differences from Legacy GAS

Do not reproduce by default:

- top-level tabs for `搜尋結果 / 客戶主檔 / 拜訪 / 報價 / 常用品` as separate application states;
- the wide 11-column Customer search table as the only result presentation;
- every view field displayed as a disabled input;
- fixed pixel-width form rows copied from the old HTML;
- separate per-tab Customer header boxes repeating the same identity fields;
- blocking success/update/refresh dialogs;
- loading all Customer-related records with the master by default;
- separate Desktop and Mobile business logic.

Useful Legacy behavior retained/adapted:

- fast Customer search and selection;
- visible Customer identity while working with related records;
- efficient repeated phones/contacts/addresses;
- inline access to Visits, Quote history and Frequent Items;
- strong duplicate Tax-ID warning;
- keyboard efficiency where appropriate.

## 11. Review and implementation boundary

The static browser preview confirmed the high-level Desktop composition and the Search-Pane refinement. The formal React Customer preview is aligned to that direction.

This approval does **not** mean that final visual tokens, exact spacing, Tablet/Mobile layout or all detailed field interactions are frozen.

Protected Customer search/detail/create/update remains gated by Shared Identity browser-session wiring and local/dev Worker+D1 acceptance. Production D1, Worker, DNS and backup resources remain untouched by this UI review.