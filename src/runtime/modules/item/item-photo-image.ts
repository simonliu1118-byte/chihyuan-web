import {
  ITEM_PHOTO_INPUT_LIMIT, ITEM_PHOTO_LONG_SIDE, ITEM_PHOTO_MAX, ITEM_PHOTO_QUALITY, ITEM_PHOTO_THUMB_SIDE, fitLongSide,
} from "../../../../shared/item-photo";

export interface PreparedItemPhoto { full: Blob; thumb: Blob; width: number; height: number }

/** Chinese error for a file that cannot be a product photo, or null when it may be decoded. */
export function itemPhotoInputError(file: { type: string; size: number }): string | null {
  if (!file.type.startsWith("image/")) return "請選擇圖片檔（JPG、PNG、WebP 等）";
  if (file.size > ITEM_PHOTO_INPUT_LIMIT) return "原始圖檔不可超過 20 MB";
  return null;
}

async function encode(image: ImageBitmap, side: number): Promise<{ blob: Blob; width: number; height: number }> {
  const size = fitLongSide(image.width, image.height, side);
  const canvas = document.createElement("canvas");
  canvas.width = size.width; canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("無法處理照片");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, size.width, size.height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(result => result ? resolve(result) : reject(new Error("照片轉換失敗")), "image/jpeg", ITEM_PHOTO_QUALITY));
  return { blob, ...size };
}

/** Decode (EXIF orientation applied), then make the 1080px JPEG and the 320px thumbnail. The original is never sent. */
export async function prepareItemPhoto(file: File): Promise<PreparedItemPhoto> {
  const error = itemPhotoInputError(file);
  if (error) throw new Error(error);
  let image: ImageBitmap;
  try { image = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch { throw new Error("無法讀取這張圖片，請改選其他圖檔"); }
  try {
    const full = await encode(image, ITEM_PHOTO_LONG_SIDE);
    const thumb = await encode(image, ITEM_PHOTO_THUMB_SIDE);
    return { full: full.blob, thumb: thumb.blob, width: full.width, height: full.height };
  } finally { image.close(); }
}

/** How many more photos an item may take: 3 with none, 2 with one, 1 with two, 0 when full. */
export const remainingPhotoSlots = (count: number, max = ITEM_PHOTO_MAX): number => Math.max(0, max - Math.max(0, count));

/** Multi-select limit: keep the first N files that still fit, and say so in Chinese when some were left out. */
export function takePhotoFiles<T>(files: readonly T[], count: number, max = ITEM_PHOTO_MAX): { accepted: T[]; notice: string | null } {
  const room = remainingPhotoSlots(count, max);
  const accepted = files.slice(0, room);
  return { accepted, notice: files.length > room ? "最多 " + max + " 張，已加入前 " + accepted.length + " 張" : null };
}

/** Drag a tile onto another: the dragged one takes the target's position, the rest shift. Index 0 is the cover. */
export function movePhoto<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Large-view footer: 「306×171｜7 KB｜2026/12/15 上傳：劉建昌」 (unsaved photos say 待儲存). */
export function photoMetaText(view: { width: number; height: number; bytes: number }, uploaded: string): string {
  return [view.width + "×" + view.height, Math.max(1, Math.round(view.bytes / 1024)) + " KB", uploaded].join("｜");
}
