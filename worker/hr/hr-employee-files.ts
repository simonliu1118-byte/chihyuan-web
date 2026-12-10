import {HR_PROFILE_FILE_LIMITS, type HrProfileFile, type HrProfileFileKind} from "../../shared/hr-employee-profile";
import {AuditService} from "../audit/audit-service";
import {inspectJpeg, JpegUploadError, putJpegWithRecords} from "../files/jpeg-upload";
import {success} from "../http/response";
import type {HrContext} from "./hr-service";
import {HrValidationError} from "./hr-validation";

interface FileRow { employee_id:number; kind:HrProfileFileKind; file_id:string; file_name:string; created_at:string }
const meta = (row: FileRow): HrProfileFile => ({id:row.file_id,name:row.file_name,uploadedAt:row.created_at});
/** One prefix per employee, so deleting an employee also removes every replaced version (user 2026-12-10). */
export const employeeFilePrefix = (employeeId:number) => "hr-employee/" + employeeId + "/";
const objectKey = (employeeId:number, id:string) => employeeFilePrefix(employeeId) + id + ".jpg";

export async function employeeFiles(db:D1Database,id:number) {
  const rows = (await db.prepare("SELECT employee_id,kind,file_id,file_name,created_at FROM hr_employee_files WHERE employee_id=?").bind(id).all<FileRow>()).results ?? [];
  return Object.fromEntries(rows.map(row=>[row.kind,meta(row)]));
}

async function boundedImage(request:Request, limit:number) {
  const length = Number(request.headers.get("content-length"));
  if (length > limit) throw new HrValidationError("file", "圖片超過大小限制", 413);
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks:Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new HrValidationError("file", "圖片超過大小限制", 413);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk,offset); offset += chunk.length; }
  return output;
}

export async function handleEmployeeFile(request:Request, db:D1Database, bucket:R2Bucket|undefined,
  employeeId:number, path:string, ctx:HrContext):Promise<Response|null> {
  const route = /^files\/(portrait|personnel-form)(?:\/([0-9a-f-]{36}))?$/.exec(path);
  if (!route) return null;
  const kind = route[1] as HrProfileFileKind, requestedId = route[2];
  if (!bucket) throw new HrValidationError("file", "人事附件儲存尚未設定", 503);
  const select = () => db.prepare("SELECT employee_id,kind,file_id,file_name,created_at FROM hr_employee_files WHERE employee_id=? AND kind=?")
    .bind(employeeId,kind).first<FileRow>();
  if (request.method==="GET" && requestedId) {
    const file = await select();
    if (!file || file.file_id !== requestedId) throw new HrValidationError("file","附件不存在",404);
    const blob = await bucket.get(objectKey(employeeId,file.file_id));
    if (!blob) throw new HrValidationError("file","附件不存在",404);
    return new Response(blob.body,{headers:{"content-type":"image/jpeg","cache-control":"private, no-store","x-content-type-options":"nosniff"}});
  }
  if (request.method!=="POST" || requestedId) throw new HrValidationError("file","不支援此操作",405);
  const before = await select();
  const expected = request.headers.get("x-previous-file") ?? "";
  const conflict = () => new HrValidationError("file","附件已被修改，請重新開啟人事資料",409);
  if ((before?.file_id??"") !== expected) throw conflict();
  const employee = await db.prepare("SELECT employee_no FROM hr_employees WHERE id=?").bind(employeeId).first<{employee_no:string}>();
  if (!employee) throw new HrValidationError("id","人事資料不存在",404);
  let name:string;
  try { name=decodeURIComponent(request.headers.get("x-file-name")??"").replace(/[\x00-\x1f\x7f/\\]/g,"").trim().slice(0,120); }
  catch { throw new HrValidationError("file","附件名稱錯誤"); }
  name = (name.replace(/\.[^.]+$/,"") || (kind==="portrait"?"員工相片":"人事資料表"))+".jpg";
  const limits = HR_PROFILE_FILE_LIMITS[kind];
  const bytes = await boundedImage(request, limits.bytes);
  let size:{width:number;height:number};
  try { size = inspectJpeg(bytes, request.headers.get("content-type"), limits.bytes, limits.side); }
  catch (error) { if (error instanceof JpegUploadError) throw new HrValidationError("file", error.message); throw error; }
  // Each attempt gets a server-owned object key; CAS protects the visible pointer and retains the older
  // immutable image for existing backups. The shared JPEG helper rolls back a failed write.
  const objectId = crypto.randomUUID();
  const row:FileRow = {employee_id:employeeId,kind,file_id:objectId,file_name:name,created_at:ctx.now};
  const statements = [
    db.prepare("SELECT CASE WHEN COALESCE((SELECT file_id FROM hr_employee_files WHERE employee_id=? AND kind=?),'')=? THEN 1 ELSE json('') END")
      .bind(employeeId,kind,expected),
    db.prepare(`INSERT INTO hr_employee_files(employee_id,kind,file_id,file_name,created_at,created_by) VALUES(?,?,?,?,?,?)
      ON CONFLICT(employee_id,kind) DO UPDATE SET file_id=excluded.file_id,file_name=excluded.file_name,created_at=excluded.created_at,created_by=excluded.created_by`)
      .bind(employeeId,kind,objectId,name,ctx.now,ctx.actor),
    new AuditService(db).prepareRecord({entityType:"hr_employee",entityKey:employee.employee_no,
      action:"hr_employee.attachment_saved",actorEmployeeId:ctx.actor,requestId:ctx.requestId,after:{kind,...size,bytes:bytes.length,replaced:!!before}}),
  ];
  try { await putJpegWithRecords(bucket,db,objectKey(employeeId,objectId),bytes,statements); }
  catch (error) { if (((await select())?.file_id??"")!==expected) throw conflict(); throw error; }
  return success(meta(row),ctx.requestId);
}

/** Deletes every stored 相片／人事資料表 object of an employee, including versions an upload replaced. */
export async function deleteEmployeeFileObjects(bucket:R2Bucket, employeeId:number) {
  let cursor: string | undefined;
  do {
    const page = await bucket.list({prefix:employeeFilePrefix(employeeId), cursor});
    if (page.objects.length) await bucket.delete(page.objects.map(object=>object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}
