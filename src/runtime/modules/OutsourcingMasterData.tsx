import {Field,FormSection} from "../../ui/forms/Field";
import {RecordSheet,RecordRows,type RowColumn} from "../../ui/forms/RecordSheet";
import { formatItem } from "../../ui/foundation/format";
import { FormEvent, useEffect, useId, useState } from "react";
import type { BomDetail, BomSummary, ContractorDetail, ContractorEntityType, ContractorPrice, ContractorSummary } from "../../../shared/contractor-outsourcing";
import type { OutsourcingItemOption } from "../../../shared/business-lookups";
import { ApiClientError } from "../../api/client";
import {
  createBom, createContractor, loadBomDetail, loadContractorDetail, loadOutsourcingLookups, setContractorPrice, updateBom, updateContractor,
} from "../api/outsourcing-runtime-client";
import { Loading } from "../../ui/feedback/Loading";
import { enterAdvancesFields, enterAdvancesThenSubmits } from "../../ui/foundation/enter-advance";
import { useUnsavedChangesGuard } from "../../ui/foundation/useUnsavedChangesGuard";
import { MasterDetailBack, MasterDetailEmpty, useMasterDetailPane } from "../../ui/layout/MasterDetail";
import { Dialog } from "../../ui/overlays/Dialog";
import { useConfirmation } from "../../ui/overlays/useConfirmation";
import { EntityPicker } from "../../ui/pickers/EntityPicker";
import { StatusChip } from "../../ui/primitives/StatusChip";
import { IconButton } from "../../ui/actions/IconButton";
import { Icons } from "../../ui/actions/icons";
import { RowActions, rowActionsWidth } from "../../ui/actions/RowActions";

export function outsourcingErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.code.includes("REVISION_CONFLICT")) return "資料已被其他人修改，請重新載入後再操作。";
    if (error.status === 403) return "你目前沒有執行此代工操作的權限。";
    if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID") return "登入狀態已失效，請重新登入。";
    if (error.code === "IDENTITY_UNAVAILABLE") return "身分服務暫時無法使用，請稍後再試。";
    if (error.code === "BOM_REF_CONFLICT") return "已有相同代號的 BOM，請換一個代號。";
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

const itemLabel = (row: { itemNo: string; name: string }) => formatItem(row.itemNo, row.name);
const searchItems = async (query: string) => (await loadOutsourcingLookups({ itemQuery: query, limit: 20 })).items;
async function itemsById(ids: readonly number[]): Promise<Map<number, OutsourcingItemOption>> {
  if (!ids.length) return new Map();
  const result = await loadOutsourcingLookups({ itemIds: ids, limit: ids.length });
  return new Map(result.items.map((row) => [row.id, row]));
}
function unitsOf(item: OutsourcingItemOption | null, current: string): readonly string[] {
  if (item?.allowedUnits.length) return item.allowedUnits;
  return current ? [current] : [];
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
  return { canLeave, confirmationDialog };
}

// ---------- Contractors and their current prices ----------

interface ContactDraft { id?: number; name: string; title: string; phone: string; mobile: string }
interface ContractorDraft {
  entityType: ContractorEntityType; billingMethod: "single"|"monthly"; displayName: string; legalName: string; taxId: string;
  phone: string; address: string; note: string; isActive: boolean; contacts: ContactDraft[];
}
interface PriceDraft { item: OutsourcingItemOption | null; existing: ContractorPrice | null; pricingUnit: string; unitPrice: string; note: string }

