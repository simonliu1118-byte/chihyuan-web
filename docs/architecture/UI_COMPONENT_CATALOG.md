# CY Web 共用元件與畫面做法（UI Component Catalog）

> 2026-11-04 Claude 整理。給接手 UI 的人（GPT 或其他 AI）：**做任何畫面前先查這份，能用共用元件就用，不准在模組裡另做一份相似元件。**
> 缺元件時：先在 `src/ui/` 加共用元件（或擴充既有元件的 props），再給模組用；不要在模組檔案內寫一次性的按鈕、圖示、表格樣式。
> 規則來源：`PROJECT_RULES.md`、`UI_FOUNDATION.md`、`FORM_FOUNDATION.md`、`CY_WEB_VISUAL_GUIDE.md`。本檔是「目前實作」的地圖，與規則衝突時以規則檔為準並回報。

## 1. 已定案的畫面樣式（使用者逐一確認過）

> **全系統規則：表格在哪裡，就在哪裡改（使用者 2026-11-09）**
> - 畫面上以表格呈現的資料，新增與修改都在**同一個表格的同一個位置**直接輸入（`RecordSheet`、`RecordRows`、`EntryTable`、叫貨的 `OrderingGrid`），每個欄位留在它原本的格子。
> - **不要**另外開一個把欄位一個個往下排的表單（`FormSection`＋直排 `Field`），也不要讓修改畫面的欄位位置跟檢視時不同。
> - **格子就是輸入區**：表格裡的輸入用無框線的 `cy-sheet-input`（游標所在格只出現一圈細框），不要在格子裡再放有框線、圓角的輸入框。`RecordSheet`／`RecordRows` 內即使寫成 `cy-op-input` 也會被共用樣式改成無框（V0.16.1）。格內小表格用 `InlineGridField`。
> - 視窗裡的表單同樣用 `EntryTable` 排成表格。只有手機寬度由共用元件自動換排法。
> - 舊模組還有直排表單的，隨各自的表格式改版工單一起改掉（見 TODO「其他主檔改成表格式單據」）。

| 樣式 | 範本（照著做） | 重點 |
|---|---|---|
| 表格式單據（主檔明細／新增修改） | 客戶 `CustomerOperationalPage.tsx`（V0.9.95 起） | `RecordSheet`＋`RecordRows`；檢視與修改同一個版面，修改時格子變輸入框；第一列自動帶出空白列。各列盡量共用同一格線（例如 `repeat(6,minmax(0,1fr))`），用 cell 的 `span` 跨欄，讓上下線條對齊；表頭上的小控制項（例如「同戶籍地址」）用 `headExtra`（人事資料單，V0.18.4）；外部系統來的唯讀列用 `RecordRows` 的 `fixedRows` 排在最前面（客戶的 ERP 電話、地址，V0.34.26） |
| 表格式彈窗表單 | 售後維修 `StoreRepairs.tsx` 新增維修單（V0.10.16）、`StoreRepairPrintSettings.tsx` | 一個 `EntryTable` 包全部欄位；表頭列＋輸入列交替；用 colgroup 細網格＋`colSpan` 讓每列依內容配寬度；**不要上半表格、下半一般表單混用** |
| 設定清單（分類、狀態、部門、工作日誌類型／平台、計分參考列） | `SortableSettingsTable.tsx`（欄位由 `LookupSettingsTable.tsx`／`ModuleSettingsPanel.tsx` 提供） | 握把＋項次（不用數字排序欄、不顯示代碼），拖放（手機觸控拖拉）／握把鍵盤 ↑↓ 立即儲存，不放上移下移按鈕；列上直接編輯、表尾新增；操作欄含修改、停用／啟用（停用列變淡＋「停用」膠囊）、刪除（只給未被使用的）；手機仍是一列一筆，其他欄排第二行，不用 `cy-rt` 卡片（使用者 2026-12-22） |
| 人事假別順序 | `HrLeaveTypeSettings.tsx` | 欄位多、仍用對話框編輯；只有順序改為握把拖拉＋項次，手機一列一筆（第二行灰字） |
| 選顏色 | `ui/forms/ColorSwatches.tsx` | 小畫家式色塊（無文字）：「無」斜線格、固定色、最後一格「自訂」原生顏色選擇器；`onChange` 只在選定時呼叫。日誌平台用列上「修改顏色」按鈕，在按鈕下方開浮動視窗 `.cy-color-popover`（比照門市訂購選日期，不用置中 `Dialog`），點了立即儲存；點外面、Esc 或再點按鈕關閉；手機限寬換行 |
| 自訂顏色膠囊 | `StatusChip color=…`（`ui/primitives/chip-tones.ts`） | 一律刷淡：淡底、同色邊框、同色系深字（深色主題淺字），對比至少 4.5:1 |
| 左側清單的一列 | `ResultRow`（`src/ui/data/ResultRow.tsx`，V0.34.23） | 電腦、手機同一個元件，模組只給內容：`lead` 日期／編號、`name` 名稱、`extra` 補充（兩個值上下疊放）、`status` 標籤或 `category` 灰字、`sub` 第二行（只有瑕疵）。名稱 14 粗體，其餘 12，疊放與擠字標籤 11；日期編號黑字、補充灰字；列高 36／手機 44（兩行 52／56）；右欄固定 62 置中；名稱太長先縮成兩行，再不夠才「…」。名稱前的小標籤只放 ERP 品名自帶的 `<標籤>`，自成一欄、垂直置中，名稱第二行不跑到標籤下（V0.34.28）；分類放不下一行時分兩行，上多下少、優先在「/」後斷開（`category-lines.ts`）；網站自己的「停用」放右欄。不得自己排清單列或覆寫樣式（`scripts/list-row-shared.test.mjs` 會擋）；量測與截圖用 `scripts/visual/list-rows-capture.mjs` |
| 左側清單上方的工具區 | `ListTools`（`src/ui/data/ListTools.tsx`，V0.34.34） | 固定兩列、三等分，電腦手機同一種排法：第一列新增（一格，可省略）＋搜尋；第二列最多兩顆篩選＋筆數。按鈕高 32／手機 40。目前客戶、商品、銷售工單、瑕疵、工作日誌、代工單、對帳單、協力廠商、BOM、人事、供應商、叫貨、門市盤點已用；整頁寬的表格加 `wide`（電腦一列、手機兩列；門市顧客訂購、黑名單、售後維修，V0.34.39），次要操作放 `extra`（筆數旁），其他模組逐一談定後改用；新清單一律用它，不再用 `DataViewToolbar`。篩選有作用時按鈕變藍並顯示項數 |
| 選項多的清單篩選 | `FilterMenu`（`src/ui/data/FilterMenu.tsx`，V0.34.34） | 左邊類別、右邊只列那一類；有 `label` 的組自成一列、可整組勾選、組間有線；`selectAll` 在上方多一個全選。只有一個類別時不顯示左邊（例：商品標籤）；該類別又只有一組時一項一列，選項右邊可放筆數（例：工單狀態）。複選、立即生效 |
| 清單的狀態、期間篩選 | `FilterMenu`＋`statusSection`（`src/ui/data/list-filters.tsx`，V0.34.37） | 固定順序：**左邊「篩選」、右邊「全部…」切換（`CycleButton`）**。狀態可複選、保留顏色、右邊筆數；沒勾時列哪些由模組決定（瑕疵不含作廢、人事另有「僅顯示在職／顯示全部」切換，預設僅在職）。**清單有日期就給 `period`**，視窗左邊多「期間」，用共用 `DateInput` 選起訖日期，由伺服器篩選。同檔的 `ACTIVE_SCOPES`／`inActiveScope` 給有停用的主檔搭配 `CycleButton`：使用中 → 已停用 → 全部。搜尋框提示字要寫出實際能搜尋的欄位，用詞與其他頁一致（例：員工編號，不寫工號） |
| 兩三個選項輪流切換 | `CycleButton`（`src/ui/data/ListTools.tsx`，V0.34.34） | 按一下換下一個，下方小點表示第幾個（例：全部客戶／有客戶代號／無客戶代號） |
| 狀態燈號 | `StatusLight`（`src/ui/primitives/StatusLight.tsx`，V0.34.34） | 色點＋必填狀態名稱。清單用 `ResultRow` 的 `light`；同一列可用 `box`（方框短字，寬 46）與 `attention`（資料要補，橘字 `--cy-attention`） |
| 一般資料表 | `.cy-op-table`（app.css） | 項次欄、精簡內距；需要展開時用同表格內展開（見修改紀錄 `ChangeLogList`） |
| 表格外觀 | `src/app.css`「表格外觀」一段 | V0.35.4（使用者 2026-12-29）：全站表格同一種外框、格線、標題、斑馬紋、滑過與選取顏色，只在這一段決定，模組不得自訂；`scripts/table-look-shared.test.mjs` 把關。一筆佔好幾列時每筆一個 `tbody`、表格加 `cy-group-table`；固定欄底色用 `var(--cy-row-bg)`。純檢視的表格都有斑馬紋（含毛利表、手機 `CompactTable`）；填寫用的 `EntryTable`、`OrderingGrid`、設定表與班表不加，大陸採購維持依刷卡單分色 |
| 唯讀作業清單 | `ListTable`（`src/ui/data/ListTable.tsx`） | V0.35.4：和門市、叫貨清單同一套外框、格線、斑馬紋、列高；財務三頁使用。手機用 `CompactTable` |
| 作業清單（叫貨、門市各頁） | `OrderingGrid`、`.cy-ordering-grid`、門市 `store.css` | 叫貨與門市樣式使用者已定，不要動，除非使用者點名 |
| 列印 | `store-repair-print.ts` | 產生獨立 HTML，用隱藏 iframe 叫瀏覽器列印視窗；只用黑線、不用底色（點陣式／熱感紙）；`@page size` 指定紙張；店名、電話等業務資訊一律從設定讀，**不得寫死在程式碼**（repo 是 public） |

