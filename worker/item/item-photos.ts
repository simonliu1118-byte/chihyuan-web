import {AuditService} from "../audit/audit-service";
import {inspectJpeg, JpegUploadError} from "../files/jpeg-upload";
import {failure, success} from "../http/response";
import {
  ITEM_PHOTO_FULL_BYTES, ITEM_PHOTO_LONG_SIDE, ITEM_PHOTO_MAX, ITEM_PHOTO_THUMB_BYTES, ITEM_PHOTO_THUMB_SIDE,
  itemPhotoKey, type ItemPhoto, type ItemPhotoManifest,
} from "../../shared/item-photo";

interface PhotoRow {
  item_id: number; position: number; file_id: string; width: number; height: number; bytes: number;
  thumb_bytes: number; created_at: string; created_by: number; created_by_name: string;
}
export interface ItemPhotoContext { memberId: number; memberName: string; now: string; requestId: string }

const COLUMNS = "item_id,position,file_id,width,height,bytes,thumb_bytes,created_at,created_by,created_by_name";
const view = (row: PhotoRow): ItemPhoto => ({id: row.file_id, position: row.position, width: row.width, height: row.height,
  bytes: row.bytes, createdAt: row.created_at, createdByName: row.created_by_name});
const fail = (message: string, requestId: string, status = 400) => failure({code: "ITEM_PHOTO_INVALID", message}, requestId, status);

export const itemPhotosStatement = (db: D1Database, itemId: number) =>
  db.prepare(`SELECT ${COLUMNS} FROM item_photos WHERE item_id=? ORDER BY position`).bind(itemId);
export const itemPhotoViews = (list: readonly unknown[] | undefined): ItemPhoto[] => ((list ?? []) as PhotoRow[]).map(view);
async function rows(db: D1Database, itemId: number) {
  return (await itemPhotosStatement(db, itemId).all<PhotoRow>()).results ?? [];
}
export async function listItemPhotos(db: D1Database, itemId: number): Promise<ItemPhoto[]> {
  return (await rows(db, itemId)).map(view);
}

/** Best effort: the D1 commit already decided the visible set, so a failed delete only leaves an orphan. */
async function deleteObjects(bucket: R2Bucket, itemId: number, fileIds: string[]) {
  if (!fileIds.length) return;
  try { await bucket.delete(fileIds.flatMap(id => [itemPhotoKey(itemId, id), itemPhotoKey(itemId, id, true)])); } catch { /* orphan only */ }
}

/** Counts for the audit entry: new files fill vacated places first (replaced), the rest are added or removed. */
export function describePhotoChange(previous: string[], slots: ItemPhotoManifest["slots"]) {
  const kept = slots.flatMap(slot => "id" in slot ? [slot.id] : []);
  const uploads = slots.length - kept.length;
  const dropped = previous.filter(id => !kept.includes(id)).length;
  const replaced = Math.min(uploads, dropped);
  const keptInOldOrder = previous.filter(id => kept.includes(id));
  return {added: uploads - replaced, replaced, removed: dropped - replaced,
    reordered: kept.some((id, index) => id !== keptInOldOrder[index]), count: slots.length};
}

/** 商品頁修改紀錄的一句話，例如「移除 2 張，共 0 張」。 */
export function describePhotoAudit(change: Partial<ReturnType<typeof describePhotoChange>>) {
  const parts = [change.added ? `新增 ${change.added} 張` : "", change.replaced ? `更換 ${change.replaced} 張` : "", change.removed ? `移除 ${change.removed} 張` : "", change.reordered ? "調整順序" : ""].filter(Boolean);
  return parts.join("、") + `，共 ${change.count ?? 0} 張`;
}

async function bytesOf(value: unknown, label: string, limit: number, side: number) {
  if (!value || typeof value === "string") throw new JpegUploadError("缺少" + label);
  const file = value as {type: string; arrayBuffer(): Promise<ArrayBuffer>};
  const bytes = new Uint8Array(await file.arrayBuffer());
  return {bytes, size: inspectJpeg(bytes, file.type || "image/jpeg", limit, side)};
}

/**
 * /api/business/items/:id/photos[/...]. The caller has already required ITEMS access; storing or replacing photos
 * is a site-field edit and needs the same access. Bytes are only ever served from here, never from a public URL.
 */
