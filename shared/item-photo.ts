/** 商品照片（V0.33.46）：每個商品最多 3 張；第 1 張是 基本資料 的封面。瀏覽器壓縮後才上傳，原圖不上傳。 */
export const ITEM_PHOTO_MAX = 3;
export const ITEM_PHOTO_LONG_SIDE = 1080;
export const ITEM_PHOTO_THUMB_SIDE = 320;
export const ITEM_PHOTO_INPUT_LIMIT = 20 * 1024 * 1024;
export const ITEM_PHOTO_FULL_BYTES = 3 * 1024 * 1024;
export const ITEM_PHOTO_THUMB_BYTES = 400 * 1024;
export const ITEM_PHOTO_QUALITY = 0.85;

export interface ItemPhoto {
  id: string;
  position: number;
  width: number;
  height: number;
  bytes: number;
  createdAt: string;
  createdByName: string;
}

/** One slot of the replacement set: keep a stored photo, or take the next uploaded file part. */
export type ItemPhotoSlot = { id: string } | { upload: string };
export interface ItemPhotoManifest { previous: string[]; slots: ItemPhotoSlot[] }

/** Longest side at most `maxSide`; never enlarged. */
export function fitLongSide(width: number, height: number, maxSide: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) throw new RangeError("invalid image size");
  const ratio = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}
export const photoTargetSize = (width: number, height: number) => fitLongSide(width, height, ITEM_PHOTO_LONG_SIDE);
export const photoThumbSize = (width: number, height: number) => fitLongSide(width, height, ITEM_PHOTO_THUMB_SIDE);

export const itemPhotoKey = (itemId: number, fileId: string, thumb = false) =>
  "items/" + itemId + "/" + fileId + (thumb ? "-thumb" : "") + ".jpg";
export const itemPhotoUrl = (itemId: number, fileId: string, thumb = false) =>
  "/api/business/items/" + itemId + "/photos/" + fileId + (thumb ? "/thumb" : "");
