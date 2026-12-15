import { IconButton } from "../../../ui/actions/IconButton";
import { Icons } from "../../../ui/actions/icons";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { ITEM_PHOTO_MAX, itemPhotoUrl, type ItemPhoto } from "../../../../shared/item-photo";
import { loadItemPhotos, saveItemPhotos, type ItemPhotoUpload } from "../../api/item-photo-client";
import { formatDate } from "../../../ui/foundation/format";
import { Dialog } from "../../../ui/overlays/Dialog";
import { prepareItemPhoto } from "./item-photo-image";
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

const kb = (bytes: number) => Math.max(1, Math.round(bytes / 1024)) + " KB";

/** The large view: header × is the only close; ‹ › step through the photos; 下載 saves the JPEG shown. */
function PhotoDialog({ itemNo, name, views, start, onClose }: { itemNo: string; name: string; views: PhotoView[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(Math.min(start, views.length - 1));
  const view = views[index];
  if (!view) return null;
  const meta = view.width + "×" + view.height + "　" + kb(view.bytes) + "　" +
    (view.createdAt ? formatDate(view.createdAt) + " 上傳：" + view.createdByName : "待儲存");
  return <Dialog open size="large" title={itemNo + "｜" + name} onClose={onClose}
    footer={<><span className="cy-item-photo-meta">{meta}</span>
      <a className="cy-op-button" href={view.url} download={itemNo + (views.length > 1 ? "-" + (index + 1) : "") + ".jpg"}>下載</a></>}>
    <div className="cy-item-photo-large">
      {views.length > 1 ? <button type="button" className="cy-op-button compact" aria-label="上一張" disabled={index === 0} onClick={() => setIndex(index - 1)}>‹</button> : null}
      <img src={view.url} alt={"商品照片 " + (index + 1)} />
      {views.length > 1 ? <button type="button" className="cy-op-button compact" aria-label="下一張" disabled={index === views.length - 1} onClick={() => setIndex(index + 1)}>›</button> : null}
    </div>
    {views.length > 1 ? <p className="cy-item-photo-index">{index + 1}/{views.length}</p> : null}
  </Dialog>;
}

/** The square box of the 基本資料 grid: the cover thumbnail, 1/N when there are several, click for the large view. */
export function ItemPhotoBox({ itemNo, name, views }: { itemNo: string; name: string; views: PhotoView[] }) {
  const [open, setOpen] = useState(false);
  const cover = views[0];
  return <div className="cy-item-photo-body">
    {cover ? <button type="button" className="cy-item-photo-box" aria-haspopup="dialog" aria-label="檢視商品照片" onClick={() => setOpen(true)}>
      <img src={cover.thumbUrl} alt={"商品照片 " + itemNo} />
      {views.length > 1 ? <span className="cy-item-photo-count">1/{views.length}</span> : null}
    </button> : <div className="cy-item-photo-box empty" aria-label="尚無商品照片">—</div>}
    {open ? <PhotoDialog itemNo={itemNo} name={name} views={views} start={0} onClose={() => setOpen(false)} /> : null}
  </div>;
}

/** Edit in place (user 2026-12-15): the same square cell as the view, ‹ › through the photos plus one empty
 * 「＋」 slot while fewer than three; 更換／設為封面／移除 under the box. Nothing is sent until 儲存. */
export function ItemPhotoEditor({ itemId, slots, busy, onChange, onPreparing, onError }: {
  itemId: number; slots: PhotoSlotDraft[]; busy: boolean; onChange: (next: PhotoSlotDraft[]) => void;
  onPreparing: (preparing: boolean) => void; onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [index, setIndex] = useState(0);
  const views = slotViews(itemId, slots);
  const total = Math.min(slots.length + 1, ITEM_PHOTO_MAX);
  const at = Math.min(index, total - 1);
  const view = views[at];
  const release = (slot: PhotoSlotDraft | undefined) => { if (slot?.kind === "new") URL.revokeObjectURL(slot.url); };
  async function pick(file: File | undefined) {
    if (!file) return;
    onPreparing(true);
    try {
      const prepared = await prepareItemPhoto(file);
      const slot: PhotoSlotDraft = { kind: "new", upload: { full: prepared.full, thumb: prepared.thumb }, url: URL.createObjectURL(prepared.full),
        width: prepared.width, height: prepared.height, bytes: prepared.full.size };
      const next = [...slots];
      if (at < next.length) { release(next[at]); next[at] = slot; } else next.push(slot);
      onChange(next.slice(0, ITEM_PHOTO_MAX));
    } catch (error) { onError(error instanceof Error ? error.message : "無法處理圖檔"); }
    finally { onPreparing(false); }
  }
  const choose = () => input.current?.click();
  const remove = () => { release(slots[at]); onChange(slots.filter((_, i) => i !== at)); setIndex(Math.max(0, at - 1)); };
  const makeCover = () => { onChange([slots[at], ...slots.filter((_, i) => i !== at)]); setIndex(0); };
  return <div className="cy-item-photo-body edit" aria-label="商品照片">
    <input ref={input} type="file" accept="image/*" hidden aria-label="選擇商品照片" onChange={event => {
      const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void pick(file);
    }} />
    {view ? <div className="cy-item-photo-box" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); void pick(event.dataTransfer.files[0]); }}>
      <img src={view.thumbUrl} alt={"商品照片 " + (at + 1)} />
      <span className="cy-item-photo-count">{(at === 0 ? "封面" + (slots.length > 1 ? " " : "") : "") + (slots.length > 1 ? at + 1 + "/" + slots.length : "")}</span>
    </div> : <button type="button" className={"cy-item-photo-box drop" + (over ? " over" : "")} disabled={busy} onClick={choose}
      onDragOver={event => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={event => { event.preventDefault(); setOver(false); void pick(event.dataTransfer.files[0]); }}>＋ 上傳照片</button>}
    <div className="cy-item-photo-tools">
      {total > 1 ? <IconButton variant="table" icon={Icons.chevronLeft} label="上一張" disabled={busy || at === 0} onClick={() => setIndex(at - 1)} /> : null}
      {view ? <>
        <IconButton variant="table" icon={Icons.camera} label="更換這張" disabled={busy} onClick={choose} />
        {at > 0 ? <IconButton variant="table" icon={Icons.check} label="設為封面" disabled={busy} onClick={makeCover} /> : null}
        <IconButton variant="table" tone="danger" icon={Icons.remove} label="移除這張" disabled={busy} onClick={remove} />
      </> : null}
      {total > 1 ? <IconButton variant="table" icon={Icons.chevronRight} label="下一張" disabled={busy || at >= total - 1} onClick={() => setIndex(at + 1)} /> : null}
    </div>
  </div>;
}