**清單一律優先用共用元件（使用者 2026-12-27）：** 之後任何地方要用到清單，先從下列元件選，不自己另外排：

1. 左側清單、整列點進去看的清單 → `ResultRow`。
2. 多筆同欄位要對照 → 電腦 `.cy-op-table`、手機 `CompactTable`；作業明細 → `OrderingGrid`。
3. 首頁摘要、選擇清單等其他可點的列 → `ListRow`。

共用元件少一種排法時，先擴充共用元件，讓所有清單一起受惠；真的不適用才另外做，並在程式碼註解與本目錄寫明原因。

## 2. 共用元件清單（`src/ui/`）

### 表單
- `forms/Field.tsx`：`CheckField type="radio"` 可讓互斥選項沿用共用欄位外觀，預設仍為 checkbox。
- `forms/Field.tsx`：`Field`（每個輸入都要包；表格格子內用 `presentation="cell"`）、`CheckField`（勾選框，**不要用原生 `<label>`**，測試會擋）、`FormSection`、`RequiredRows`。
- `forms/EntryTable.tsx`：`EntryTable`、`EntryHeading`（必填星號用 `required`）、`EntryFields`（視窗內少量列式欄名／編輯格，仍自動以 `Field presentation="cell"` 包每個欄位）。表格式表單的共用外框，修改不另長出直排表單。
- `forms/RecordSheet.tsx`：`RecordSheet`、`RecordRows`（`hideWhenEmpty`；檢視模式空值顯示「—」）。
- `forms/TimeInput.tsx`：所有時間輸入（24 小時 HH:MM），不要用原生 `type="time"`。
- `forms/DateInput.tsx`：所有日期輸入（YYYY/MM/DD）；`precision="month"` 為共用 YYYY/MM 年月選擇模式，對外值是 YYYY-MM。日期可為「無」時，旁邊放 `CheckField label="無日期"`。
- `forms/PhoneInput.tsx`：`PhoneInput`（輸入）、`PhoneText`（顯示）、`PhoneEntryInput`／`phoneEntryColumns`（含分機欄）。電話一律用這組。
- `forms/Switch.tsx`：視窗內「一列一項」的開／關開關（整列可按，右側開關鈕；`indent` 用於附屬子項目，例：帳號與權限「個人調整」視窗的系統／模組權限）。表格內的狀態用 StatusToggle，不要混用。
- `forms/StatusToggle.tsx`：狀態按鈕，啟用時顯示綠色「啟用中」，按一下變灰色「停用」；設定表的「狀態」欄用它（`SortableSettingsTable` 例外：停用／啟用是操作欄圖示）。
- `forms/PresetTextInput.tsx`：預設選項＋「其他」自填（例：付款條件、發票開立；選其他沒填就存「其他」）。
- `primitives/TextInput`、`TextArea`、`SelectField`、`SegmentedControl`（2–4 個互斥選項）。
- `primitives/GroupedNumber.tsx`：千分位數字顯示（V0.33.6）。逗號由樣式用 `::before` 畫，選取複製得到不含逗號的數字；非純數字原樣輸出。商品明細與毛利區的庫存、售價、進價、毛利金額使用它。
- textarea 不可手動拉大，會隨內容自動長高（`foundation/text-autosize.ts` 全域安裝，不用另外處理）。
- 鍵盤：每個資料輸入 `<form>` 必須 `onKeyDown={enterAdvancesFields}`（或 `enterAdvancesThenSubmits`），查詢表單用 `role="search"`。`scripts/form-keyboard.test.mjs` 會檢查。中文輸入法組字中的 Enter 要忽略（`isComposing`）。