export async function handleItemPhotos(request: Request, db: D1Database, bucket: R2Bucket | undefined,
  itemId: number, path: string, ctx: ItemPhotoContext): Promise<Response | null> {
  const route = /^(?:\/([0-9a-f-]{36})(\/thumb)?)?$/.exec(path);
  if (!route) return null;
  const [, fileId, thumb] = route;
  if (request.method === "GET" && !fileId) return success({photos: await listItemPhotos(db, itemId)}, ctx.requestId);
  if (request.method === "GET") {
    if (!bucket) return fail("商品照片儲存尚未設定", ctx.requestId, 503);
    const row = await db.prepare("SELECT file_id FROM item_photos WHERE item_id=? AND file_id=?").bind(itemId, fileId).first();
    const blob = row ? await bucket.get(itemPhotoKey(itemId, fileId, !!thumb)) : null;
    if (!blob) return fail("照片不存在", ctx.requestId, 404);
    return new Response(blob.body, {headers: {"content-type": "image/jpeg", "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff"}});
  }
  if (request.method !== "PUT" || fileId) return fail("不支援此操作", ctx.requestId, 405);
  if (!bucket) return fail("商品照片儲存尚未設定", ctx.requestId, 503);
  const length = Number(request.headers.get("content-length"));
  if (length > ITEM_PHOTO_MAX * (ITEM_PHOTO_FULL_BYTES + ITEM_PHOTO_THUMB_BYTES) + 65536) return fail("照片超過大小限制", ctx.requestId, 413);

  let form: FormData, manifest: ItemPhotoManifest;
  try {
    form = await request.formData();
    manifest = JSON.parse(String(form.get("manifest") ?? ""));
  } catch { return fail("照片資料格式錯誤", ctx.requestId); }
  const current = await rows(db, itemId);
  const currentIds = current.map(row => row.file_id);
  const previous = Array.isArray(manifest.previous) ? manifest.previous : null;
  const slots = Array.isArray(manifest.slots) ? manifest.slots : null;
  if (!previous || !slots) return fail("照片資料格式錯誤", ctx.requestId);
  if (previous.join(",") !== currentIds.join(",")) return fail("照片已被修改，請重新開啟商品", ctx.requestId, 409);
  if (slots.length > ITEM_PHOTO_MAX) return fail("每個商品最多 " + ITEM_PHOTO_MAX + " 張照片", ctx.requestId);
  const keptIds = new Set<string>(), partNames = new Set<string>();
  for (const slot of slots) {
    if ("id" in slot) {
      if (!currentIds.includes(slot.id) || keptIds.has(slot.id)) return fail("照片資料錯誤", ctx.requestId);
      keptIds.add(slot.id);
    } else if (!/^u[0-9]$/.test(slot.upload ?? "") || partNames.has(slot.upload)) return fail("照片資料錯誤", ctx.requestId);
    else partNames.add(slot.upload);
  }
  const change = describePhotoChange(currentIds, slots);
  if (!change.added && !change.replaced && !change.removed && !change.reordered) return success({photos: current.map(view)}, ctx.requestId);

  const fresh = new Map<string, PhotoRow>(), created: string[] = [];
  const rollback = () => deleteObjects(bucket, itemId, created);
  try {
    for (const part of partNames) {
      const full = await bytesOf(form.get(part), "照片", ITEM_PHOTO_FULL_BYTES, ITEM_PHOTO_LONG_SIDE);
      const small = await bytesOf(form.get(part + "-thumb"), "縮圖", ITEM_PHOTO_THUMB_BYTES, ITEM_PHOTO_THUMB_SIDE);
      const id = crypto.randomUUID();
      created.push(id);
      await bucket.put(itemPhotoKey(itemId, id), full.bytes, {httpMetadata: {contentType: "image/jpeg"}});
      await bucket.put(itemPhotoKey(itemId, id, true), small.bytes, {httpMetadata: {contentType: "image/jpeg"}});
      fresh.set(part, {item_id: itemId, position: 0, file_id: id, width: full.size.width, height: full.size.height,
        bytes: full.bytes.length, thumb_bytes: small.bytes.length, created_at: ctx.now, created_by: ctx.memberId, created_by_name: ctx.memberName});
    }
  } catch (error) {
    await rollback();
    if (error instanceof JpegUploadError) return fail(error.message, ctx.requestId);
    throw error;
  }
  const next = slots.map((slot, index): PhotoRow => ({...("id" in slot ? current.find(row => row.file_id === slot.id)! : fresh.get(slot.upload)!), position: index + 1}));
  const statements = [
    db.prepare("SELECT CASE WHEN COALESCE((SELECT group_concat(file_id,',') FROM (SELECT file_id FROM item_photos WHERE item_id=? ORDER BY position)),'')=? THEN 1 ELSE json('') END")
      .bind(itemId, currentIds.join(",")),
    db.prepare("DELETE FROM item_photos WHERE item_id=?").bind(itemId),
    ...next.map(row => db.prepare(`INSERT INTO item_photos(${COLUMNS}) VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .bind(row.item_id, row.position, row.file_id, row.width, row.height, row.bytes, row.thumb_bytes, row.created_at, row.created_by, row.created_by_name)),
    new AuditService(db).prepareRecord({entityType: "item", entityKey: String(itemId), action: "item.photos_changed",
      actorEmployeeId: ctx.memberId, occurredAt: ctx.now, requestId: ctx.requestId, after: change}),
  ];
  try { await db.batch(statements); }
  catch (error) {
    await rollback();
    if ((await listItemPhotos(db, itemId)).map(photo => photo.id).join(",") !== currentIds.join(",")) return fail("照片已被修改，請重新開啟商品", ctx.requestId, 409);
    throw error;
  }
  await deleteObjects(bucket, itemId, currentIds.filter(id => !keptIds.has(id)));
  return success({photos: next.map(view)}, ctx.requestId);
}
