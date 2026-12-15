import { IconButton } from "../../../ui/actions/IconButton";
import { Icons } from "../../../ui/actions/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { itemPhotoUrl, type ItemPhoto } from "../../../../shared/item-photo";
import { loadItemPhotos, saveItemPhotos, type ItemPhotoUpload } from "../../api/item-photo-client";
import { formatDate } from "../../../ui/foundation/format";
import { Dialog } from "../../../ui/overlays/Dialog";
import { movePhoto, photoMetaText, prepareItemPhoto, remainingPhotoSlots, takePhotoFiles } from "./item-photo-image";
import "./item-photo.css";

/** One entry of the photo list as the box and the large view draw it. */
export interface PhotoView { key: string; url: string; thumbUrl: string; width: number; height: number; bytes: number; createdAt: string; createdByName: string }
export type PhotoSlotDraft =
  | { kind: "stored"; photo: ItemPhoto }
  | { kind: "new"; upload: ItemPhotoUpload; url: string; width: number; height: number; bytes: number };

export const storedViews = (itemId: number, photos: readonly ItemPhoto[]): PhotoView[] => photos.map(photo => ({
  key: photo.id, url: itemPhotoUrl(itemId, photo.id), thumbUrl: itemPhotoUrl(itemId, photo.id, true), width: photo.width,
  height: photo.height, bytes: photo.bytes, createdAt: photo.createdAt, createdByName: photo.createdByName,
}));
export const slotViews = (itemId: number, slots: readonly PhotoSlotDraft[]): PhotoView[] => slots.map((slot, index) => slot.kind === "stored"
  ? storedViews(itemId, [slot.photo])[0]
  : { key: "new" + index + slot.url, url: slot.url, thumbUrl: slot.url, width: slot.width, height: slot.height, bytes: slot.bytes, createdAt: "", createdByName: "" });

/** Stored photos of the open item, plus the edit draft that is committed together with the other fields on 儲存. */
export function useItemPhotos(itemId: number | null, epoch: number) {
  const [stored, setStored] = useState<readonly ItemPhoto[]>([]);
  const [slots, setSlots] = useState<PhotoSlotDraft[] | null>(null);
  const [preparing, setPreparing] = useState(false);
  useEffect(() => {
    let live = true;
    setStored([]);
    if (itemId != null) loadItemPhotos(itemId).then(list => { if (live) setStored(list); }).catch(() => { if (live) setStored([]); });
    return () => { live = false; };
  }, [itemId, epoch]);
  const revoke = (list: readonly PhotoSlotDraft[] | null) => list?.forEach(slot => { if (slot.kind === "new") URL.revokeObjectURL(slot.url); });
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  useEffect(() => () => revoke(slotsRef.current), []);
  const begin = useCallback(() => setSlots(stored.map(photo => ({ kind: "stored" as const, photo }))), [stored]);
  const discard = useCallback(() => { revoke(slotsRef.current); setSlots(null); }, []);
  const ids = (slots ?? []).map(slot => slot.kind === "stored" ? slot.photo.id : "new").join(",");
  const changed = slots != null && ids !== stored.map(photo => photo.id).join(",");
  /** Replaces the stored set with the draft in one request; throws on failure and leaves the draft untouched. */
  async function commit(id: number) {
    if (!slots || !changed) return;
    const next = await saveItemPhotos(id, stored.map(photo => photo.id),
      slots.map(slot => slot.kind === "stored" ? { id: slot.photo.id } : { upload: slot.upload }));
    setStored(next);
  }
  return { stored, slots, setSlots, changed, preparing, setPreparing, begin, discard, commit, revoke };
}