### 按鈕與圖示
- `shell/ThemeSwitch.tsx`（V0.34.27）：深淺色切換只是 CYID 共用元件 `<cy-theme-switch>` 的 React 包裝，放在帳號選單內（電腦版顯示在按鈕左邊、手機版在「外觀」列）；登入頁仍用 `foundation/ThemeToggle.tsx`。
- `shell/SideNav.tsx`（V0.34.27）：左邊目錄、手機滑出選單與 ≡ 按鈕只是 CYID 共用元件 `<cy-side-nav>`、`<cy-nav-toggle>` 的 React 包裝（同源轉送 `/_cyid/ui/side-nav/v1.js`、執行時載入）；尺寸、間距、顏色鎖在元件內，CY Web 不得另寫樣式。新增模組時在 `shell/navigation-icons.ts` 加自己的線條圖示。品牌區 `brand="suite"` 只給 CY Web；其他網站一律上方「志遠 ChihYuan」、下方主標題。
- `shell/SideNav.tsx`（V0.35.13）：只有「業務模組」分組設 `sortable`，按標題右邊的小按鈕才進入排序；順序由 `runtime/navigation/navigation-order.ts` 讀寫。其他分組與其他網站不提供排序。
- `shell/AccountMenu.tsx`（V0.34.7）：右上角帳號選單只是 CYID 共用元件 `<cy-account-menu>` 的 React 包裝，元件由 Worker 以 IDENTITY 同源轉送 `/_cyid/ui/account-menu/v1.js`、執行時載入；外觀（頭像、角色色彩、五字寬、下拉寬度）鎖在元件內，CY Web 不得另寫樣式或複製程式。選單項目須在元件定義後設定（V0.34.9）。所有接 CYID 的網站共用同一元件（CYID `docs/SHARED_ACCOUNT_MENU.md`）。
- `actions/Stepper.tsx`（切換膠囊，V0.34.5）：「上一個／下一個＋目前位置」一律用它，例如審稿「‹ 第 4／5 則 ›」。淺灰圓角膠囊、沒有外框，手機上高 36px、箭頭各 40px 寬，比 44px 方框好按；不要再做兩顆獨立方框箭頭。`MonthPicker` 外側箭頭用同一組樣式（`cy-stepper`／`cy-stepper-arrow`）。
- `actions/IconButton.tsx`：表格內操作一律用它（`variant="table"`，危險操作 `tone="danger"`，展開用 `expanded`/`controls`）。
- `actions/icons.tsx`：`Icons.*` 唯一圖示來源（edit、cancel、back、history、camera、print、check、close、add、remove、retry、verify、chevronRight、grip、settings、eye、wrench、undo）。**新圖示加在這裡**，不要在模組內寫 inline SVG。
- 一般按鈕：`cy-op-button`（`primary`、`compact`；`quiet` 透明文字按鈕；`soft` 淡底色無框，用於列內次要動作，例如「指定結案」「移除」「修改」「載入更多」）。`quiet` 只留給本來就該像文字的地方：返回連結、工具列切換、展開／收合、灰底標題列上的按鈕（灰底上 `soft` 會看不出來）。不要再新增沒有底色也沒有框的一般按鈕。
- 卡片／面板標題列上的小動作（「查看全部 ›」「＋ 新增待辦」）：`cy-op-button mini soft cy-header-action`（主動作用 `mini primary cy-header-action`），22px 高，不撐高標題列（2026-11-09）。
- **明細標題列的按鈕**一律用 `RecordActions`（V0.35.9，使用者 2026-12-30），順序固定：`erp`（ERP操作）│ `view`（匯出、附件）│ `danger`（刪除、作廢）→ `children`（修改 → 下一步）。沒有的組不顯示；主色只有一顆，放最右邊。
- **會叫公司電腦向 ERP 查資料的功能**收進 `ErpMenu`（「ERP操作 ▾」），第一下只打開選單；項目名稱用「立即同步」和「查…」。手機放在「返回」列（`MasterDetailBack trailing`）。例外：商品庫存數量旁的「即時庫存查詢」刻意直接顯示，給同仁快速使用。
- **修改紀錄**最少用，放明細最下方：`RecordMeta`（「最後修改…」＋「查看修改紀錄」按鈕），不放標題列。
- 手機明細頁的 ⋯ 可放在「返回」列最右邊：`MasterDetailBack trailing={<OverflowMenu …/>}`（V0.34.17，叫貨單採用），不在標題下另佔一行。
- 浮出選單與提醒視窗必須留在畫面內：⋯ 一律用共用 `OverflowMenu`（依畫面定位），不要自己寫 `position:absolute; right:0` 的下拉。
- 整列刪除線：在 `<tr>` 加 `cy-row-struck`（整列一條橫線、文字變灰），用於已移出的黑名單、已指定結案的叫貨品項等「保留顯示但已失效」的列。忙碌中的按鈕用 `feedback/usePendingAction`。
- 展開箭頭：`data/ExpandToggle.tsx`（全系統共用；`variant="down"` 用於預設向下的展開箭頭）。

#### 操作欄規範（2026-11-30 依使用者要求訂定，所有表格必須遵守）
- 共用元件：`actions/RowActions.tsx`（`RowActions`、`RowActionSlot`、`rowActionsWidth(n)`、`EXPAND_COLUMN_WIDTH`）。不要再自己寫 `cy-xxx-row-actions` 容器。
- **展開箭頭不放操作欄**：放在表格最左邊的獨立欄（欄寬 `EXPAND_COLUMN_WIDTH`，表頭留空並加 `aria-label`），在項次左邊。
- 操作欄是最後一欄。**預設用圖示（`IconButton variant="table"`，有即時 tooltip）；只有圖示難以分辨或難以理解的動作才用文字按鈕（`RowTextButton`，目前：「指定結案」）。**
  - `RowTextButton`（`cy-op-button danger cy-row-text-button`，24px 高、`--cy-fs-xs`、不折行）永遠放最右，沒有時用 `<RowActionSlot text/>` 佔位；欄寬用 `rowActionsWidth(圖示數, 文字按鈕數)`。
  - 「取消訂購」「取消維修」「取消發料」「取消交貨」「銷假」用圈叉圖示（`Icons.cancel`＋`tone="danger"`，tooltip 寫動作名稱）。
