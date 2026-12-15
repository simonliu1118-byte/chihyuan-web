import type { ItemPhoto, ItemPhotoSlot } from "../../../shared/item-photo";
import { apiRequest } from "../../api/client";

const base = (itemId: number) => "/api/business/items/" + encodeURIComponent(String(itemId)) + "/photos";

export async function loadItemPhotos(itemId: number): Promise<readonly ItemPhoto[]> {
  return (await apiRequest<{ photos: ItemPhoto[] }>(base(itemId), { method: "GET" })).photos;
}

export type ItemPhotoUpload = { full: Blob; thumb: Blob };
export type ItemPhotoDraftSlot = { id: string } | { upload: ItemPhotoUpload };

/** Replaces the whole set in one request; `previous` is the id list the editor started from (409 when it moved). */
export async function saveItemPhotos(itemId: number, previous: readonly string[], slots: readonly ItemPhotoDraftSlot[]): Promise<readonly ItemPhoto[]> {
  const form = new FormData();
  const manifestSlots: ItemPhotoSlot[] = [];
  slots.forEach(slot => {
    if ("id" in slot) { manifestSlots.push({ id: slot.id }); return; }
    const part = "u" + manifestSlots.length;
    form.append(part, slot.upload.full, part + ".jpg");
    form.append(part + "-thumb", slot.upload.thumb, part + "-thumb.jpg");
    manifestSlots.push({ upload: part });
  });
  form.append("manifest", JSON.stringify({ previous, slots: manifestSlots }));
  return (await apiRequest<{ photos: ItemPhoto[] }>(base(itemId), { method: "PUT", body: form })).photos;
}
