# V0.36.2 叫貨來源｜2027/01/02
基準 98defb5。移除「其他」並從供應商清單新增。
- OrderingPage.tsx、erp-item-query.css 移除固定其他頁籤和分隔線，隱藏舊未綁定其他，保留指定結案理由。原表單僅修改。
- OrderingModulePage.tsx、supplier/SupplierPage.tsx 改由超管開供應商清單，重設篩選與手機清單，沿用加入、恢復及 ERP 刪除限制。回叫貨後看廠商頁籤，管理來源原清單仍為非廠商。
- worker/http/ordering-routes.ts 空庫不建立其他，未更動 API 權限。VERSION、package.json、package-lock.json 同步。
- 正式 D1 經使用者授權已移除未綁定的其他來源。無舊單、廠商品項或商品廠商碼，商品上次來源記憶一併清除，回查兩者皆零。下次需重選來源。無 migration。
- scripts/ordering-page.test.mjs、ordering-route.test.mjs 首輪 95 項中 94 通過，修正預設筆數斷言後該項重跑通過。npm run typecheck 通過。請複核手機切換及加入後刷新。尚未部署介面。
## Claude 審查