- **每個圖示按鈕都要有說明提示，滑鼠滑過立刻顯示**（不用瀏覽器 `title`，它要停 1～2 秒）：用 `IconButton`／`ExpandToggle`／`ReorderHandle`／`OverflowMenu` 會自動帶 `data-tooltip`；自己寫的圖示按鈕要加 `data-tooltip="說明"`（`ui/feedback/instant-tooltip.ts` 全站已安裝）。說明只寫動作（例「修改」「取消登記」），淺色小卡片；常用圖示由 `IconButton` 自動帶（修改、刪除、撤回、操作紀錄…），特殊動作用 `tooltip` 傳兩到六字；完整對象描述放 `label`（給螢幕閱讀器）。
- 圖示意義固定：`remove`（垃圾桶）只用於刪除；撤回、取消登記用 `undo`（返回箭頭）；`cancel`（圈叉）＝取消／撤銷某筆業務（取消訂購、取消維修、取消發料、取消交貨、銷假，一律 `tone="danger"`）。**刪除一律垃圾桶（`Icons.remove`＋`tone="danger"`），不用圈叉。**圖示真的看不出意思的動作才放文字按鈕，不要硬套相近圖示。
- 圖示順序固定：① 前往／查看關聯（例：查看維護、照片）→ ② 修改 → ③ 其他資料動作（例：補填財產編號、列印）→ ④ 操作紀錄（history）→ ⑤ 刪除（`tone="danger"`，永遠最後）。
- 某列沒有某個動作時用 `RowActionSlot` 佔位，**整欄每列的圖示要上下對齊**；只有權限決定整欄都沒有的動作才省略。
- 欄寬一律 `rowActionsWidth(圖示數)`（V0.31.0 起最小 56px，只有一顆圖示時表頭「操作」也不會被截成「操…」）；表格要留一欄（通常是名稱）不給寬度，讓它吃掉多餘空間，操作欄不會被撐寬。
- **任何欄位內容都不可貼著格線**：靠左或靠右也要留至少 6px 內距（文字、勾選框、分段按鈕、狀態按鈕都一樣）；只有整格輸入框（`cy-f-cell`）可以撐滿，因為輸入框本身有內距。只放狀態按鈕或圖示的欄位置中，表頭也置中。
- 啟用／停用不是操作：用 `forms/StatusToggle.tsx` 放在獨立的「狀態」欄。
- **日期、時間、金額、電話一律不折行**：儲存格加共用 `cy-nowrap`（`ui/forms.css`；人事設定表用 `cy-hrs-time`），欄寬要夠放下整串；表頭太長就縮短並用 `title` 補全稱（例：「起算週一」`title="雙週起算週一"`）。
- 視窗裡的表格同樣適用；新增按鈕放在表格上方右側（`＋ 新增xx`），不塞在操作欄表頭；儲存／取消用 `Dialog` 的 `footer`，不要放在會捲動的內容裡。

### 清單與資料
- `data/DataViewToolbar.tsx`：清單上方工具列（搜尋＋左側切換＋右側動作按鈕）。
- `forms/SearchInput.tsx`（V0.34.39）：全站搜尋框。有字時最右邊有小 X 可清空，電腦手機相同；`ListTools`、`DataViewToolbar` 已內建，其他地方直接用它，不寫 `<input type="search">`（可輸入選單 `OrderingSourcePicker` 除外）。**搜尋會向資料庫查時給 `wait`**（`ListTools` 是 `search.wait`，V0.34.42）：停頓後才呼叫 `onChange`，時間只定義在 `forms/search-wait.ts`；資料已在畫面上的清單不給。
- `data/StatusFilter.tsx`：狀態篩選籤（含數量、色點）。「全部／未結案」切換用 `CycleButton`。
- `data/DataPagination.tsx`、`data/useLoadMore.tsx`、`data/DataView.tsx`。
- `primitives/StatusChip.tsx`：狀態膠囊（tone：info／warning／success／danger／neutral；V0.34.13 起可傳 `color` 以自訂底色顯示，例如工作日誌平台，文字依對比自動黑／白）。客戶狀態用 `customer/StatusName.tsx` 的 `StatusPill`／`StatusPicker`。
- `pickers/EntityPicker.tsx`：選客戶／商品等主檔。

### 彈窗、抽屜、回饋
- `overlays/Dialog.tsx`：`Dialog`（精簡框、右上 X 圖示）、`Drawer`（右側抽屜，客戶頁為 380px）、`BottomSheet`。不要巢狀面板。`closeOnBackdrop`：點外面關閉，只給純導覽面板用，表單視窗不開。手機模組選單（V0.30.18，使用者 2026-12-05，取代 V0.27.0 的「人事 ▾」底部圖示格）：頂端列左側無外框三條線 ≡，按下由左側滑出選單（約 0.2 秒，收回也有滑動），內容與桌機左側欄相同，頂端是 CY 標誌（回首頁）與 ✕，第一列是「首頁」；點遮罩、✕、Esc 或選了模組就收回。標題只顯示模組名，不加 ▾。選單在 `AppShell` 內自行實作，不用 `Drawer`／`BottomSheet`。
  - **寬度一定要指定 `size`**（2026-11-09 盤點後定）：V0.27.0 起寬度規則（使用者 2026-11-24）：`small` **400px**＝確認、理由、單一欄位；`medium` **560px**（未指定時的預設）＝一般表單，約 6 個欄位以內，表單不要被撐得比內容寬；`large` **860px**＝只給多欄表格或明細（清單、審核表、列印預覽）。一般表單不要用 `large`；欄位多於 6 個才考慮 `large`，且表單格優先用 2 欄（`EntryFields columns={2}`）。V0.31.0 起，維修單、月度待辦設定、出機單、過去盤點紀錄都使用標準 large；登記到貨（共用元件，兩個品名欄）保留 1080px；small 表單欄位達 4 個以上改 medium。V0.18.2 起 `size` 是必填（TypeScript 會擋），`Drawer`／`BottomSheet` 例外。只有內容真的需要時，才在該視窗 class 加專屬寬度，而且**一定要寫成 `.該視窗class > .cy-dialog-surface`**（子層選擇器）；寫成空白（後代選擇器）會把在它裡面開的確認框、理由框一起撐寬（2026-11-10 BOT 退回理由變 1040px 的原因）。
  - **footer 按鈕一律靠右；次要在主要左邊、危險最右；只有說明文字可靠左。**（V0.31.0；`.cy-dialog-footer` 預設 `justify-content:flex-end`，按鈕包在 `cy-dialog-action-row`。）
  - **疊層彈窗**：第二層彈窗開啟時，第一層不可露在底下。確認框（`ConfirmDialog`／`useConfirmation`）與理由框（`useFormPrompt`）帶 `cy-stack-top`，開啟時 CSS 自動隱藏其他彈窗；自己開的第二層彈窗，第一層改成 `open={!second}` 或 `條件&&!second`（狀態留在父層，回來時輸入不會消失）。