const blankContractor = (): ContractorDraft => ({ entityType: "organization", billingMethod:"single", displayName: "", legalName: "", taxId: "", phone: "", address: "", note: "", isActive: true, contacts: [] });
function contractorDraft(detail: ContractorDetail): ContractorDraft {
  return {
    entityType: detail.entityType, billingMethod:detail.billingMethod, displayName: detail.displayName, legalName: detail.legalName ?? "", taxId: detail.taxId ?? "",
    phone: detail.phone ?? "", address: detail.address ?? "", note: detail.note ?? "", isActive: detail.isActive,
    contacts: detail.contacts.filter((row) => row.isActive).map((row) => ({ id: row.id, name: row.name, title: row.title ?? "", phone: row.phone ?? "", mobile: row.mobile ?? "" })),
  };
}
const orNull = (value: string) => value.trim() || null;

export function ContractorWorkspace({ contractors, onChanged, onEditingChange, notify, reportError }: MasterDataProps & { contractors: readonly ContractorSummary[] }) {
  const pane = useMasterDetailPane();
  const [selectedId, setSelectedId] = useState<number | null>(contractors[0]?.id ?? null);
  const [detail, setDetail] = useState<ContractorDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [reload, setReload] = useState(0);
  const [draft, setDraft] = useState<ContractorDraft | null>(null);
  const [creating, setCreating] = useState(false);
  const [price, setPrice] = useState<PriceDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const priceFormId = useId();
  const { canLeave, confirmationDialog } = useEditorGuard(draft, busy, onEditingChange);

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
      phone: orNull(draft.phone), address: orNull(draft.address), note: orNull(draft.note), isActive: draft.isActive,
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

  async function openPrice(existing: ContractorPrice | null) {
    if (!detail || busy) return;
    if (!existing) { setPrice({ item: null, existing: null, pricingUnit: "", unitPrice: "", note: "" }); return; }
    try {
      const item = (await itemsById([existing.itemId])).get(existing.itemId) ?? null;
      setPrice({ item, existing, pricingUnit: existing.pricingUnit, unitPrice: existing.unitPrice, note: existing.note ?? "" });
    } catch (error) { reportError(outsourcingErrorMessage(error)); }
  }
  async function savePrice(event: FormEvent) {
    event.preventDefault();
    if (!detail || !price || busy) return;
    if (!price.item) { reportError("請選擇商品。"); return; }
    if (!price.pricingUnit) { reportError("請選擇計價單位。"); return; }
    if (!price.unitPrice.trim()) { reportError("請填寫單價。"); return; }
    setBusy(true);
    try {
      const current = price.existing ?? detail.pricing.find((row) => row.itemId === price.item?.id) ?? null;
      const saved = await setContractorPrice(detail.id, {
        itemId: price.item.id, pricingUnit: price.pricingUnit, unitPrice: price.unitPrice.trim(), note: orNull(price.note),
        ...(current ? { expectedRevision: current.revision } : {}),
      });
      setDetail(saved); setPrice(null); notify("代工單價已儲存。");
    } catch (error) {
      reportError(outsourcingErrorMessage(error));
      if (error instanceof ApiClientError && error.status === 409) setReload((value) => value + 1);
    } finally { setBusy(false); }
  }

  const contactColumns:RowColumn<ContactDraft>[]=[
    {label:"姓名",view:c=>c.name,edit:(c,i)=><input className="cy-sheet-input" required value={c.name} onChange={e=>patchContact(i,{name:e.target.value})}/>},
    {label:"職稱",view:c=>c.title,edit:(c,i)=><input className="cy-sheet-input" value={c.title} onChange={e=>patchContact(i,{title:e.target.value})}/>},
    {label:"電話",view:c=>c.phone,edit:(c,i)=><input className="cy-sheet-input" value={c.phone} onChange={e=>patchContact(i,{phone:e.target.value})}/>},
    {label:"手機",view:c=>c.mobile,edit:(c,i)=><input className="cy-sheet-input" value={c.mobile} onChange={e=>patchContact(i,{mobile:e.target.value})}/>}
  ];
  return <>
    {confirmationDialog}
    {price ? <Dialog showCloseButton={false} open title={price.existing ? `修改單價：${price.existing.itemName}` : "設定代工單價"} size="medium" dismissible={!busy} onClose={() => setPrice(null)}
      description="同一商品只有一個現行單價；修改後，已計價的代工單不受影響。"
      footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={() => setPrice(null)}>取消</button><button type="submit" form={priceFormId} className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>儲存單價</button></div>}>
      <form id={priceFormId} className="cy-op-form" onKeyDown={enterAdvancesThenSubmits} onSubmit={(event) => void savePrice(event)}>
    <FormSection>
        <div className="wide"><EntityPicker<OutsourcingItemOption> label="商品" required disabled={busy || price.existing !== null} value={price.item}
          onSelect={(row) => setPrice({ ...price, item: row, pricingUnit: row?.baseUnit ?? "" })} search={searchItems}
          getKey={(row) => row.id} getLabel={itemLabel} placeholder="輸入品號、品名或規格" /></div>
        <Field label="計價單位" size="s"><select className="cy-op-input" value={price.pricingUnit} disabled={busy || !price.item} onChange={(event) => setPrice({ ...price, pricingUnit: event.target.value })}>
          {unitsOf(price.item, price.pricingUnit).map((unit) => <option key={unit}>{unit}</option>)}</select></Field>
        <Field label="單價（元）" size="s"><input className="cy-op-input" inputMode="decimal" value={price.unitPrice} disabled={busy} onChange={(event) => setPrice({ ...price, unitPrice: event.target.value })} /></Field>
        <Field label="備註" size="l"><input className="cy-op-input" value={price.note} disabled={busy} onChange={(event) => setPrice({ ...price, note: event.target.value })} /></Field>
      
    </FormSection>
  </form>
    </Dialog> : null}
    <div className="cy-md" data-pane={pane.pane}>
      <section className="cy-op-panel cy-md-list" aria-label="代工對象清單">
        <div className="cy-md-toolbar"><div className="cy-md-toolbar-lead"><button type="button" className="cy-op-button primary" disabled={busy} onClick={() => void startCreate()}>＋ 新增代工對象</button></div></div>
        <div className="cy-op-list">
        {contractors.map((row) => <button type="button" className={`cy-op-list-row ${selectedId === row.id && !creating ? "active" : ""}`} key={row.id} onClick={() => void select(row.id)}>
          <strong>{row.displayName}</strong><span>{row.phone ?? "—"}{row.isActive ? "" : " · 停用"}</span></button>)}
        {contractors.length === 0 ? <div className="cy-op-empty">尚無代工對象，請按上方「＋ 新增代工對象」。</div> : null}
      </div></section>
      <section className="cy-op-panel cy-md-detail">
        <MasterDetailBack label="代工對象清單" disabled={busy} onBack={async () => { if (draft && !(await canLeave())) return; setDraft(null); setCreating(false); pane.close(); }} />
        {draft ? <form className="cy-op-form" onKeyDown={enterAdvancesFields} onSubmit={(event) => void save(event)}>
    <RecordSheet label="協力廠商主檔" editing rows={[
      {columns:"2fr 1fr 1fr",cells:[
        {label:"名稱",required:true,view:draft.displayName,edit:<input className="cy-sheet-input" required value={draft.displayName} onChange={e=>patch({displayName:e.target.value})}/>},
        {label:"類型",view:draft.entityType==="organization"?"公司／工廠":"個人",edit:<select className="cy-sheet-input" value={draft.entityType} onChange={e=>patch({entityType:e.target.value as ContractorEntityType})}><option value="organization">公司／工廠</option><option value="person">個人</option></select>},
        {label:"結帳方式",view:draft.billingMethod==="monthly"?"月結":"單次結帳",edit:<select className="cy-sheet-input" value={draft.billingMethod} onChange={e=>patch({billingMethod:e.target.value as "monthly"|"single"})}><option value="single">單次結帳</option><option value="monthly">月結</option></select>}
      ]},
      {columns:"2fr 1fr 1fr",cells:[
        {label:"正式名稱",view:draft.legalName,edit:<input className="cy-sheet-input" value={draft.legalName} onChange={e=>patch({legalName:e.target.value})}/>},
        {label:"統編",view:draft.taxId,edit:<input className="cy-sheet-input" value={draft.taxId} onChange={e=>patch({taxId:e.target.value})}/>},
        {label:"電話",view:draft.phone,edit:<input className="cy-sheet-input" value={draft.phone} onChange={e=>patch({phone:e.target.value})}/>}
      ]},
      {columns:"1fr",cells:[{label:"地址",view:draft.address,edit:<input className="cy-sheet-input" value={draft.address} onChange={e=>patch({address:e.target.value})}/>}]},
      {columns:"1fr",cells:[{label:"備註",view:draft.note,edit:<input className="cy-sheet-input" value={draft.note} onChange={e=>patch({note:e.target.value})}/>}]},
      {columns:"1fr",cells:[{label:"使用中",view:draft.isActive?"是":"否",edit:<input type="checkbox" checked={draft.isActive} onChange={e=>patch({isActive:e.target.checked})}/>}]}
    ]}/>
    <RecordRows title="聯絡人" editing rows={draft.contacts} columns={contactColumns}
      rowKey={(c,i)=>c.id??"new-"+i}
      onInsert={i=>patch({contacts:[...draft.contacts.slice(0,i+1),{name:"",title:"",phone:"",mobile:""},...draft.contacts.slice(i+1)]})}
      onRemove={i=>patch({contacts:draft.contacts.filter((_,j)=>i!==j)})}/>

  </form> : loadingDetail ? <Loading /> : detail ? <div>
          <div className="cy-record-header"><div><h2>{detail.displayName}</h2><p>{[detail.legalName, detail.entityType === "person" ? "個人" : "公司／工廠"].filter(Boolean).join(" · ")}</p></div>
            <div className="cy-record-actions"><StatusChip tone={detail.isActive ? "success" : "neutral"}>{detail.isActive ? "使用中" : "停用"}</StatusChip>
              <button type="button" className="cy-op-button" disabled={busy} onClick={startEdit}>修改</button></div></div>
          <RecordSheet label="協力廠商主檔" editing={false} rows={[
            {columns:"2fr 1fr 1fr",cells:[
              {label:"名稱",view:detail.displayName},
              {label:"類型",view:detail.entityType==="organization"?"公司／工廠":"個人"},
              {label:"結帳方式",view:detail.billingMethod==="monthly"?"月結":"單次結帳"}]},
            {columns:"2fr 1fr 1fr",cells:[
              {label:"正式名稱",view:detail.legalName},{label:"統編",view:detail.taxId},{label:"電話",view:detail.phone}]},
            {columns:"1fr",cells:[{label:"地址",view:detail.address}]},
            {columns:"1fr",cells:[{label:"備註",view:detail.note}]},
            {columns:"1fr",cells:[{label:"使用中",view:detail.isActive?"是":"否"}]}
          ]}/>
          <RecordRows title="聯絡人" editing={false} columns={contactColumns}
            rows={detail.contacts.filter(c=>c.isActive).map(c=>({id:c.id,name:c.name,title:c.title??"",phone:c.phone??"",mobile:c.mobile??""}))}
            rowKey={(c,i)=>c.id??i} onInsert={()=>{}} onRemove={()=>{}}/>
          <div className="cy-op-subsection">
            <div className="cy-out-subsection-head"><h3>現行代工單價</h3><button type="button" className="cy-op-button compact" disabled={busy} onClick={() => void openPrice(null)}>＋ 設定單價</button></div>
            {detail.pricing.length ? <div className="cy-op-table-wrap"><table className="cy-op-table cy-rt" aria-label="現行代工單價">
              <colgroup><col span={5}/><col style={{width:rowActionsWidth(1)}}/></colgroup>
              <thead><tr><th>品號</th><th>商品</th><th className="num">單價</th><th>單位</th><th>備註</th><th className="cy-status-head">操作</th></tr></thead>
              <tbody>{detail.pricing.map((row) => <tr key={row.id}><td className="cy-mono" data-label="品號">{row.itemNo}</td><td data-priority="title">{row.itemName}</td><td className="num" data-label="單價">{row.unitPrice}</td><td data-label="單位">{row.pricingUnit}</td><td data-label="備註">{row.note ?? ""}</td>
                <td data-label="操作"><RowActions><IconButton variant="table" icon={Icons.edit} label={"修改單價 "+row.itemName} disabled={busy} onClick={() => void openPrice(row)}/></RowActions></td></tr>)}</tbody></table></div>
              : <p className="cy-out-hint">尚未設定現行單價。計價時會依這裡的單價計算。</p>}
          </div>
        </div> : <MasterDetailEmpty title="尚未選擇代工對象" />}
      </section>
    </div>
  </>;
}

