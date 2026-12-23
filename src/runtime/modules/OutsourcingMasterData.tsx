import {CompactTable} from "../../ui/data/CompactTable";
import {Field} from "../../ui/forms/Field";
import {RecordSheet,RecordRows,type RowColumn} from "../../ui/forms/RecordSheet";
import {PhoneInput,PhoneText} from "../../ui/forms/PhoneInput";
import {DateInput} from "../../ui/forms/DateInput";
import {ResultRow} from "../../ui/data/ResultRow";
import {ListRow} from "../../ui/mobile/ListRow";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {formatItem,formatDate} from "../../ui/foundation/format";
import {FormEvent,useEffect,useId,useState} from "react";
import type {BomDetail,BomSummary,ContractorDetail,ContractorEntityType,ContractorPrice,ContractorPriceHistoryEntry,ContractorSummary} from "../../../shared/contractor-outsourcing";
import type {OutsourcingItemOption} from "../../../shared/business-lookups";
import {ApiClientError} from "../../api/client";
import {
  adjustContractorPrice,createBom,createContractor,deleteBom,deleteContractor,loadBomDetail,loadContractorDetail,loadContractorPriceHistory,loadOutsourcingLookups,
  setBomActive,setContractorActive,updateBom,updateContractor,
} from "../api/outsourcing-runtime-client";
import {Loading} from "../../ui/feedback/Loading";
import {enterAdvancesFields,enterAdvancesThenSubmits} from "../../ui/foundation/enter-advance";
import {useUnsavedChangesGuard} from "../../ui/foundation/useUnsavedChangesGuard";
import {MasterDetailBack,MasterDetailEmpty,useMasterDetailPane} from "../../ui/layout/MasterDetail";
import {Dialog} from "../../ui/overlays/Dialog";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {taipeiToday} from "../../../shared/erp-query-history";
import {Grid,ItemSelect,ItemNoCell,ItemNameCell,UnitDropdownCell,ListToolbar,blankEntry,entryOf,priceText,itemLabel,type ItemEntry} from "./outsourcing-parts";

export function outsourcingErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.code.includes("REVISION_CONFLICT")) return "資料已被其他人修改，請重新載入後再操作。";
    if (error.status === 403) return "你目前沒有執行此代工操作的權限。";
    if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID") return "登入已逾時，請重新登入。";
    if (error.code === "IDENTITY_UNAVAILABLE") return "身分服務暫時無法使用，請稍後再試。";
    const field = error.fields ? Object.values(error.fields)[0] : null;
    return field || error.message || error.code;
  }
  return "目前無法完成委外／代工操作。";
}

interface MasterDataProps {
  /** Reloads the shared Contractor/BOM lists (the order editor uses them too). */
  onChanged: () => void;
  onEditingChange: (editing: boolean) => void;
  notify: (message: string) => void;
  reportError: (message: string) => void;
}

async function itemsById(ids: readonly number[]): Promise<Map<number, OutsourcingItemOption>> {
  if (!ids.length) return new Map();
  const result = await loadOutsourcingLookups({ itemIds: ids, limit: ids.length });
  return new Map(result.items.map((row) => [row.id, row]));
}

/** Asks before leaving only when the open editor differs from what it started with. */
function useEditorGuard(draft: unknown, busy: boolean, onEditingChange: (editing: boolean) => void) {
  const [baseline, setBaseline] = useState<string | null>(null);
  const current = draft === null ? null : JSON.stringify(draft);
  useEffect(() => { if (current === null) setBaseline(null); else setBaseline((value) => value ?? current); }, [current]);
  const dirty = current !== null && baseline !== null && current !== baseline;
  const guard = useUnsavedChangesGuard({ active: dirty, blocked: busy, message: "目前有尚未儲存的修改，確定放棄？" });
  const { confirm, confirmationDialog } = useConfirmation();
  useEffect(() => { onEditingChange(dirty); }, [dirty, onEditingChange]);
  useEffect(() => () => onEditingChange(false), [onEditingChange]);
  const canLeave = async () => (await guard.confirmNavigationAsync((description) => confirm({
    title: "放棄尚未儲存的修改", description, confirmLabel: "放棄修改", confirmTone: "danger",
  }))).allowed;
  return { canLeave, confirm, confirmationDialog };
}

/** Right-aligned number cell for read-only tables inside RecordRows. */
const num = (text: string) => <span className="cy-out-num">{text}</span>;

// ---------- 協力廠商 ----------

interface ContactDraft { id?: number; name: string; title: string; phone: string; mobile: string }
interface ContractorDraft {
  entityType: ContractorEntityType; billingMethod: "single"|"monthly"; displayName: string; legalName: string; taxId: string;
  phone: string; phone2: string; address: string; note: string; contacts: ContactDraft[];
}
/** 調價／設定單價 dialog: one price entry with its 生效日. */
interface PriceDraft { item: OutsourcingItemOption | null; existing: ContractorPrice | null; effectiveDate: string; pricingUnit: string; unitPrice: string; note: string }