- `overlays/ConfirmDialog`、`useConfirmation`、`useFormPrompt`（要理由的確認）。
- 有未儲存變更的畫面：`foundation/useUnsavedChangesGuard`；設定視窗關閉前自己確認（見 `ModuleSettingsPanel`）。
- `feedback/FeedbackProvider`：`useFeedbackMessage`＋`FeedbackBanner`（頁面訊息）；`Loading`；`ToastRegion`。
- 設定存檔後通知其他畫面重抓下拉選單：`runtime/modules/settings-events.ts`（`SETTINGS_SAVED_EVENT`、`useSettingsSaved`）。

### 版面與關聯
- `layout/MasterDetail.tsx`：左清單＋右明細。
- `records/RelatedCard.tsx`、`related/RelatedRecordPanel.tsx`：明細下方關聯卡片（客戶頁三張卡片三等分）。
- `foundation/format.ts`：`formatDate`、`formatDateTime`、`formatPerson`、`formatItem`（顯示格式統一用這些）。

### 門市共用（`runtime/modules/store-workflow/`）
- `StoreFields.tsx`：`ContactCells`（電話1／電話2／LINE，可用 `spans` 跨欄）、`HonorificCell`、`Reason`。
- `StoreMilestoneFields.tsx`：`StoreMilestoneButton`（流程格「登記」與日期戳記，訂購與維修共用）、`StoreMilestoneDateFields`。流程格內改日期一律用 `.cy-store-date-popover` 格內小視窗（照顧客訂購／售後維修寫法），不開整個對話框。
- 操作紀錄：`StoreOperationHistory.tsx`（顯示，欄名中文對照也在這）＋`shared/store-history.ts` 的 `changedFields`（只列有變動的欄位）；新模組的紀錄照這組做。
- `StoreWorkflowActions.tsx`：`storeWorkflowActions`（修改／取消／退回／紀錄 四個圖示）。
- `StoreShippingFields.tsx`、`StoreOperationHistory.tsx`、`StoreNoteInput.tsx`。

## 3. 做畫面時的固定做法

1. **欄寬要設計**：表格用 `<colgroup>`；短值（日期、狀態、項次、按鈕）固定寬度，長文字欄吃剩餘寬度；文字欄靠左，項次／狀態／日期／按鈕置中（表頭跟著內容對齊）。做完要截圖檢查不截斷、不重疊。
2. **檢視時空欄位也顯示**（除了使用者指定可隱藏的，例如備註）。
3. **必填只標使用者指定的欄位**；其他一律選填。
4. **長度限制**放在 `shared/*.ts` 的 `*_LIMITS` 常數，前後端共用。
5. **下拉選項來自設定**時，存檔後要能立即更新（`useSettingsSaved`）。
6. **不要寫灰色說明小字**（V0.10.12 已全系統刪除）。
7. 版號：AI 可升 Y（`REPOSITORY_RULES.md` §6）；每次改版更新 `VERSION`、`package.json`、`CHANGELOG.md`。
8. 新資料表或欄位：migration＋`worker/backup/portable-backup.ts` 的 `CURRENT_MIGRATION`＋`worker/backup/schema-columns.ts`＋`scripts/validate_schema.py`；資料意義改變才需要 `UPGRADES`。
9. 驗證：`npx tsc --noEmit -p .`、`npm run validate:source`、`node --test scripts/*.test.mjs`、`npm run validate:d1:local`，並以實際元件截圖給使用者看過再合併。

## 4. 還沒共用化、接手時優先做的

- 主檔明細頁標題列（客戶頁的編號／名稱／狀態膠囊）與「關聯卡片＋抽屜」：商品、瑕疵、報價改版時抽成共用元件，不要各模組複製客戶頁的程式碼。
- 舊彈窗（修改紀錄、報價新增／修正、商品單位換算、人事各對話框）統一改成表格式彈窗（見 `TODO.md`）。

## 5. 各模組的範本（照著做，不另做元件）

> 2026-11-09 由逐版紀錄整理而成；各版細節見 CHANGELOG 與各模組架構文件。