/** The large view: header × is the only close; ‹ 1/3 › under the image steps through the photos; 下載 saves the JPEG shown. */
function PhotoDialog({ itemNo, name, views, start, onClose }: { itemNo: string; name: string; views: PhotoView[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(Math.min(start, views.length - 1));
  const view = views[index];
  if (!view) return null;
  const meta = photoMetaText(view, view.createdAt ? formatDate(view.createdAt) + " 上傳：" + view.createdByName : "待儲存");
  return <Dialog open size="large" title={itemNo + "｜" + name} onClose={onClose}
    footer={<><span className="cy-item-photo-meta">{meta}</span>
      <a className="cy-op-button" href={view.url} download={itemNo + (views.length > 1 ? "-" + (index + 1) : "") + ".jpg"}>下載</a></>}>
    <div className="cy-item-photo-large"><img src={view.url} alt={"商品照片 " + (index + 1)} /></div>
    {views.length > 1 ? <div className="cy-item-photo-nav">
      <button type="button" className="cy-op-button compact" aria-label="上一張" disabled={index === 0} onClick={() => setIndex(index - 1)}>‹</button>
      <span className="cy-item-photo-index">{index + 1}/{views.length}</span>
      <button type="button" className="cy-op-button compact" aria-label="下一張" disabled={index === views.length - 1} onClick={() => setIndex(index + 1)}>›</button>
    </div> : null}
  </Dialog>;
}

/** View mode of the 基本資料 cell: one large square (‹ › choose which photo) and the other photos as small squares under it. */
export function ItemPhotoBox({ itemNo, name, views }: { itemNo: string; name: string; views: PhotoView[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [current, setCurrent] = useState(0);
  const at = Math.min(current, Math.max(0, views.length - 1));
  const big = views[at];
  const others = views.map((view, index) => ({ view, index })).filter(entry => entry.index !== at);
  if (!big) return <div className="cy-item-photo-body"><div className="cy-item-photo-box empty" aria-label="尚無商品照片">—</div></div>;
  return <div className="cy-item-photo-body">
    <div className="cy-item-photo-gallery">
      <div className="cy-item-photo-tile large">
        <button type="button" className="cy-item-photo-box" aria-haspopup="dialog" aria-label="檢視商品照片" onClick={() => setOpen(at)}>
          <img src={big.thumbUrl} alt={"商品照片 " + (at + 1)} />
          {views.length > 1 ? <span className="cy-item-photo-count">{at + 1}/{views.length}</span> : null}
        </button>
        {views.length > 1 ? <>
          <button type="button" className="cy-item-photo-step prev" aria-label="上一張" disabled={at === 0} onClick={() => setCurrent(at - 1)}>‹</button>
          <button type="button" className="cy-item-photo-step next" aria-label="下一張" disabled={at === views.length - 1} onClick={() => setCurrent(at + 1)}>›</button>
        </> : null}
      </div>
      {others.length ? <div className="cy-item-photo-small-row">
        {others.map(({ view, index }) => <button key={view.key} type="button" className="cy-item-photo-box small" aria-haspopup="dialog"
          aria-label={"檢視第 " + (index + 1) + " 張照片"} onClick={() => setOpen(index)}><img src={view.thumbUrl} alt={"商品照片 " + (index + 1)} /></button>)}
      </div> : null}
    </div>
    {open != null ? <PhotoDialog itemNo={itemNo} name={name} views={views} start={open} onClose={() => setOpen(null)} /> : null}
  </div>;
}

/** Edit in place: the same one-large-two-small cell. Hover a tile for 刪除這張, click it to replace, drag it onto another to
 * reorder (first = 封面), 設為封面 for keyboard and touch, 上傳 adds several files up to the free slots. Nothing is sent until 儲存. */
export function ItemPhotoEditor({ itemId, slots, busy, onChange, onPreparing, onError }: {
  itemId: number; slots: PhotoSlotDraft[]; busy: boolean; onChange: (next: PhotoSlotDraft[]) => void;
  onPreparing: (preparing: boolean) => void; onError: (message: string) => void;
}) {
  const addInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceAt = useRef(0);
  const [over, setOver] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const views = slotViews(itemId, slots);
  const room = remainingPhotoSlots(slots.length);
  const release = (slot: PhotoSlotDraft | undefined) => { if (slot?.kind === "new") URL.revokeObjectURL(slot.url); };
  const toSlot = async (file: File): Promise<PhotoSlotDraft> => {
    const prepared = await prepareItemPhoto(file);
    return { kind: "new", upload: { full: prepared.full, thumb: prepared.thumb }, url: URL.createObjectURL(prepared.full),
      width: prepared.width, height: prepared.height, bytes: prepared.full.size };
  };
  async function add(files: File[]) {
    const { accepted, notice: note } = takePhotoFiles(files, slots.length);
    setNotice(note);
    if (!accepted.length) return;
    onPreparing(true);
    const next = [...slots];
    try { for (const file of accepted) next.push(await toSlot(file)); }
    catch (error) { onError(error instanceof Error ? error.message : "無法處理圖檔"); }
    finally { onPreparing(false); if (next.length > slots.length) onChange(next); }
  }
  async function replace(file: File | undefined) {
    if (!file) return;
    onPreparing(true);
    try {
      const slot = await toSlot(file);
      const next = [...slots];
      release(next[replaceAt.current]); next[replaceAt.current] = slot;
      setNotice(null); onChange(next);
    } catch (error) { onError(error instanceof Error ? error.message : "無法處理圖檔"); }
    finally { onPreparing(false); }
  }
  const remove = (i: number) => { release(slots[i]); setNotice(null); onChange(slots.filter((_, k) => k !== i)); };
  const makeCover = (i: number) => onChange(movePhoto(slots, i, 0));
  const tile = (view: PhotoView, i: number, size: "large" | "small") => <div key={view.key} className={"cy-item-photo-tile " + size + (dragFrom === i ? " dragging" : "")}
    draggable={!busy} onDragStart={event => { setDragFrom(i); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", String(i)); }}
    onDragEnd={() => setDragFrom(null)} onDragOver={event => { if (dragFrom != null) event.preventDefault(); }}
    onDrop={event => { if (dragFrom == null) return; event.preventDefault(); event.stopPropagation(); onChange(movePhoto(slots, dragFrom, i)); setDragFrom(null); }}>
    <button type="button" className="cy-item-photo-box" aria-label={"更換第 " + (i + 1) + " 張照片"} disabled={busy}
      onClick={() => { replaceAt.current = i; replaceInput.current?.click(); }}>
      <img src={view.thumbUrl} alt={"商品照片 " + (i + 1)} draggable={false} />
      {i === 0 ? <span className="cy-item-photo-cover">封面</span> : null}
    </button>
    <span className="cy-item-photo-del"><IconButton variant="table" tone="danger" icon={Icons.remove} label="刪除這張" disabled={busy} onClick={() => remove(i)} /></span>
    {i > 0 ? <button type="button" className="cy-item-photo-setcover" disabled={busy} onClick={() => makeCover(i)}>設為封面</button> : null}
  </div>;
  return <div className={"cy-item-photo-body edit" + (over ? " over" : "")} aria-label="商品照片"
    onDragOver={event => { if (dragFrom == null) { event.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
    onDrop={event => { setOver(false); if (dragFrom != null) return; event.preventDefault(); void add([...event.dataTransfer.files]); }}>
    <input ref={addInput} type="file" accept="image/*" multiple hidden aria-label="選擇商品照片" onChange={event => {
      const files = [...(event.currentTarget.files ?? [])]; event.currentTarget.value = ""; void add(files);
    }} />
    <input ref={replaceInput} type="file" accept="image/*" hidden aria-label="更換商品照片" onChange={event => {
      const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void replace(file);
    }} />
    <div className="cy-item-photo-gallery">
      {views.length ? tile(views[0], 0, "large") : <div className="cy-item-photo-box empty" aria-label="尚無商品照片">—</div>}
      {views.length > 1 ? <div className="cy-item-photo-small-row">{views.slice(1).map((view, k) => tile(view, k + 1, "small"))}</div> : null}
      <button type="button" className="cy-op-button compact cy-item-photo-upload" disabled={busy || room === 0} onClick={() => addInput.current?.click()}>
        <span aria-hidden="true" className="cy-item-photo-upload-icon">{Icons.camera}</span>上傳{room > 0 ? "（還可 " + room + " 張）" : ""}</button>
      {notice ? <p className="cy-item-photo-notice" role="status">{notice}</p> : null}
    </div>
  </div>;
}
