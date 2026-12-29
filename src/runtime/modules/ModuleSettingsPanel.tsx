import {WorkLogPeople} from "./WorkLogPeople";
import {createPortal} from "react-dom";
import { PlatformMarginSettings } from "./item/PlatformMarginSettings";
import { ItemErpSyncPanel } from "./item/ItemErpSyncPanel";
import { ErpSalespersonSettings } from "./customer/ErpSalespersonSettings";
import { CustomerErpSyncPanel } from "./customer/CustomerErpSyncPanel";
import { ItemCategoryGroupSettings } from "./item/ItemCategoryGroupSettings";
import { ItemNameTagSettings } from "./item/ItemNameTagSettings";
import { ModuleSettingsGear } from "../../ui/shell/ModuleSettingsGear";
import {Field,FormSection} from "../../ui/forms/Field";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl";
import { Loading } from "../../ui/feedback/Loading";
import { Dialog } from "../../ui/overlays/Dialog";
import { enterAdvancesFields } from "../../ui/foundation/enter-advance";
import { useFeedbackMessage } from "../../ui/feedback/FeedbackProvider";
import { useUnsavedChangesGuard } from "../../ui/foundation/useUnsavedChangesGuard";
import { useConfirmation } from "../../ui/overlays/useConfirmation";
import "./module-settings.css";
import { ColorSwatches } from "../../ui/forms/ColorSwatches";
import { WORK_LOG_PLATFORM_COLORS } from "../../../shared/settings";
import { LookupSettingsTable, blankLookup, type LookupDraft, type LookupRow } from "./LookupSettingsTable";
import { SortableSettingsTable, type SettingsColumn } from "./SortableSettingsTable";
import { OPEN_MODULE_SETTINGS_EVENT, SETTINGS_SAVED_EVENT, takeModuleSettingsRequest } from "./settings-events";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { SettingsSnapshot, LookupSetting, WorkLogScoringRowSetting } from "../../../shared/settings";
import { ApiClientError } from "../../api/client";
import { deleteSetting, loadSettings, saveSetting } from "../api/settings-audit-client";

/**
 * A module's own settings (BD-043 authority unchanged): structural lookups are Super Admin-only,
 * WorkLog configuration is Admin or Super Admin. Each module opens only its own sections.
 */
export type SettingsSection = "department" | "customer_category" | "customer_status" | "customer_erp_sync" | "erp_salesperson" | "item_category" | "item_erp_sync" | "item_name_tag" | "item_category_group" | "item_platform" | "item_margin" | "worklog-types" | "worklog-categories" | "worklog-platforms" | "scoring";
type Section = SettingsSection;
const allSections: { key: Section; label: string; structural?: boolean }[] = [
  { key: "customer_category", label: "客戶分類", structural: true }, { key: "customer_status", label: "客戶狀態", structural: true },
  { key: "customer_erp_sync", label: "ERP 同步" }, { key: "erp_salesperson", label: "業務代號" },
  { key: "department", label: "負責部門", structural: true }, { key: "item_category", label: "商品分類", structural: true },
  { key: "item_erp_sync", label: "ERP 同步" },
  { key: "item_name_tag", label: "品名標籤" },
  { key: "item_category_group", label: "商品大類" },
  { key: "item_platform", label: "網路平台", structural: true },
  { key: "item_margin", label: "平台費用與優惠", structural: true },
  { key: "worklog-types", label: "日誌類型" }, { key: "worklog-categories", label: "工作類型" }, { key: "worklog-platforms", label: "日誌平台" },
  { key: "scoring", label: "計分設定" },
];
const EMPTY_SNAPSHOT = { departments: [], customerCategories: [], customerStatuses: [], regions: [], itemCategories: [], itemPlatforms: [], appTags: [],
  workLogCategories: [], workLogPlatforms: [], workLogTypes: [], workLogScoringRows: [], workLogScoringConfig: null } as unknown as SettingsSnapshot;
type ScoreDraft = Partial<WorkLogScoringRowSetting>;