| 範圍 | 照哪裡做 | 用到的共用件與重點 |
| --- | --- | --- |
| 售後維修內的子頁（門市送修／出機紀錄／定期維護） | `StoreAfterSales`、`StoreEquipment` | 一組 `SegmentedControl` 切換子頁。<br>新增／修改用 `EntryTable`＋`Field`。<br>到訪日期用 `StoreMilestoneButton`、`StoreMilestoneDateFields` 和格內小視窗。<br>`OpenOnlyToggle` 可傳 `openLabel`（例：「顯示未完成」）。 |
| 月份矩陣 | `StoreMaintenanceMatrix` | `cy-ordering-grid` 雙層表頭、客戶固定欄。<br>格內放 `IconButton` 圓圈／警示，或 `StoreMilestoneButton` 實際日期。<br>游標分頁共用 `store-workflow/useStorePagedList`，不背景輪詢。<br>規格見 [STORE_EQUIPMENT_MAINTENANCE.md](STORE_EQUIPMENT_MAINTENANCE.md)。 |
| 紀錄串視窗 | `StocktakeRecordsDialog` | `Dialog`＋`cy-op-table`＋`ExpandToggle`。<br>展開區共用 `StoreHistoryChain`（與門市訂購相同），由舊至新串接。<br>只有明確「關閉」按鈕。 |
| 總覽＋卡片＋時間軸頁 | `BotCenterPage` | `cy-op-panel`。<br>狀態用 `StatusChip`，篩選用 `StatusFilter`。<br>溢出的內容用 `ExpandToggle` 展開。<br>退回理由用 `useFormPrompt`，確認用 `useConfirmation`。<br>統計由 Worker 計算，只做輕量輪詢。<br>規格見 [BOT_CENTER.md](BOT_CENTER.md)。 |
| 小型設定視窗 | `BotPushSettingsDialog`、新增 BOT | `Dialog` 包一個 `EntryTable`（左表頭、右輸入，`Field presentation="cell"`）。<br>明確取消／儲存。<br>密鑰類欄位不回填原值。<br>需要專屬寬度時只加在該視窗的 class 上。 |
| 手機版 | `OrderingPage`、`ErpItemQueryPage`、`AppShell` | 與桌機共用同一個元件和資料流，只用限定範圍的 CSS 改排版。<br>• 多筆資料依「手機版面選擇」四選一，禁止一筆一張大卡片。<br>• 頁籤用 `cy-op-tabs`，手機可左右捲動。<br>不另做手機專用編輯器、查詢狀態或 API。<br>主題切換只由 `ThemePreference` 管理。 |
| 年月輸入 | `DateInput precision="month"` | 對外的值是 `YYYY-MM`，不要另做年月選擇器。 |
| 互斥選項 | `CheckField type="radio"` | 外觀與勾選框一致。 |
| 複選膠囊、色盤 | `CheckField pill={{color}}`，外層 `.cy-chip-row` | 保留原生勾選框／單選（鍵盤、讀屏可用），已選時填滿指定顏色。唯讀顯示用 `StatusChip color`。 |
| 首頁、公告、待辦、鈴鐺 | `HomePage`、`AnnouncementsPage`、`MyTodosPage`、`NotificationBell` | 首頁只做摘要與導覽，新增／編輯都到正式頁。撰寫用 `EntryTable`。鈴鐺清單有固定高度捲動，只連到正式頁。規格見 [HOME_HUB.md](HOME_HUB.md)。 |

## 6. 手機版（V0.14.0 起，全系統共用）

**規則：手機寬度只有一個標準 820px（`useCompactLayout()` 與 CSS 相同），只改呈現，不改任何業務邏輯、API、存檔規則。各模組不再自己寫手機 CSS；需要的排法缺了，就加到 `src/ui/mobile/`。** 樣式集中在 `src/ui/mobile/mobile.css`。

| 用途 | 元件 | 手機上的樣子 | 桌機 |
| --- | --- | --- | --- |
| 模組的子頁（門市、叫貨、人事…） | `ModuleSections` | 一律在上方的頁籤（可帶數量徽章），放不下時左右滑；**不用底部分頁**（會壓到手機底部系統手勢橫線，容易誤按，2026-11-09） | 原本的 `cy-op-tabs` |
| 左側清單的每一列 | `ResultRow`（見第 1 節） | 與電腦同一列，高 44、多箭頭 | 高 36 |
| 其他可點的列（首頁摘要、叫貨草稿來源、BOT 待審、帳號） | `ListRow` | 標題、副標、右側值或 `StatusChip`、箭頭 | 相同，選取時藍色左邊條 |
| 搜尋與篩選 | `DataViewToolbar`（`filters`、`activeFilterCount`） | 搜尋占一整列；篩選收進「篩選」按鈕開的下方面板 | 不變 |
| 主要動作 | `ActionBar` | 固定在畫面最下方、等寬大按鈕（留出系統手勢區） | 靠右一列 |
| 次要動作 | `OverflowMenu`（⋯） | 同桌機；點外面或 Esc 關閉 | 同 |
| 對話框 | `Dialog`（不用改呼叫方式） | 自動變成從下方滑出的面板；表單底部 `cy-op-form-footer` 固定在面板底部 | 不變 |
| 表格式表單 | `EntryTable`（不用改呼叫方式） | 自動變成「欄名｜內容」逐列；必填欄名帶＊ | 不變 |
| 小視窗表單 | `RecordSheet labels="left"` | 左欄名、右輸入，一欄一行（使用者 2026-12-29）；用於 `Dialog size="small"`。加 `pairs` 為一列兩個項目，用於 `size="medium"`，整列的項目給 `span: 2` | 一欄一行；`pairs` 為兩欄並排、欄名在上 |
| 主檔單據 | `RecordSheet`、`RecordRows` | 「欄名｜內容」；子表檢視時為緊密表格（`RowColumn.phone` 設定列上欄位），修改時每列一個輸入區塊，刪除在項次那一列 | 不變 |
| 寬表格（舊，禁止新用） | **手機不可再用**，改用下方 `CompactTable`；現有 `cy-rt` 只留在桌機分支，`scripts/phone-no-cards.test.mjs` 會擋下新用法。原用法：在 `<table>` 加 `cy-rt`，每個 `td` 加 `data-label`；可選 `data-priority="title"`（卡片標題）、`"wide"`（整列寬）、`"hide"`（只在桌機顯示） | 每列變一張兩欄卡片 | 不變 |
| 手機緊密表格 | `CompactTable`（`src/ui/data/CompactTable.tsx`）：`columns` 欄名一次、`rows` 一筆一列；`lines` 多品項合併儲存格；`actions` 每筆固定操作列（操作不可放進展開內容）；`details`／`expansion` 按 › 展開；`below` 操作紀錄；`summary` 加減項與合計；`attributes` 每筆的 data-*（拖曳目標）；`head` 欄頭控制項（全選）；`onSelect`「選一筆」的清單點整列 | 多筆同欄位、要上下對照的手機清單用這個，不可再用一筆一張大卡片（V0.34.18）；點進去看的清單維持 `ListRow`，欄位超過一列放得下時把次要欄位移到 `actions` 列或 `details`；頁面以 `useCompactLayout()` 切換，操作與規則和桌機表格共用同一個函式；桌機是圖示的操作，手機也用圖示 | 桌機維持各頁完整表格 |
| 手機版面選擇 | 依 `PROJECT_RULES.md` §4：禁止一筆一張大卡片，依內容四選一：(1) 多筆同欄位要對照 → `CompactTable`；(2) 整列點進去看的清單 → `ResultRow`（非左側清單用 `ListRow`）；(3) 一筆多個輸入欄 → 格線輸入區塊（例：出勤登打、工作日誌計分）；(4) 只有一筆 → 「名稱／數值」兩欄表格 | 新頁面與改版都先選版面再做；操作固定在列上，不可藏在展開內容（V0.34.20） | 桌機維持各頁完整表格 |
| 列排序 | `useRowReorder`（`src/ui/actions/useRowReorder.tsx`）：`handle(id,name)` 手把、`rowProps(id)` 桌機列、`target(id)` 手機列的 `attributes` | 可排序的表格一律「項次＋手把」，不用數字排序欄，也不放上移／下移按鈕；滑鼠、觸控、方向鍵都由它處理 | 頁面負責順序與儲存 |
| 寬表格（清單式） | `cy-rt cy-rt-list`：`data-priority="title"` 第一行左、`data-rt="end"` 第一行右、`data-rt="meta"` 第二行左（手機專用的摘要格，桌機自動隱藏）、`data-rt="action"` 第二行右；其他欄 `data-priority="hide"` | 每列兩行的精簡清單（同一張卡片內以分隔線區隔），適合項目多的明細 | 不變 |