const blankContractor = (): ContractorDraft => ({ entityType: "organization", billingMethod:"single", displayName: "", legalName: "", taxId: "", phone: "", phone2: "", address: "", note: "", contacts: [] });
function contractorDraft(detail: ContractorDetail): ContractorDraft {
  return {
    entityType: detail.entityType, billingMethod:detail.billingMethod, displayName: detail.displayName, legalName: detail.legalName ?? "", taxId: detail.taxId ?? "",
    phone: detail.phone ?? "", phone2: detail.phone2 ?? "", address: detail.address ?? "", note: detail.note ?? "",
    contacts: detail.contacts.filter((row) => row.isActive).map((row) => ({ id: row.id, name: row.name, title: row.title ?? "", phone: row.phone ?? "", mobile: row.mobile ?? "" })),
  };
}
const orNull = (value: string) => value.trim() || null;
const billingText = (method: "single"|"monthly") => method === "monthly" ? "月結" : "單次";

export function ContractorWorkspace({ contractors, onChanged, onEditingChange, notify, reportError }: MasterDataProps & { contractors: readonly ContractorSummary[] }) {
  const compact = useCompactLayout();
  const pane = useMasterDetailPane();
  const [selectedId, setSelectedId] = useState<number | null>(contractors.find((row) => row.isActive)?.id ?? null);
  const [detail, setDetail] = useState<ContractorDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [reload, setReload] = useState(0);
  const [draft, setDraft] = useState<ContractorDraft | null>(null);
  const [creating, setCreating] = useState(false);
  const [price, setPrice] = useState<PriceDraft | null>(null);
  const [history, setHistory] = useState<{ price: ContractorPrice; rows: readonly ContractorPriceHistoryEntry[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [openOnly, setOpenOnly] = useState(true);
  const priceFormId = useId();
  const formId = useId();
  const { canLeave, confirm, confirmationDialog } = useEditorGuard(draft, busy, onEditingChange);

  const shown = contractors.filter((row) => (!openOnly || row.isActive)
    && (!search.trim() || [row.displayName, row.legalName, row.phone, row.phone2, row.taxId].some((v) => v?.includes(search.trim()))));

  useEffect(() => {
    if (selectedId == null) { setDetail(null); return; }
    let cancelled = false;
    setLoadingDetail(true);
    void loadContractorDetail(selectedId)
      .then((value) => { if (!cancelled) setDetail(value); })
      .catch((error) => { if (!cancelled) reportError(outsourcingErrorMessage(error)); })
      .finally(() => { if (!cancelled) setLoadingDetail(false); });
    return () => { cancelled = true; };
  }, [selectedId, reload, reportError]);

  async function select(id: number) {
    if (draft && !(await canLeave())) return;
    setDraft(null); setCreating(false); setSelectedId(id); pane.open();
  }
  async function startCreate() {
    if (busy || (draft && !(await canLeave()))) return;
    setCreating(true); setDraft(blankContractor()); pane.open();
  }
  function startEdit() { if (detail) { setCreating(false); setDraft(contractorDraft(detail)); } }
  async function cancelEdit() { if (await canLeave()) { setDraft(null); setCreating(false); } }
  const patch = (value: Partial<ContractorDraft>) => setDraft((current) => current ? { ...current, ...value } : current);
  const patchContact = (index: number, value: Partial<ContactDraft>) =>
    setDraft((current) => current ? { ...current, contacts: current.contacts.map((row, i) => i === index ? { ...row, ...value } : row) } : current);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    if (!draft.displayName.trim()) { reportError("請填寫代工對象名稱。"); return; }
    const missing = draft.contacts.findIndex((row) => !row.name.trim());
    if (missing >= 0) { reportError(`第 ${missing + 1} 位聯絡人缺少姓名。`); return; }
    const profile = {
      entityType: draft.entityType, billingMethod:draft.billingMethod, displayName: draft.displayName.trim(), legalName: orNull(draft.legalName), taxId: orNull(draft.taxId),
      phone: orNull(draft.phone), phone2: orNull(draft.phone2), address: orNull(draft.address), note: orNull(draft.note), isActive: creating || !detail ? true : detail.isActive,
      contacts: draft.contacts.map((row, index) => ({ id: row.id, name: row.name.trim(), title: orNull(row.title), phone: orNull(row.phone), mobile: orNull(row.mobile), sortOrder: index })),
    };
    setBusy(true);
    try {
      const saved = creating || !detail ? await createContractor(profile) : await updateContractor(detail.id, { ...profile, expectedRevision: detail.revision });
      setDetail(saved); setSelectedId(saved.id); setDraft(null); setCreating(false);
      notify(creating ? "代工對象已新增。" : "代工對象已儲存。");
      onChanged();
    } catch (error) {
      reportError(outsourcingErrorMessage(error));
    } finally { setBusy(false); }
  }

  async function toggleActive() {
    if (!detail || busy) return;
    const disable = detail.isActive;
    if (!(await confirm({
      title: disable ? "停用協力廠商" : "啟用協力廠商",
      description: disable ? `停用「${detail.displayName}」後，新代工單不能再選這家廠商；既有紀錄都會保留。` : `啟用「${detail.displayName}」後，可以再開新的代工單。`,
      confirmLabel: disable ? "停用" : "啟用", confirmTone: disable ? "danger" : "primary",
    }))) return;
    setBusy(true);
    try {
      setDetail(await setContractorActive(detail.id, detail.revision, !disable));
      notify(disable ? "已停用。" : "已啟用。"); onChanged();
    } catch (error) { reportError(outsourcingErrorMessage(error)); } finally { setBusy(false); }
  }
  async function remove() {
    if (!detail || busy) return;
    if (!(await confirm({ title: "刪除協力廠商", description: `刪除「${detail.displayName}」後無法復原，確定刪除？`, confirmLabel: "刪除", confirmTone: "danger" }))) return;
    setBusy(true);
    try {
      await deleteContractor(detail.id, detail.revision);
      const next = contractors.find((row) => row.id !== detail.id && row.isActive)?.id ?? null;
      setSelectedId(next); setDetail(null); pane.close(); notify("協力廠商已刪除。"); onChanged();
    } catch (error) {
      reportError(outsourcingErrorMessage(error));
      if (error instanceof ApiClientError && error.status === 409) setReload((value) => value + 1);
    } finally { setBusy(false); }
  }

  async function openPrice(existing: ContractorPrice | null) {
    if (!detail || busy) return;
    if (!existing) { setPrice({ item: null, existing: null, effectiveDate: taipeiToday(), pricingUnit: "", unitPrice: "", note: "" }); return; }
    try {
      const item = (await itemsById([existing.itemId])).get(existing.itemId) ?? null;
      setPrice({ item, existing, effectiveDate: taipeiToday(), pricingUnit: existing.pricingUnit, unitPrice: existing.unitPrice, note: "" });
    } catch (error) { reportError(outsourcingErrorMessage(error)); }
  }
  async function savePrice(event: FormEvent) {
    event.preventDefault();
    if (!detail || !price || busy) return;
    if (!price.item) { reportError("請選擇商品。"); return; }
    if (!price.effectiveDate) { reportError("請填寫生效日。"); return; }
    if (!price.unitPrice.trim()) { reportError("請填寫單價。"); return; }
    if (!price.pricingUnit) { reportError("請選擇計價單位。"); return; }
    setBusy(true);
    try {
      const saved = await adjustContractorPrice(detail.id, {
        itemId: price.item.id, effectiveDate: price.effectiveDate, unitPrice: price.unitPrice.trim(), pricingUnit: price.pricingUnit, note: orNull(price.note),
      });
      setDetail(saved); setPrice(null); notify(price.existing ? "已調價。" : "代工單價已儲存。");
    } catch (error) {
      reportError(outsourcingErrorMessage(error));
    } finally { setBusy(false); }
  }
  async function openHistory(row: ContractorPrice) {
    if (!detail || busy) return;
    try { setHistory({ price: row, rows: await loadContractorPriceHistory(detail.id, row.itemId) }); }
    catch (error) { reportError(outsourcingErrorMessage(error)); }
  }

  const contactColumns:RowColumn<ContactDraft>[]=[
    {label:"姓名",phone:"flex",view:c=>c.name,edit:(c,i)=><input className="cy-sheet-input" required value={c.name} onChange={e=>patchContact(i,{name:e.target.value})}/>},
    {label:"職稱",phone:54,view:c=>c.title,edit:(c,i)=><input className="cy-sheet-input" value={c.title} onChange={e=>patchContact(i,{title:e.target.value})}/>},
    {label:"電話",phone:100,view:c=>c.phone,edit:(c,i)=><input className="cy-sheet-input" value={c.phone} onChange={e=>patchContact(i,{phone:e.target.value})}/>},
    {label:"手機",phone:98,view:c=>c.mobile,edit:(c,i)=><input className="cy-sheet-input" value={c.mobile} onChange={e=>patchContact(i,{mobile:e.target.value})}/>}
  ];
  const phoneText = (value: string | null) => value ? <PhoneText value={value} kind="auto"/> : "";
  /** View and edit share these rows; widths follow the content (統編 8 digits, 結帳方式 2 字, 電話 13 字), and 地址 ends where 統編 ends. */
  const sheetRows = (editing: boolean, value: ContractorDraft) => [
    { columns: "minmax(0,2fr) minmax(0,3fr) minmax(0,1.2fr) minmax(0,1.2fr) minmax(0,1fr)", cells: [
      { label: "名稱", required: true, view: value.displayName, edit: <input className="cy-sheet-input" required value={value.displayName} onChange={e=>patch({displayName:e.target.value})}/> },
      { label: "正式名稱", view: value.legalName, edit: <input className="cy-sheet-input" value={value.legalName} onChange={e=>patch({legalName:e.target.value})}/> },
      { label: "統編", view: value.taxId, edit: <input className="cy-sheet-input" value={value.taxId} onChange={e=>patch({taxId:e.target.value})}/> },
      { label: "類型", view: value.entityType==="organization"?"公司／工廠":"個人", edit: <select className="cy-sheet-input" value={value.entityType} onChange={e=>patch({entityType:e.target.value as ContractorEntityType})}><option value="organization">公司／工廠</option><option value="person">個人</option></select> },
      { label: "結帳方式", view: billingText(value.billingMethod), edit: <select className="cy-sheet-input" value={value.billingMethod} onChange={e=>patch({billingMethod:e.target.value as "monthly"|"single"})}><option value="single">單次</option><option value="monthly">月結</option></select> },
    ] },
    { columns: "minmax(0,1.6fr) minmax(0,1.6fr) minmax(0,3fr) minmax(0,2.2fr)", cells: [
      { label: "連絡電話1", view: phoneText(value.phone), edit: <PhoneInput className="cy-sheet-input" kind="auto" value={value.phone} onChange={v=>patch({phone:v})}/> },
      { label: "連絡電話2", view: phoneText(value.phone2), edit: <PhoneInput className="cy-sheet-input" kind="auto" value={value.phone2} onChange={v=>patch({phone2:v})}/> },
      { label: "地址", view: value.address, edit: <input className="cy-sheet-input" value={value.address} onChange={e=>patch({address:e.target.value})}/> },
      { label: "備註", view: value.note, edit: <input className="cy-sheet-input" value={value.note} onChange={e=>patch({note:e.target.value})}/> },
    ] },
  ].map((row) => editing ? row : { ...row, cells: row.cells.map((cell) => ({ ...cell, edit: undefined })) });

  const priceUnits = price?.item?.allowedUnits ?? [];
  const listRows = shown.map((row) => {
    const pill = <StatusChip tone={row.billingMethod === "monthly" ? "info" : "neutral"}>{billingText(row.billingMethod)}</StatusChip>;
    const trailing = <span className="cy-out-row-end">{row.phone ? <span className="cy-out-row-phone"><PhoneText value={row.phone} kind="auto"/></span> : null}{pill}</span>;
    const name = <>{row.displayName}{row.isActive ? null : <span className="cy-out-row-flag"> 停用</span>}</>;
    return compact
      ? <ListRow key={row.id} title={name} trailing={trailing} selected={selectedId === row.id && !creating} onClick={() => void select(row.id)}/>
      : <ResultRow key={row.id} name={name} status={trailing} selected={selectedId === row.id && !creating} onClick={() => void select(row.id)}/>;
  });

  /** 桌機表格與手機緊密表格共用。 */
  const priceActions=(row:NonNullable<typeof detail>["pricing"][number])=><><button type="button" className="cy-op-button compact" disabled={busy} onClick={() => void openPrice(row)}>調價</button>
                  {row.olderCount > 0 ? <button type="button" className="cy-op-button compact" disabled={busy} onClick={() => void openHistory(row)}>歷史 {row.olderCount}</button> : null}</>;
  return <>
    {confirmationDialog}
    {price ? <Dialog showCloseButton={false} open title={price.existing ? `調價：${price.existing.itemNo} ${price.existing.itemName}` : "設定代工單價"} size="medium" dismissible={!busy} onClose={() => setPrice(null)}
      footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={() => setPrice(null)}>取消</button><button type="submit" form={priceFormId} className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>儲存</button></div>}>
      <form id={priceFormId} onKeyDown={enterAdvancesThenSubmits} onSubmit={(event) => void savePrice(event)}>
        {price.existing ? null : <Grid label="商品" headers={["商品"]} required={["商品"]}>
          <td><Field label="商品" presentation="cell"><ItemSelect value={price.item} onChange={(row) => setPrice({ ...price, item: row, pricingUnit: row?.baseUnit ?? "" })}/></Field></td>
        </Grid>}
        <Grid label="單價資料" headers={["生效日","新單價","計價單位","備註"]} required={["生效日","新單價","計價單位"]}>
          <td><Field label="生效日" presentation="cell"><DateInput value={price.effectiveDate} onChange={(value) => setPrice({ ...price, effectiveDate: value })}/></Field></td>
          <td><Field label="新單價" presentation="cell"><input className="cy-sheet-input cy-out-num-input" inputMode="decimal" value={price.unitPrice} disabled={busy} onChange={(event) => setPrice({ ...price, unitPrice: event.target.value })}/></Field></td>
          <td><Field label="計價單位" presentation="cell"><select className="cy-sheet-input" value={price.pricingUnit} disabled={busy || !price.item} onChange={(event) => setPrice({ ...price, pricingUnit: event.target.value })}>
            {priceUnits.map((unit) => <option key={unit} value={unit}>{price.item?.unitLabels?.[unit] ?? unit}</option>)}</select></Field></td>
          <td><Field label="備註" presentation="cell"><input className="cy-sheet-input" value={price.note} disabled={busy} onChange={(event) => setPrice({ ...price, note: event.target.value })}/></Field></td>
        </Grid>
      </form>
    </Dialog> : null}
    {history ? <Dialog showCloseButton={false} open title={`歷史單價：${history.price.itemNo} ${history.price.itemName}`} size="medium" onClose={() => setHistory(null)}
      footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={() => setHistory(null)}>關閉</button></div>}>
      {compact?<CompactTable label="歷史單價" columns={[{key:"date",label:"生效日",width:94},{key:"price",label:"單價",width:60,align:"right"},{key:"unit",label:"計價單位"},{key:"by",label:"設定人",width:54}]}
        rows={history.rows.map(row=>({key:row.id,label:formatDate(row.effectiveDate)+" 單價",cells:{date:<>{formatDate(row.effectiveDate)}{row.isCurrent?<> <StatusChip tone="success">現行</StatusChip></>:null}</>,price:priceText(row.unitPrice),unit:row.pricingUnitLabel,by:row.createdBy??""},details:[{label:"備註",wide:true,value:row.note}]}))}/>
        :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-out-table" aria-label="歷史單價">
        <thead><tr><th>生效日</th><th className="is-number">單價</th><th>計價單位</th><th>備註</th><th>設定人</th></tr></thead>
        <tbody>{history.rows.map((row) => <tr key={row.id}>
          <td data-label="生效日" className="cy-nowrap">{formatDate(row.effectiveDate)}{row.isCurrent ? <> <StatusChip tone="success">現行</StatusChip></> : null}</td>
          <td data-label="單價" className="is-number">{priceText(row.unitPrice)}</td><td data-label="計價單位">{row.pricingUnitLabel}</td>
          <td data-label="備註">{row.note ?? ""}</td><td data-label="設定人">{row.createdBy ?? ""}</td></tr>)}</tbody></table></div>}
    </Dialog> : null}
    <div className="cy-md" data-pane={pane.pane}>
      <section className="cy-op-panel cy-md-list" aria-label="協力廠商清單">
        <ListToolbar compact={compact} search={search} onSearch={setSearch} searchLabel="搜尋協力廠商" placeholder="搜尋名稱、電話、統編" createLabel="＋ 新增協力廠商" onCreate={() => void startCreate()} busy={busy}
          openOnly={{ value: openOnly, onChange: setOpenOnly, label: "顯示使用中" }} count={shown.length}/>
        <div className="cy-op-list">
          {listRows}
          {shown.length === 0 ? <div className="cy-op-empty">{contractors.length ? "沒有符合條件的協力廠商。" : "尚無協力廠商，請按「＋ 新增協力廠商」。"}</div> : null}
        </div>
      </section>
      <section className="cy-op-panel cy-md-detail">
        <MasterDetailBack label="協力廠商清單" disabled={busy} onBack={async () => { if (draft && !(await canLeave())) return; setDraft(null); setCreating(false); pane.close(); }} />
        {draft ? <form id={formId} className="cy-op-form" onKeyDown={enterAdvancesFields} onSubmit={(event) => void save(event)}>
          <div className="cy-record-header cy-edit-header"><div><h2>{creating ? "新增協力廠商" : `修改 ${detail?.displayName ?? ""}`}</h2></div>
            <div className="cy-record-actions"><button type="button" className="cy-op-button" disabled={busy} onClick={() => void cancelEdit()}>取消</button>
              <button type="submit" className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>儲存</button></div></div>
          <RecordSheet label="協力廠商主檔" editing rows={sheetRows(true, draft)}/>
          <RecordRows title="聯絡人" editing rows={draft.contacts} columns={contactColumns}
            rowKey={(c,i)=>c.id??"new-"+i}
            onInsert={i=>patch({contacts:[...draft.contacts.slice(0,i+1),{name:"",title:"",phone:"",mobile:""},...draft.contacts.slice(i+1)]})}
            onRemove={i=>patch({contacts:draft.contacts.filter((_,j)=>i!==j)})}/>
        </form> : loadingDetail ? <Loading /> : detail ? <div>
          <div className="cy-record-header"><div><h2>{detail.displayName} <StatusChip tone={detail.isActive ? "success" : "neutral"}>{detail.isActive ? "使用中" : "停用"}</StatusChip></h2></div>
            <div className="cy-record-actions">
              <button type="button" className="cy-op-button" disabled={busy} onClick={startEdit}>修改</button>
              {detail.canDelete
                ? <button type="button" className="cy-op-button danger" disabled={busy} onClick={() => void remove()}>刪除</button>
                : <button type="button" className="cy-op-button" disabled={busy} onClick={() => void toggleActive()}>{detail.isActive ? "停用" : "啟用"}</button>}
            </div></div>
          <RecordSheet label="協力廠商主檔" editing={false} rows={sheetRows(false, contractorDraft(detail))}/>
          <RecordRows title="聯絡人" editing={false} columns={contactColumns}
            rows={detail.contacts.filter(c=>c.isActive).map(c=>({id:c.id,name:c.name,title:c.title??"",phone:c.phone??"",mobile:c.mobile??""}))}
            rowKey={(c,i)=>c.id??i} onInsert={()=>{}} onRemove={()=>{}}/>
          <div className="cy-op-subsection">
            <div className="cy-out-subsection-head"><h3>代工單價</h3><button type="button" className="cy-op-button compact" disabled={busy} onClick={() => void openPrice(null)}>＋ 設定單價</button></div>
            {compact?<CompactTable label="代工單價" empty="尚未設定代工單價，按「＋ 設定單價」新增。" columns={[{key:"no",label:"品號",width:62},{key:"name",label:"成品"},{key:"price",label:"單價",width:64,align:"right"},{key:"unit",label:"計價單位",width:84}]}
              rows={detail.pricing.map(row=>({key:row.id,label:row.itemName,cells:{no:row.itemNo,name:row.itemName,price:priceText(row.unitPrice),unit:row.pricingUnitLabel},
                actions:<><span className="cy-ct-step">生效 {formatDate(row.effectiveDate)}</span>{row.upcomingCount?<StatusChip tone="info">待生效 {row.upcomingCount} 筆</StatusChip>:null}<span className="cy-ct-ops cy-out-row-buttons">{priceActions(row)}</span></>}))}/>
        :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-out-table" aria-label="代工單價">
              <thead><tr><th>品號</th><th>成品</th><th className="is-number">單價</th><th>計價單位</th><th>生效日</th><th className="is-center">操作</th></tr></thead>
              <tbody>{detail.pricing.map((row) => <tr key={row.id}>
                <td className="cy-mono" data-label="品號">{row.itemNo}</td><td data-priority="title" data-label="成品">{row.itemName}</td>
                <td className="is-number" data-label="單價">{priceText(row.unitPrice)}</td><td data-label="計價單位">{row.pricingUnitLabel}</td>
                <td data-label="生效日">{formatDate(row.effectiveDate)}{row.upcomingCount ? <> <StatusChip tone="info">另有 {row.upcomingCount} 筆待生效</StatusChip></> : null}</td>
                <td data-label="操作" className="is-center"><span className="cy-out-row-buttons">
                  {priceActions(row)}
                </span></td></tr>)}
                {detail.pricing.length === 0 ? <tr><td colSpan={6}>尚未設定代工單價，按「＋ 設定單價」新增。</td></tr> : null}
              </tbody></table></div>}
          </div>
        </div> : <MasterDetailEmpty title="尚未選擇協力廠商" />}
      </section>
    </div>
  </>;
}

