import { useCallback, useEffect, useRef, useState } from "react";
import type { ItemPhoto } from "../../../../shared/item-photo";
import { saveItemPhotos, type ItemPhotoUpload } from "../../api/item-photo-client";

export type PhotoSlotDraft =
  | { kind: "stored"; photo: ItemPhoto }
  | { kind: "new"; upload: ItemPhotoUpload; url: string; width: number; height: number; bytes: number };
/** 編輯中的照片；`base` 是開始編輯時的那一份，存檔和它比對，不和後來載入的比。 */
interface PhotoDraft { itemId: number; base: readonly ItemPhoto[]; slots: readonly PhotoSlotDraft[] }

const draftOf = (itemId: number, base: readonly ItemPhoto[]): PhotoDraft => ({ itemId, base, slots: base.map(photo => ({ kind: "stored" as const, photo })) });
const revoke = (slots: readonly PhotoSlotDraft[] | undefined) => slots?.forEach(slot => { if (slot.kind === "new") URL.revokeObjectURL(slot.url); });

/**
 * Stored photos of the open item, plus the edit draft that is committed together with the other fields on 儲存.
 * 照片清單跟商品資料一起來（`photos`）；還沒有清單時沒有草稿，存檔不碰照片（2026-12-29 正式站照片被清掉）。
 */
export function useItemPhotos(itemId: number | null, photos: readonly ItemPhoto[] | null | undefined) {
  const [saved, setSaved] = useState<{ from: readonly ItemPhoto[] | null | undefined; photos: readonly ItemPhoto[] } | null>(null);
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState<PhotoDraft | null>(null);
  const [preparing, setPreparing] = useState(false);
  // 剛存好的照片先用到商品重讀為止。
  const stored = (saved && saved.from === photos ? saved.photos : photos) ?? null;
  useEffect(() => {
    if (editing && !draft && itemId != null && stored) setDraft(draftOf(itemId, stored));
  }, [editing, draft, itemId, stored]);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(() => () => revoke(draftRef.current?.slots), []);
  const begin = useCallback(() => setEditing(true), []);
  const discard = useCallback(() => { revoke(draftRef.current?.slots); setDraft(null); setEditing(false); }, []);
  const setSlots = useCallback((slots: readonly PhotoSlotDraft[]) => setDraft(current => current && { ...current, slots }), []);
  const changed = draft != null && draft.slots.map(slot => slot.kind === "stored" ? slot.photo.id : "new").join(",") !== draft.base.map(photo => photo.id).join(",");
  /** Replaces the photos the edit started from with the draft in one request; throws on failure and leaves the draft untouched. */
  async function commit(id: number) {
    if (!draft || draft.itemId !== id || !changed) return;
    const next = await saveItemPhotos(id, draft.base.map(photo => photo.id),
      draft.slots.map(slot => slot.kind === "stored" ? { id: slot.photo.id } : { upload: slot.upload }));
    revoke(draft.slots);
    // 其他欄位若接著存檔失敗，再按一次不會重傳同一批照片。
    setSaved({ from: photos, photos: next }); setDraft(draftOf(id, next));
  }
  const slots = draft && draft.itemId === itemId ? draft.slots : null;
  return { stored: stored ?? [], slots, setSlots, changed, preparing, setPreparing, begin, discard, commit };
}