範例：門市頁的四個分頁（`StorePage`）用 `ModuleSections`。

 
### WO-0.14.1 第一批（叫貨）
- 手機叫貨子頁由 ModuleSections 控制，草稿來源用 ListRow、叫貨單清單用 ResultRow，搜尋篩選由 DataViewToolbar 擁有，同一套編輯 Grid 的手機行點擊開 BottomSheet；桌機仍用原表格。
- 主要動作由 ActionBar 固定在畫面底部，次要由 OverflowMenu 提供（V0.17.2 起分頁在頂部，`aboveTabs` 變體已移除）。共用選擇清單、精簡品項樣式維護在 `src/ui/mobile/mobile.css`，不得另建模組-specific 的手機覆蓋層。

### WO-0.14.1 第二批（門市）
- StoreCustomerOrders／StoreRepairs／StoreEquipment／StoreStocktake 的寬表格在手機用 `CompactTable`（V0.34.18），桌機不變。原模組 workflow/cy-store-cards 卡片 CSS 刪除，避免同一 mobile 排版有第二套 owner。
- 月度待辦和三年維護矩陣為互動式年月網格，本批保留內容與原儲存操作，不重建資料 owner；工單明確要求僅處理其外框與按鈕。

### WO-0.14.1 第三批（客戶／商品）
- 手機的客戶、商品瀏覽清單採 ResultRow；搜尋和分類／狀態採 DataViewToolbar 的 `filters`、`activeFilterCount`，不另造表單 state。選定明細以 ActionBar 提供主要修改，編輯頁用相同的提交按鈕處理器，其他選項在 OverflowMenu。
- 桌機維持原 toolbar、status 操作與 MasterDetail。換算列窄版適配以 shared `cy-mobile-unit-conversion-row` 在 820px 統一處理，不再依賴商品自己的 560px rule。

### WO-0.14.1 第四批（早期業務模組）
- 瑕疵、銷售工單、代工單與工作日誌的手機主清單統一 ResultRow、DataViewToolbar。委外代工四子頁以 ModuleSections 搭配既有切換／未儲存保護。
- 主要的狀態流轉用共用 ActionBar，刪除、作廢、撤回或反向交易集中 OverflowMenu；不能更動按鈕對應的原 handler。
- 銷售／代工寬表在手機用 `CompactTable`（V0.34.19），窄版輸入改共用 mobile.css 的 two-col／stack，移除舊 560/720px 類似版型。

### WO-0.14.1 第五批（HR／ERP／BOT）
- HR 人員清單與分頁採 ModuleSections、ResultRow、DataViewToolbar；手機主要編輯與儲存用 ActionBar，危險動作用 OverflowMenu。HR 多欄編輯列使用同一 shared mobile.css。
- ERP 查詢各類的 CategoryJob 始終保留 mounted state，只有最外層手機導覽換 ModuleSections；未收款和進貨輔助結果在手機用 `CompactTable`（V0.34.18），進貨輔助篩選用 DataViewToolbar，不重寫排程佇列。進貨輔助表格每列為品號＋單位：「單位」獨立成欄（手機卡片併入品名後括號），同品號後續列以淡色重複品號；庫存單位與列單位不同時庫存後綴單位。
- BOT 審稿在手機用兩行清單、憑證表用 `CompactTable`（V0.34.20），動作 handler 不變；桌機仍原表格和按鈕。避免把 BOT 審核的 approve/reject 改成非原生權限流程。

### WO-0.14.1 第六批（系統管理／首頁）
- 帳號與權限：手機 ModuleSections 分頁、使用者 DataViewToolbar/ListRow，原權限抽屜控制依業務 owner 不變；群組矩陣在手機改為一群組一段、權限名稱與勾選兩組一列（V0.34.20），維持桌機的權限 table。使用者權限總表為單列加橫向捲動（V0.31.3）；權限格與其他欄一樣畫列間實線，超級管理員那列的上框線不消失（V0.33.15）。
- 異動紀錄以 DataViewToolbar，手機與備份 LineTable 用 `CompactTable`（V0.34.19），保留記錄展開和安全確認。首頁待辦／通知預覽 ListRow，其他模組原有 DataView renderCard、Dialog/Field/EntryTable 已符合共用策略，不新增替身。

### WO-0.18.0 委外代工庫存／產出進度
- `src/ui/data/StockGauge.tsx`：`StockGauge` 是廠商庫存電池條（綠／黃／紅、整數百分比、負庫存顯示「—」）；baseline 與顏色由 `shared/outsourcing-flow.ts` 算，元件不儲存庫存 authority。
- `ProductionGauge` 共用同樣的條狀元件樣式，成品進度 = 實交／預計，最多 100%。
- 代工資料單使用 `RecordSheet`＋`RecordRows`，新增發料、交貨、退料、盤點、對帳與付款視窗用 `Dialog`＋`EntryTable`；手機沿用單一 820px 共用排法，不得另建一套 business state。
- （歷史註記）本項為 V0.18.0 當時的做法，已隨 V0.18.0 審查並上線；現行流程與畫面見下方 V0.32.0 與 V0.33.18 段落。