// ---------- BOM ----------

interface ComponentDraft { key: string; entry: ItemEntry; quantity: string; unit: string }
interface BomDraft { finished: OutsourcingItemOption | null; outputQuantity: string; outputUnit: string; components: ComponentDraft[] }
let componentSeq = 0;
const newComponent = (item: OutsourcingItemOption | null = null, quantity = "", unit = ""): ComponentDraft =>
  ({ key: `component-${++componentSeq}`, entry: entryOf(item), quantity, unit: unit || item?.baseUnit || "" });

export function BomWorkspace({ boms, onChanged, onEditingChange, notify, reportError }: MasterDataProps & { boms: readonly BomSummary[] }) {
  const compact = useCompactLayout();
  const pane = useMasterDetailPane();
  const [selectedId, setSelectedId] = useState<number | null>(boms.find((row) => row.isActive)?.id ?? null);
  const [detail, setDetail] = useState<BomDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [reload, setReload] = useState(0);
  const [draft, setDraft] = useState<BomDraft | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [openOnly, setOpenOnly] = useState(true);
  const { canLeave, confirm, confirmationDialog } = useEditorGuard(draft, busy, onEditingChange);

  const shown = boms.filter((row) => (!openOnly || row.isActive)
    && (!search.trim() || [row.finishedItemNo, row.finishedItemName].some((v) => v.includes(search.trim()))));

  useEffect(() => {
    if (selectedId == null) { setDetail(null); return; }
    let cancelled = false;
    setLoadingDetail(true);
    void loadBomDetail(selectedId)
      .then((value) => { if (!cancelled) setDetail(value); })
      .catch((error) => { if (!cancelled) reportError(outsourcingErrorMessage(error)); })
      .finally(() => { if (!cancelled) setLoadingDetail(false); });
    return () => { cancelled = true; };
  }, [selectedId, reload, reportError]);

  async function select(id: number) {
    if (draft && !(await canLeave())) return;
    setDraft(null); setCreating(false); setSelectedId(id); pane.open();
  }
  async function startCreate() {
    if (busy || (draft && !(await canLeave()))) return;
    setCreating(true); setDraft({ finished: null, outputQuantity: "1", outputUnit: "", components: [newComponent()] }); pane.open();
  }
  /** Units come from each Item's conversions, so load the current options before editing or copying. */
  async function loadDraft(source: BomDetail, copy: boolean) {
    if (busy) return;
    if (copy && draft && !(await canLeave())) return;
    setBusy(true);
    try {
      const items = await itemsById([source.finishedItemId, ...source.components.map((row) => row.itemId)]);
      setCreating(copy);
      setDraft({
        finished: copy ? null : items.get(source.finishedItemId) ?? null, outputQuantity: source.outputQuantity, outputUnit: copy ? "" : source.outputUnit,
        components: source.components.map((row) => newComponent(items.get(row.itemId) ?? null, row.quantity, row.unit)),
      });
      pane.open();
    } catch (error) { reportError(outsourcingErrorMessage(error)); } finally { setBusy(false); }
  }
  async function cancelEdit() { if (await canLeave()) { setDraft(null); setCreating(false); } }
  const patch = (value: Partial<BomDraft>) => setDraft((current) => current ? { ...current, ...value } : current);
  const patchComponent = (index: number, value: Partial<ComponentDraft>) =>
    setDraft((current) => current ? { ...current, components: current.components.map((row, i) => i === index ? { ...row, ...value } : row) } : current);
  const pickComponent = (index: number, entry: ItemEntry) => patchComponent(index, { entry, unit: entry.item ? (entry.item.allowedUnits.includes(draft?.components[index]?.unit ?? "") ? draft!.components[index].unit : entry.item.baseUnit) : "" });

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    if (!draft.finished) { reportError("請選擇成品。"); return; }
    const taken = boms.find((row) => row.finishedItemId === draft.finished!.id && row.id !== (creating ? 0 : detail?.id));
    if (taken) { reportError("這個成品已經有 BOM，請直接修改原本的 BOM。"); return; }
    if (!draft.outputQuantity.trim() || !draft.outputUnit) { reportError("請填寫產出數量與單位。"); return; }
    if (!draft.components.length) { reportError("請至少加入一項料件。"); return; }
    const missing = draft.components.findIndex((row) => !row.entry.item || !row.quantity.trim() || !row.unit);
    if (missing >= 0) { reportError(`第 ${missing + 1} 項料件缺少品號、用量或單位。`); return; }
    const input = {
      finishedItemId: draft.finished.id, outputQuantity: draft.outputQuantity.trim(), outputUnit: draft.outputUnit, isActive: creating || !detail ? true : detail.isActive,
      components: draft.components.map((row, index) => ({ itemId: row.entry.item!.id, quantity: row.quantity.trim(), unit: row.unit, sortOrder: index })),
    };
    setBusy(true);
    try {
      const saved = creating || !detail ? await createBom(input) : await updateBom(detail.id, { ...input, expectedRevision: detail.revision });
      setDetail(saved); setSelectedId(saved.id); setDraft(null); setCreating(false);
      notify(creating ? "BOM 已新增。" : "BOM 已儲存。");
      onChanged();
    } catch (error) {
      reportError(outsourcingErrorMessage(error));
    } finally { setBusy(false); }
  }

  async function toggleActive() {
    if (!detail || busy) return;
    const disable = detail.isActive, label = itemLabel({ itemNo: detail.finishedItemNo, name: detail.finishedItemName });
    if (!(await confirm({
      title: disable ? "停用 BOM" : "啟用 BOM",
      description: disable ? `停用「${label}」的 BOM 後，新代工單不會自動帶入；既有代工單不受影響。` : `啟用「${label}」的 BOM 後，新代工單會自動帶入。`,
      confirmLabel: disable ? "停用" : "啟用", confirmTone: disable ? "danger" : "primary",
    }))) return;
    setBusy(true);
    try { setDetail(await setBomActive(detail.id, detail.revision, !disable)); notify(disable ? "已停用。" : "已啟用。"); onChanged(); }
    catch (error) { reportError(outsourcingErrorMessage(error)); } finally { setBusy(false); }
  }
  async function remove() {
    if (!detail || busy) return;
    if (!(await confirm({ title: "刪除 BOM", description: `刪除「${itemLabel({ itemNo: detail.finishedItemNo, name: detail.finishedItemName })}」的 BOM 後無法復原，確定刪除？`, confirmLabel: "刪除", confirmTone: "danger" }))) return;
    setBusy(true);
    try {
      await deleteBom(detail.id, detail.revision);
      setSelectedId(boms.find((row) => row.id !== detail.id && row.isActive)?.id ?? null); setDetail(null); pane.close(); notify("BOM 已刪除。"); onChanged();
    } catch (error) {
      reportError(outsourcingErrorMessage(error));
      if (error instanceof ApiClientError && error.status === 409) setReload((value) => value + 1);
    } finally { setBusy(false); }
  }

  const componentColumns:RowColumn<ComponentDraft>[]=[
    {label:"品號",width:"150px",view:r=>r.entry.itemNo,edit:(r,i)=><ItemNoCell entry={r.entry} onResolved={entry=>pickComponent(i,entry)}/>},
    {label:"品名",view:r=>r.entry.nameText,edit:(r,i)=><ItemNameCell entry={r.entry}
      onTyped={text=>patchComponent(i,{entry:{itemNo:"",nameText:text,item:null},unit:""})} onPick={item=>pickComponent(i,entryOf(item))}/>},
    {label:"用量",width:"120px",view:r=>num(r.quantity),edit:(r,i)=><input className="cy-sheet-input cy-out-num-input" inputMode="decimal" value={r.quantity} onChange={e=>patchComponent(i,{quantity:e.target.value})}/>},
    {label:"單位",width:"140px",view:r=>r.unit,edit:(r,i)=><UnitDropdownCell item={r.entry.item} unit={r.unit} onChange={unit=>patchComponent(i,{unit})}/>}
  ];
  const readComponentColumns:RowColumn<BomDetail["components"][number]>[]=[
    {label:"品號",width:"150px",phone:66,view:r=>r.itemNo,edit:()=> <span/>},
    {label:"品名",phone:"flex",view:r=>r.itemName,edit:()=> <span/>},
    {label:"用量",width:"120px",phone:54,view:r=>num(r.quantity),edit:()=> <span/>},
    {label:"單位",width:"140px",phone:50,view:r=>r.unit,edit:()=> <span/>}
  ];
  const perText = (quantity: string, unit: string) => `料件（每 ${quantity || "—"}${unit ? " " + unit : ""}）`;
  const sheetRows = (editing: boolean, value: { finished: string; finishedOption?: OutsourcingItemOption | null; quantity: string; unit: string }) => [
    { columns: "minmax(0, 3fr) minmax(0, 1fr) minmax(0, 1fr)", cells: [
      { label: "成品", required: true, view: value.finished, edit: <ItemSelect label="成品" value={draft?.finished ?? null}
        onChange={item => patch({ finished: item, outputUnit: item ? (item.allowedUnits.includes(draft?.outputUnit ?? "") ? draft!.outputUnit : item.baseUnit) : "" })}/> },
      { label: "產出數量", required: true, view: value.quantity, edit: <input className="cy-sheet-input cy-out-num-input" inputMode="decimal" required value={draft?.outputQuantity ?? ""} onChange={e=>patch({outputQuantity:e.target.value})}/> },
      { label: "產出單位", required: true, view: value.unit, edit: <select className="cy-sheet-input" required value={draft?.outputUnit ?? ""} disabled={!draft?.finished} onChange={e=>patch({outputUnit:e.target.value})}>
        {(draft?.finished?.allowedUnits ?? (draft?.outputUnit ? [draft.outputUnit] : [])).map(u=><option key={u} value={u}>{draft?.finished?.unitLabels?.[u] ?? u}</option>)}</select> },
    ] },
  ].map((row) => editing ? row : { ...row, cells: row.cells.map((cell) => ({ ...cell, edit: undefined })) });

  const listRows = shown.map((row) => {
    const status = row.isActive ? null : <StatusChip tone="neutral">停用</StatusChip>;
    return compact
      ? <ListRow key={row.id} title={formatItem(row.finishedItemNo, row.finishedItemName)} trailing={status ?? undefined} selected={selectedId === row.id && !creating} onClick={() => void select(row.id)}/>
      : <ResultRow key={row.id} no={row.finishedItemNo} name={row.finishedItemName} status={status} selected={selectedId === row.id && !creating} onClick={() => void select(row.id)}/>;
  });
  const title = detail ? formatItem(detail.finishedItemNo, detail.finishedItemName) : "";

  return <>
    {confirmationDialog}
    <div className="cy-md" data-pane={pane.pane}>
      <section className="cy-op-panel cy-md-list" aria-label="BOM 清單">
        <ListToolbar compact={compact} search={search} onSearch={setSearch} searchLabel="搜尋 BOM" placeholder="搜尋品號、品名" createLabel="＋ 新增 BOM" onCreate={() => void startCreate()} busy={busy}
          openOnly={{ value: openOnly, onChange: setOpenOnly, label: "顯示使用中" }} count={shown.length}/>
        <div className="cy-op-list">
          {listRows}
          {shown.length === 0 ? <div className="cy-op-empty">{boms.length ? "沒有符合條件的 BOM。" : "尚無 BOM，請按「＋ 新增 BOM」。"}</div> : null}
        </div>
      </section>
      <section className="cy-op-panel cy-md-detail">
        <MasterDetailBack label="BOM 清單" disabled={busy} onBack={async () => { if (draft && !(await canLeave())) return; setDraft(null); setCreating(false); pane.close(); }} />
        {draft ? <form className="cy-op-form" onKeyDown={enterAdvancesFields} onSubmit={(event) => void save(event)}>
          <div className="cy-record-header cy-edit-header"><div><h2>{creating ? "新增 BOM" : `修改 ${title}`}</h2></div>
            <div className="cy-record-actions"><button type="button" className="cy-op-button" disabled={busy} onClick={() => void cancelEdit()}>取消</button>
              <button type="submit" className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>儲存</button></div></div>
          <RecordSheet label="BOM 主檔" editing rows={sheetRows(true, { finished: draft.finished ? itemLabel(draft.finished) : "", quantity: draft.outputQuantity, unit: draft.outputUnit })}/>
          <RecordRows title={perText(draft.outputQuantity, draft.outputUnit)} addLabel="料件" editing columns={componentColumns} rows={draft.components} rowKey={r=>r.key}
            onInsert={i=>patch({components:[...draft.components.slice(0,i+1),newComponent(),...draft.components.slice(i+1)]})}
            onRemove={i=>patch({components:draft.components.filter((_,j)=>i!==j)})}/>
        </form> : loadingDetail ? <Loading /> : detail ? <div>
          <div className="cy-record-header"><div><h2>{title} <StatusChip tone={detail.isActive ? "success" : "neutral"}>{detail.isActive ? "使用中" : "停用"}</StatusChip></h2></div>
            <div className="cy-record-actions">
              <button type="button" className="cy-op-button" disabled={busy} aria-busy={busy || undefined} onClick={() => void loadDraft(detail, false)}>修改</button>
              <button type="button" className="cy-op-button" disabled={busy} onClick={() => void loadDraft(detail, true)}>複製成新 BOM</button>
              {detail.canDelete
                ? <button type="button" className="cy-op-button danger" disabled={busy} onClick={() => void remove()}>刪除</button>
                : <button type="button" className="cy-op-button" disabled={busy} onClick={() => void toggleActive()}>{detail.isActive ? "停用" : "啟用"}</button>}
            </div></div>
          <RecordSheet label="BOM 主檔" editing={false} rows={sheetRows(false, { finished: title, quantity: detail.outputQuantity, unit: detail.outputUnit })}/>
          <RecordRows title={perText(detail.outputQuantity, detail.outputUnit)} editing={false} columns={readComponentColumns} rows={detail.components} rowKey={r=>r.id} onInsert={()=>{}} onRemove={()=>{}}/>
        </div> : <MasterDetailEmpty title="尚未選擇 BOM" />}
      </section>
    </div>
  </>;
}