function message(error: unknown): string {
  if (error instanceof ApiClientError && error.fields) return Object.values(error.fields).join("；");
  return error instanceof Error ? error.message : "資料暫時無法讀取";
}
function rowsFor(snapshot: SettingsSnapshot, section: Section): readonly LookupRow[] {
  switch (section) {
    case "department": return snapshot.departments;
    case "customer_category": return snapshot.customerCategories;
    case "customer_status": return snapshot.customerStatuses;
    case "item_category": return snapshot.itemCategories;
    case "item_platform": return snapshot.itemPlatforms;
    case "worklog-categories": return snapshot.workLogCategories;
    case "worklog-platforms": return snapshot.workLogPlatforms;
    case "worklog-types": return snapshot.workLogTypes;
    default: return [];
  }
}
export function ModuleSettingsPanel({ role, only, onDirtyChange, footerHost, initialSection }: {
  role: "ADMIN" | "SUPER_ADMIN" | "USER"; only: readonly SettingsSection[]; onDirtyChange?: (dirty: boolean) => void; footerHost?: HTMLElement | null;
  /** Tab to open on (e.g. the bell's 品名標籤待確認 line); ignored when it is not in `only`. */
  initialSection?: SettingsSection;
}) {
  const formId = useId();
  const sections = allSections.filter((row) => only.includes(row.key));
  const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);
  const [section, setSection] = useState<Section>(() => sections.find((row) => row.key === initialSection)?.key ?? sections[0].key);
  const [error, , setError] = useFeedbackMessage<string>("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [target, setTarget] = useState("");
  const [minimum, setMinimum] = useState("");
  const [score, setScore] = useState<ScoreDraft | null>(null);
  const [marginDirty, setMarginDirty] = useState(false);
  const [syncDirty, setSyncDirty] = useState(false);
  const [lookupDraft, setLookupDraft] = useState<LookupDraft | null>(null);
  const [colorId, setColorId] = useState<number | null>(null);
  const colorPopoverRef = useRef<HTMLDivElement>(null);
  // 浮動選色：點外面或按 Esc 關閉（比照門市訂購選日期的浮動視窗）。
  useEffect(() => {
    if (colorId == null) return;
    const outside = (event: PointerEvent) => { const el = colorPopoverRef.current; const target = event.target as Node; if (el && !el.contains(target) && !(target instanceof Element && target.closest(".cy-color-anchor"))) setColorId(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setColorId(null); } };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape, true);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true); };
  }, [colorId]);
  const [colorError, setColorError] = useState("");
  const { confirm, confirmationDialog } = useConfirmation();
  const dirty = marginDirty || syncDirty || lookupDraft !== null || score !== null || (!!snapshot && (target !== (snapshot.workLogScoringConfig?.targetAverageDailyScore ?? "") || minimum !== (snapshot.workLogScoringConfig?.minimumAverageDailyScore ?? "")));
  useUnsavedChangesGuard({ active: dirty, blocked: busy });
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  function install(data: SettingsSnapshot) {
    setSnapshot(data); setTarget(data.workLogScoringConfig?.targetAverageDailyScore ?? ""); setMinimum(data.workLogScoringConfig?.minimumAverageDailyScore ?? "");
  }
  useEffect(() => {
    // 只開自己載入資料的頁籤（品名標籤）時不需要全站設定，一般使用者也能開。
    if (only.every(key => key === "item_name_tag" || key === "item_erp_sync" || key === "customer_erp_sync" || key === "erp_salesperson")) { setSnapshot(EMPTY_SNAPSHOT); return; }
    let active = true;
    loadSettings().then(data => { if (active) install(data); }).catch(e => { if (active) setError(message(e)); });
    return () => { active = false; };
  }, []);
  const structural = sections.find(row => row.key === section)?.structural;
  // Customer statuses (user 2026-11-03): a name and a light; the server assigns the code.
  const status = section === "customer_status";
  const editable = !structural || role === "SUPER_ADMIN";
  const lookupPath = structural ? `lookups/${section}` : section === "scoring" ? "worklog-scoring-rows" : section;
  async function save(path: string, method: "POST" | "PATCH" | "PUT", input: unknown) {
    setBusy(true); setError(""); setNotice("");
    try {
      await saveSetting(path, method, input);
      const data = await loadSettings();
      // 只有儲存門檻才把門檻欄換成伺服器值；改清單列時保留使用者尚未儲存的門檻。
      if (path === "worklog-scoring-config") install(data); else setSnapshot(data);
      setScore(null); setLookupDraft(null); setNotice("設定已儲存");
      window.dispatchEvent(new CustomEvent(SETTINGS_SAVED_EVENT));
    }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  /** 工作類型帶輸入方式與單位、客戶狀態帶燈號；其他清單只有名稱（與上層分類）。平台顏色另由選色視窗送出，省略＝不變。 */
  function extraFields(value: { inputMode?: "boolean" | "quantity"; unitLabel?: string | null; light?: string }) {
    return section === "worklog-categories" ? { inputMode: value.inputMode ?? "boolean", unitLabel: value.unitLabel || null }
      : status ? { light: value.light ?? "GREEN" } : {};
  }
  function saveLookup() {
    if (!lookupDraft || busy) return;
    if (!lookupDraft.name.trim()) { setError("請填寫名稱"); return; }
    void save(`${lookupPath}${lookupDraft.id ? `/${lookupDraft.id}` : ""}`, lookupDraft.id ? "PATCH" : "POST", {
      name: lookupDraft.name, isActive: lookupDraft.isActive, parentId: lookupDraft.parentId, ...extraFields(lookupDraft),
      ...(lookupDraft.id == null ? {} : { expectedUpdatedAt: lookupDraft.expectedUpdatedAt }),
    });
  }
  /** Drag order saves in the background: the table keeps the new order and nothing is locked. */
  async function reorder(ids: number[]): Promise<boolean> {
    setError(""); setNotice("");
    try {
      await saveSetting(`${lookupPath}/order`, "PUT", { ids }); setSnapshot(await loadSettings());
      window.dispatchEvent(new CustomEvent(SETTINGS_SAVED_EVENT));
      return true;
    } catch (e) { setError(message(e)); return false; }
  }
  function toggleLookup(row: LookupRow) {
    void save(`${lookupPath}/${row.id}`, "PATCH", { name: row.name, isActive: !row.isActive, parentId: row.parentId ?? null,
      expectedUpdatedAt: row.updatedAt, ...extraFields(row) });
  }
  /** 日誌平台顏色：點色塊立即儲存並關閉；失敗留在視窗內顯示原因（資料重新讀取，可直接再點一次）。 */
  async function saveColor(row: LookupRow, color: string | null) {
    if ((row.color ?? null) === color) { setColorId(null); return; }
    setBusy(true); setColorError("");
    try {
      await saveSetting(`worklog-platforms/${row.id}`, "PATCH", { name: row.name, isActive: row.isActive, color, expectedUpdatedAt: row.updatedAt });
      setSnapshot(await loadSettings()); setColorId(null); setNotice("設定已儲存");
      window.dispatchEvent(new CustomEvent(SETTINGS_SAVED_EVENT));
    } catch (e) { setColorError(message(e)); await loadSettings().then(setSnapshot).catch(() => undefined); }
    finally { setBusy(false); }
  }
  async function deleteLookup(row: LookupSetting) {
    if (!(await confirm({ title: "刪除設定", description: `確定刪除「${row.name}」？目前沒有任何資料使用它。`, confirmLabel: "刪除", confirmTone: "danger" }))) return;
    setBusy(true); setError(""); setNotice("");
    try { await deleteSetting(`lookups/${section}/${row.id}`); setSnapshot(await loadSettings()); setNotice("已刪除"); window.dispatchEvent(new CustomEvent(SETTINGS_SAVED_EVENT)); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  function saveScore(row: ScoreDraft) {
    void save("worklog-scoring-rows", "PUT", { ...row, sortOrder: undefined, scoreValue: row.scoreValue || null, expectedUpdatedAt: row.updatedAt });
  }
  const categoryName = (row: ScoreDraft) => snapshot?.workLogCategories.find(c => c.id === row.workLogCategoryId)?.name ?? row.customName ?? "";
  const changeScore = (patch: ScoreDraft) => setScore({ ...score, ...patch });
  const scoreText = (key: "scoreValue" | "description" | "note", label: string) => () => <Field label={label} presentation="cell">
    <input className="cy-sheet-input" inputMode={key === "scoreValue" ? "decimal" : undefined} placeholder={label} disabled={busy}
      value={score?.[key] ?? ""} onChange={e => changeScore({ [key]: e.target.value })} /></Field>;
  const scoreColumns: SettingsColumn<WorkLogScoringRowSetting>[] = [
    { key: "name", header: "工作類型／名稱", view: categoryName, edit: () => <div className="cy-lookup-name-edit stacked">
      <Field label="工作類型" presentation="cell"><select className="cy-sheet-input" autoFocus disabled={busy} value={score?.workLogCategoryId ?? ""}
        onChange={e => changeScore({ workLogCategoryId: e.target.value ? Number(e.target.value) : null, customName: e.target.value ? null : "" })}>
        <option value="">自訂名稱</option>{snapshot?.workLogCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      {score?.workLogCategoryId == null ? <Field label="名稱" required presentation="cell"><input className="cy-sheet-input" placeholder="名稱" disabled={busy}
        value={score?.customName ?? ""} onChange={e => changeScore({ customName: e.target.value })} /></Field> : null}
    </div> },
    { key: "score", header: "分數", width: "5.5em", view: row => row.scoreValue == null ? "" : <><span className="cy-settings-inline-label">分數 </span>{row.scoreValue}</>, edit: scoreText("scoreValue", "分數") },
    { key: "description", header: "說明", view: row => row.description ?? "", edit: scoreText("description", "說明") },
    { key: "note", header: "備註", width: "9em", view: row => row.note ?? "", edit: scoreText("note", "備註") },
  ];
  const actions = (buttons: React.ReactNode) => footerHost ? createPortal(buttons, footerHost) : <div className="cy-op-form-footer">{buttons}</div>;
  const rows = snapshot ? rowsFor(snapshot, section) : [];
  const sectionLabel = sections.find(row => row.key === section)?.label ?? "";
  const colorRow: LookupRow | undefined = snapshot?.workLogPlatforms.find(row => row.id === colorId);
  const hasAdd = !!snapshot && editable && !["item_erp_sync", "customer_erp_sync", "erp_salesperson", "item_name_tag", "item_category_group", "item_margin"].includes(section);
  return <>
    {error ? <div className="cy-op-notice danger" role="alert">{error}<button className="cy-op-button" disabled={busy} onClick={() => loadSettings().then(install).then(() => setError("")).catch(e => setError(message(e)))}>重新讀取</button></div> : null}
    {notice ? <div className="cy-op-notice" role="status">{notice}</div> : null}
    <div className="cy-page-toolbar">
      {sections.length > 1 ? <SegmentedControl label="設定項目" value={section} disabled={busy || marginDirty || syncDirty}
        options={sections.map(row => ({ value: row.key, label: row.label }))} onChange={next => { setSection(next); setScore(null); setLookupDraft(null); }} /> : null}
      {hasAdd ? <button className="cy-op-button primary compact cy-settings-add" type="button" disabled={busy || lookupDraft !== null || score !== null}
        onClick={() => section === "scoring"
          ? setScore({ workLogCategoryId: null, customName: "", scoreValue: "", description: "", note: "", isActive: true })
          : setLookupDraft(blankLookup())}>{section === "scoring" ? "＋ 新增參考列" : `＋ 新增${sectionLabel}`}</button> : null}
    </div>
    {!snapshot ? <section className="cy-op-panel"><Loading /></section> : section === "item_erp_sync" ? <ItemErpSyncPanel footerHost={footerHost} onDirtyChange={setSyncDirty} />
      : section === "customer_erp_sync" ? <CustomerErpSyncPanel />
      : section === "erp_salesperson" ? <ErpSalespersonSettings />
      : section === "item_name_tag" ? <ItemNameTagSettings />
      : section === "item_category_group" ? <ItemCategoryGroupSettings />
      : section === "item_margin" ? <PlatformMarginSettings onDirtyChange={setMarginDirty}footerHost={footerHost} /> : section === "scoring" ? <>
      <WorkLogPeople/>
      <form id={formId+"-scoring-config"} onKeyDown={enterAdvancesFields} className="cy-op-panel cy-op-form-card" onSubmit={event => { event.preventDefault(); void save("worklog-scoring-config", "PUT", { targetAverageDailyScore: target || null, minimumAverageDailyScore: minimum || null, expectedRevision: snapshot.workLogScoringConfig?.revision ?? null }); }}>
    <FormSection>
        <h2>每日平均分數</h2><p>已審核日誌的結果保留，不因設定變更重新計分。</p><div className="cy-op-grid-two"><Field label="目標" size="s"><input className="cy-op-input" inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} /></Field><Field label="最低" size="s"><input className="cy-op-input" inputMode="decimal" value={minimum} onChange={e => setMinimum(e.target.value)} /></Field></div>{!score&&actions(<button type="submit" form={formId+"-scoring-config"} className="cy-op-button primary" disabled={busy}>儲存門檻</button>)}
    </FormSection>
  </form>
      <h2 className="cy-settings-subtitle">計分參考列</h2>
      <SortableSettingsTable label="計分參考列" rows={snapshot.workLogScoringRows} rowName={categoryName} columns={scoreColumns} editable busy={busy}
        editingId={score ? score.id ?? null : undefined} onEdit={setScore} onSave={() => { if (score && !busy) saveScore(score); }} onCancel={() => setScore(null)}
        onReorder={reorder} onToggle={row => saveScore({ ...row, isActive: !row.isActive })} />
    </> : <>
      {!editable ? <p className="cy-settings-readonly">僅超級管理員可修改</p> : null}
      <LookupSettingsTable key={section} kind={section} label={sectionLabel} rows={rows} editable={editable} busy={busy}
        draft={lookupDraft} setDraft={setLookupDraft} onSave={saveLookup} onReorder={reorder} onToggle={toggleLookup}
        onDelete={structural && section !== "item_platform" ? row => void deleteLookup(row) : undefined}
        onColor={row => { setColorError(""); setNotice(""); setColorId(colorId === row.id ? null : row.id); }}
        colorOpenId={colorRow ? colorRow.id : null}
        colorPopover={colorRow ? <div className="cy-color-popover" role="dialog" aria-label={`顏色：${colorRow.name}`} ref={colorPopoverRef}>
          {colorError ? <p className="cy-op-notice danger" role="alert">{colorError}</p> : null}
          <ColorSwatches label="顏色" value={colorRow.color ?? null} colors={WORK_LOG_PLATFORM_COLORS} disabled={busy} onChange={color => void saveColor(colorRow, color)} />
        </div> : null} />
      {confirmationDialog}
    </>}
  </>;
}

/**
 * Open module-specific settings in a dialog. Closing asks only about this dialog's own unsaved edits:
 * the app-wide guard ("切換模組？") is for leaving a module, not for closing a dialog (V0.9.97 bug).
 */
export function ModuleSettingsButton({ role, label, only, allowUser = false, settingsKey }: {
  role: "ADMIN" | "SUPER_ADMIN" | "USER"; label: string; only: readonly SettingsSection[];
  /** 一般使用者也能開（只放他有權限的頁籤，例如品名標籤通知權限者的「品名標籤」）。 */
  allowUser?: boolean;
  /** Module key that other parts of the app use to open this gear on a given tab (requestModuleSettings). */
  settingsKey?: string;
}) {
  const [open, setOpen] = useState(false);
  const [initialSection, setInitialSection] = useState<SettingsSection | undefined>(undefined);
  const openRef = useRef(false), onlyRef = useRef(only);
  openRef.current = open;
  onlyRef.current = only;
  const allowed = role !== "USER" || allowUser;
  useEffect(() => {
    if (!settingsKey) return;
    const check = () => {
      const requested = takeModuleSettingsRequest(settingsKey);
      if (!requested || !allowed || openRef.current) return;
      const target = onlyRef.current.find((key) => key === requested);
      if (!target) return;
      setInitialSection(target);
      setOpen(true);
    };
    check();
    window.addEventListener(OPEN_MODULE_SETTINGS_EVENT, check);
    return () => window.removeEventListener(OPEN_MODULE_SETTINGS_EVENT, check);
  }, [settingsKey, allowed]);
  const dirty = useRef(false);
  const [footerHost, setFooterHost] = useState<HTMLDivElement | null>(null);
  const onDirtyChange = useCallback((value: boolean) => { dirty.current = value; }, []);
  const { confirm, confirmationDialog } = useConfirmation();
  async function close() {
    if (dirty.current && !(await confirm({ title: "放棄尚未儲存的設定？", description: "目前新增或修改的設定尚未儲存，確定關閉？",
      confirmLabel: "放棄並關閉", confirmTone: "danger" }))) return;
    dirty.current = false;
    setOpen(false);
  }
  if (!allowed) return null;
  // 商品設定 is medium like other dialogs (user 2026-12-09); 平台費用與優惠（超級管理員）用 xlarge，欄名不截斷、品類名稱換行。
  const wide = only.includes("scoring");
  return <>
    <ModuleSettingsGear moduleLabel={label} expanded={open} onClick={() => { setInitialSection(undefined); setOpen(true); }} />
    {open ? <Dialog open title={label + "設定"} size={wide ? "large" : only.includes("item_margin") ? "xlarge" : "medium"} className="cy-module-settings-dialog" dismissible={false} showCloseButton={false} onClose={() => void close()}
      footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={() => void close()}>關閉設定</button><div className="cy-dialog-action-row cy-settings-footer-host" ref={setFooterHost}/></div>}>
      <ModuleSettingsPanel role={role} only={only} onDirtyChange={onDirtyChange} footerHost={footerHost} initialSection={initialSection} />
    </Dialog> : null}
    {confirmationDialog}
  </>;
}