### V0.32.0 委外代工流程（收回驗收／入庫）
- `src/runtime/modules/OutsourcingFlowView.tsx`：代工單右側明細（標題列、發料→收回驗收→入庫→計價四步驟、成品表、收回驗收與入庫表、可收合發料紀錄）與清單進度條 `ListProgress`；入庫進度共用 `.cy-out-progress` 條。
- `src/runtime/modules/OutsourcingFlowDialogs.tsx`：收回驗收（`EntryTable` 列：點收｜單位｜合格｜退回重做｜接收扣款｜扣款方式｜扣款值｜原因｜其中重做回收；合格預設跟著點收算，合計不符時該列下方以紅字提示）、入庫、入庫單明細三個視窗內容。
- 狀態標籤沿用 `StatusChip` 語氣：待發料／待入庫＝警示（等我們處理）、生產中＝資訊、重做中＝危險、已交齊＝成功、已結案＝中性；清單依旗標篩選，一張單可同時命中多個篩選。
- 五頁籤（V0.33.18 起）：代工單｜對帳付款｜代工庫存｜協力廠商｜BOM；不再有「基本資料」頁籤與其 `SegmentedControl`。協力廠商與 BOM 在 `OutsourcingMasterData.tsx`。三個左側清單（代工單、協力廠商、BOM）每筆一行；工具區自 V0.34.37 起用 `ListTools`：協力廠商與 BOM 以 `CycleButton` 切換使用中／已停用／全部；代工單左邊「篩選」（狀態、期間）、右邊 `CycleButton` 切換未結案／全部，勾了狀態時只看勾的。協力廠商詳情標題列為「修改」＋（「刪除」或「停用／啟用」），修改模式為「取消／儲存」；主檔為六欄表格。單價欄位為品號｜成品｜單價｜計價單位｜生效日｜操作，含「調價」與「歷史」視窗；BOM 料件表使用品號品名關聯查詢與單位下拉，不顯示庫存。代工單詳情的「結案／重新開啟／刪除」桌面並排按鈕、手機收進「…」選單。

### WO-0.16.0 商品主檔與共用格子內價格表
- 商品檢視與編輯共用 `RecordSheet` 與 `Field`；基準單位換算及批發多列價格仍由商品表單 owner 管理，不另外建立儲存層。
- `src/ui/forms/InlineGridField.tsx` 是共用格內多欄價格輸入，欄名在上、每格十進位輸入在下，由父層提供欄位清單／onChange；手機沿用 `RecordSheet` 的響應式編排。
- `ItemsModulePage.tsx` 使用共用 `ModuleSections` 控制商品／瑕疵子頁，沿用既有授權、路由及原瑕疵元件。

 
### WO-0.17.0 人事資料單／薪資總覽
- `HrEmployeeSheet` 以 `RecordSheet` 在同一畫面切換檢視／編輯並配合三張 `RecordRows`，手機沿用其 820px 共用轉置。
- 動態資料的短視窗統一 `EntryFields`（由 `EntryTable` 與 `Field presentation=cell` 組成）；調薪的四欄一列使用 `EntryTable`，津貼採 `RecordRows`。
- 薪資總覽桌機數字靠右、手機 `CompactTable`（V0.34.20），不複製寫入 owner。既有 `HrService.salary` POST 不修改，另加單一薪資唯讀 bulk GET。

### V0.20.3 人事表格式整理（已部署）

EntryFields新增可選columns（1至6）：分組表頭列／輸入列，最後不足格依colSpan填齊；仍由EntryTable及Field presentation=cell處理標籤、必填與手機轉置。不傳columns的既有列式呼叫不變。人事視窗統一傳columns，不複製表單外框。

人事設定用EntryTable原位切換資料／輸入列；清單及歷史在手機用 `CompactTable`，展開列共用cy-table-expansion，密集矩陣共用cy-mobile-matrix。相關窄版樣式集中mobile.css的820px區段，移除人事模組640／700／701及自訂820分支。桌機／手機共用資料、handler、草稿與儲存。

## 7. 介面檢查清單（V0.29.1 起，每個畫面交付前逐項過）

用真實形狀的合成資料（至少 3 位員工、多種狀態）與「空狀態」，桌機 1440×900、手機 390×844、淺色與深色各看一次，把每個頁籤、子頁、展開列與所有對話框都截圖。有一項不過，就在共用元件或共用 CSS 修，不要只修單一頁面。

1. **垂直節奏**：頁籤 → 子頁籤／分段控制 → 工具列 → 內容 → 頁尾，彼此有標準間距（區塊間 12px、標題與內容 10px、章節間 20px 左右），沒有貼在一起或重疊。
2. **表格**：表頭樣式一致；每張表都有 1px 橫向分隔線（多個 `tbody` 的分組表也要有）並遵守「一般表格直線」規則；內文 14px（不縮到 13px 以下）；數字靠右；日期不換行；沒有過寬或被擠扁的欄；需要對齊的兩張表共用同一組 `<colgroup>`。
3. **切換日期／月份／年份**一律用共用 `MonthPicker`（`precision="day"` 為有上下限的單日切換，`precision="year"` 為年份），不做有框的「上一年／下一年」按鈕。外觀為切換膠囊（`Stepper` 同一組樣式）。
4. **工具列**：搜尋框桌機約 240–280px、手機滿版；下拉依內容寬度；輸入框、下拉、按鈕的聚焦外框是單一完整、不被裁切的 2px 外框（`forms.css`）。
5. **彈窗**寬度只用 400／560／860（`small`／`medium`／`large`），內容不擁擠也不拉得過長；不常開啟的大表格可用 `xlarge`（1180px，V0.33.6 起，例：商品毛利明細），一般視窗不要用。
6. **手機**：沒有整頁橫向捲動（刻意可捲動的表格區除外）、觸控目標 ≥ 40px、重要文字不被截斷、固定底部列不蓋住內容。
7. **深色**：對比足夠，沒有白色區塊或白帶。
8. **空狀態**：沒有資料時有刻意設計的說明（不是一個空表頭）。
9. **分系統／排班等大型表格**：字級、列高、分界線（例如雙週線）貫穿整個表身，欄的底色（假日、週末）整欄一致，列印時字級不低於 13px。
10. **金額**：零顯示為 `0`（或 `$0`），絕不出現 `−0`、`$-0`；金額格式化函式用 `(n||0)` 正規化負零。
11. **空表**：沒有資料的表格不能只剩表頭，要有說明文字；下拉在沒有選項時顯示「無…」。
12. **對齊的表**：兩張要對齊的表共用同一組 `<colgroup>`；整月型大表用固定版面（`table-layout:fixed`）讓每個日期欄等寬並能在目標視窗寬度內放得下。
