# V0.34.1 工作日誌績效統計

清單調整為單列，小字期間同年省略年份，跨年或不同日誌年度保留兩位年，詳情仍為完整年月日。WorkLogOperationalPage 使用 MonthPicker、SelectField。管理員先選門市再選員工，切換門市重設員工。一般員工只有年月選擇器。日誌清單篩選維持原樣。

統計 API 增加選填 storeId，依 hr_employee_current.member_id 查現在生效的門市，歷史月份也按現職歸屬。未綁定或無門市可選 unassigned。選單從現有可選成員建立，沒有成員的門市不列出。一般帳號服務端忽略門市並強制本人。無 migration。Claude 請複核調店歸屬與權限。

本機 validate:source、build（兩組型別檢查）、worklog-capture 示範資料通過，含切換門市重設、員工範圍、未分配選擇及頁寬驗證。business-http-acceptance 新增未分配及無符合門市測試。CI 以 PR 為準。

|情境|桌機|手機|Claude 審查|
|---|---|---|---|
|全部門市|[1440](worklog-0341/stats-1440.png)|[390](worklog-0341/stats-390.png)||
|指定員工|[1440](worklog-0341/stats-selected-1440.png)|[390](worklog-0341/stats-selected-390.png)||
|年月選擇|[1440](worklog-0341/stats-picker-1440.png)|[390](worklog-0341/stats-picker-390.png)||
|管理員清單|[1440](worklog-0341/admin-list-1440.png)|[390](worklog-0341/admin-list-390.png)||
|個人清單|[1440](worklog-0341/list-1440.png)|[390](worklog-0341/list-390.png)||