// ---------- BOM ----------

interface ComponentDraft { key: string; item: OutsourcingItemOption | null; quantity: string; unit: string }
interface BomDraft { recipeRef: string; finished: OutsourcingItemOption | null; outputQuantity: string; outputUnit: string; isActive: boolean; components: ComponentDraft[] }
let componentSeq = 0;
const newComponent = (item: OutsourcingItemOption | null = null, quantity = "", unit = ""): ComponentDraft =>
  ({ key: `component-${++componentSeq}`, item, quantity, unit: unit || item?.baseUnit || "" });

export function BomWorkspace({ boms, onChanged, onEditingChange, notify, reportError }: MasterDataProps & { boms: readonly BomSummary[] }) {
  const pane = useMasterDetailPane();
  const [selectedId, setSelectedId] = useState<number | null>(boms[0]?.id ?? null);
  const [detail, setDetail] = useState<BomDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [draft, setDraft] = useState<BomDraft | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const { canLeave, confirmationDialog } = useEditorGuard(draft, busy, onEditingChange);

  useEffect(() => {
    if (selectedId == null) { setDetail(null); return; }
    let cancelled = false;
    setLoadingDetail(true);
    void loadBomDetail(selectedId)
      .then((value) => { if (!cancelled) setDetail(value); })
      .catch((error) => { if (!cancelled) reportError(outsourcingErrorMessage(error)); })
      .finally(() => { if (!cancelled) setLoadingDetail(false); });
    return () => { cancelled = true; };
  }, [selectedId, reportError]);

  async function select(id: number) {
    if (draft && !(await canLeave())) return;
    setDraft(null); setCreating(false); setSelectedId(id); pane.open();
  }
  async function startCreate() {
    if (busy || (draft && !(await canLeave()))) return;
    setCreating(true); setDraft({ recipeRef: "", finished: null, outputQuantity: "1", outputUnit: "", isActive: true, components: [newComponent()] }); pane.open();
  }
  async function startEdit() {
    if (!detail || busy) return;
    setBusy(true);
    try {
      // Units come from each Item's conversions, so load the current options before editing.
      const items = await itemsById([detail.finishedItemId, ...detail.components.map((row) => row.itemId)]);
      setCreating(false);
      setDraft({
        recipeRef: detail.recipeRef, finished: items.get(detail.finishedItemId) ?? null, outputQuantity: detail.outputQuantity, outputUnit: detail.outputUnit,
        isActive: detail.isActive, components: detail.components.map((row) => newComponent(items.get(row.itemId) ?? null, row.quantity, row.unit)),
      });
    } catch (error) { reportError(outsourcingErrorMessage(error)); } finally { setBusy(false); }
  }
  async function cancelEdit() { if (await canLeave()) { setDraft(null); setCreating(false); } }
  const patch = (value: Partial<BomDraft>) => setDraft((current) => current ? { ...current, ...value } : current);
  const patchComponent = (index: number, value: Partial<ComponentDraft>) =>
    setDraft((current) => current ? { ...current, components: current.components.map((row, i) => i === index ? { ...row, ...value } : row) } : current);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    if (!draft.recipeRef.trim()) { reportError("請填寫 BOM 代號。"); return; }
    if (!draft.finished) { reportError("請選擇成品。"); return; }
    if (!draft.outputQuantity.trim() || !draft.outputUnit) { reportError("請填寫產出數量與單位。"); return; }
    if (!draft.components.length) { reportError("請至少加入一項料件。"); return; }
    const missing = draft.components.findIndex((row) => !row.item || !row.quantity.trim() || !row.unit);
    if (missing >= 0) { reportError(`第 ${missing + 1} 項料件缺少商品、數量或單位。`); return; }
    const input = {
      recipeRef: draft.recipeRef.trim(), finishedItemId: draft.finished.id, outputQuantity: draft.outputQuantity.trim(), outputUnit: draft.outputUnit, isActive: draft.isActive,
      components: draft.components.map((row, index) => ({ itemId: row.item!.id, quantity: row.quantity.trim(), unit: row.unit, sortOrder: index })),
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

  const componentColumns:RowColumn<ComponentDraft>[]=[
    {label:"料件",view:r=>r.item?itemLabel(r.item):"—",
      edit:(r,i)=><EntityPicker<OutsourcingItemOption> label={<span className="cy-visually-hidden">料件</span>} value={r.item}
      onSelect={item=>patchComponent(i,{item,unit:item?.baseUnit??""})} search={searchItems}
      getKey={item=>item.id} getLabel={itemLabel}/>},
    {label:"數量",view:r=>r.quantity,edit:(r,i)=><input className="cy-sheet-input" inputMode="decimal" value={r.quantity} onChange={e=>patchComponent(i,{quantity:e.target.value})}/>},
    {label:"單位",view:r=>r.unit,edit:(r,i)=><select className="cy-sheet-input" value={r.unit} disabled={!r.item} onChange={e=>patchComponent(i,{unit:e.target.value})}>
      {unitsOf(r.item,r.unit).map(u=><option key={u}>{u}</option>)}</select>}
  ];
  const readComponentColumns:RowColumn<BomDetail["components"][number]>[]=[
    {label:"料件",view:r=>formatItem(r.itemNo,r.itemName),edit:()=> <span/>},
    {label:"數量",view:r=>r.quantity,edit:()=> <span/>},
    {label:"單位",view:r=>r.unit,edit:()=> <span/>}
  ];
  return <>
    {confirmationDialog}
    <div className="cy-md" data-pane={pane.pane}>
      <section className="cy-op-panel cy-md-list" aria-label="BOM 清單">
        <div className="cy-md-toolbar"><div className="cy-md-toolbar-lead"><button type="button" className="cy-op-button primary" disabled={busy} onClick={() => void startCreate()}>＋ 新增 BOM</button></div></div>
        <div className="cy-op-list">
        {boms.map((row) => <button type="button" className={`cy-op-list-row ${selectedId === row.id && !creating ? "active" : ""}`} key={row.id} onClick={() => void select(row.id)}>
          <strong>{row.finishedItemName}</strong><span><span className="cy-mono">{row.recipeRef}</span> · {row.finishedItemNo}{row.isActive ? "" : " · 停用"}</span></button>)}
        {boms.length === 0 ? <div className="cy-op-empty">尚無 BOM，請按上方「＋ 新增 BOM」。</div> : null}
      </div></section>
      <section className="cy-op-panel cy-md-detail">
        <MasterDetailBack label="BOM 清單" disabled={busy} onBack={async () => { if (draft && !(await canLeave())) return; setDraft(null); setCreating(false); pane.close(); }} />
        {draft ? <form className="cy-op-form" onKeyDown={enterAdvancesFields} onSubmit={(event) => void save(event)}>
    <FormSection>
          <div className="cy-record-header cy-edit-header"><div><h2>{creating ? "新增 BOM" : `修改 ${detail?.recipeRef ?? "BOM"}`}</h2></div><div className="cy-record-actions"><button type="button" className="cy-op-button" disabled={busy} onClick={() => void cancelEdit()}>取消</button>
            <button className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>{creating ? "建立 BOM" : "儲存修改"}</button></div></div>
          <RecordSheet label="BOM 主檔" editing rows={[
            {columns:"1fr 2fr",cells:[
              {label:"BOM 名稱",required:true,view:draft.recipeRef,edit:<input className="cy-sheet-input" required value={draft.recipeRef} onChange={e=>patch({recipeRef:e.target.value})}/>},
              {label:"成品",required:true,view:draft.finished?itemLabel(draft.finished):"",
                edit:<EntityPicker<OutsourcingItemOption> label={<span className="cy-visually-hidden">成品</span>} required value={draft.finished}
                onSelect={item=>patch({finished:item,outputUnit:item?.baseUnit??""})} search={searchItems} getKey={item=>item.id} getLabel={itemLabel}/>}
            ]},
            {columns:"1fr 1fr 1fr",cells:[
              {label:"產出數量",required:true,view:draft.outputQuantity,edit:<input className="cy-sheet-input" inputMode="decimal" required value={draft.outputQuantity} onChange={e=>patch({outputQuantity:e.target.value})}/>},
              {label:"產出單位",required:true,view:draft.outputUnit,edit:<select className="cy-sheet-input" required value={draft.outputUnit} disabled={!draft.finished} onChange={e=>patch({outputUnit:e.target.value})}>{unitsOf(draft.finished,draft.outputUnit).map(u=><option key={u}>{u}</option>)}</select>},
              {label:"使用中",view:draft.isActive?"是":"否",edit:<input type="checkbox" checked={draft.isActive} onChange={e=>patch({isActive:e.target.checked})}/>}
            ]}
          ]}/>
          <RecordRows title="BOM 料件" editing columns={componentColumns} rows={draft.components}
            rowKey={r=>r.key}
            onInsert={i=>patch({components:[...draft.components.slice(0,i+1),newComponent(),...draft.components.slice(i+1)]})}
            onRemove={i=>patch({components:draft.components.filter((_,j)=>i!==j)})}/>
</FormSection>
  </form> : loadingDetail ? <Loading /> : detail ? <div>
          <div className="cy-record-header"><div><h2>{detail.finishedItemName}</h2><p><span className="cy-mono">{detail.recipeRef}</span> · {detail.finishedItemNo}</p></div>
            <div className="cy-record-actions"><StatusChip tone={detail.isActive ? "success" : "neutral"}>{detail.isActive ? "使用中" : "停用"}</StatusChip>
              <button type="button" className="cy-op-button" disabled={busy} aria-busy={busy || undefined} onClick={() => void startEdit()}>修改</button></div></div>
          <RecordSheet label="BOM 主檔" editing={false} rows={[
            {columns:"1fr 2fr",cells:[
              {label:"BOM 名稱",view:detail.recipeRef},
              {label:"成品",view:formatItem(detail.finishedItemNo,detail.finishedItemName)}
            ]},
            {columns:"1fr 1fr 1fr",cells:[
              {label:"產出數量",view:detail.outputQuantity},
              {label:"產出單位",view:detail.outputUnit},
              {label:"使用中",view:detail.isActive?"是":"否"}
            ]}
          ]}/>
          <RecordRows title="BOM 料件" editing={false} columns={readComponentColumns} rows={detail.components} rowKey={r=>r.id} onInsert={()=>{}} onRemove={()=>{}}/>
        </div> : <MasterDetailEmpty title="尚未選擇 BOM" />}
      </section>
    </div>
  </>;
}
