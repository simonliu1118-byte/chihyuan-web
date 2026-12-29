import { AuditService } from "../audit/audit-service";
import { DOCUMENT_KIND_LABELS, DOCUMENT_KIND_LIMIT, DOCUMENT_KIND_NAME_LIMIT, isDocumentKindCode, type DocumentKind, type DocumentKindList, type DocumentKinds } from "../../shared/finance";
import { FinanceError, oneOf, text } from "./input";

/** 財務設定只有一列，每次讀取一列。 */
export async function readDocumentKinds(db: D1Database): Promise<DocumentKinds> {
  const row = await db.prepare("SELECT document_kinds_json,revision FROM finance_settings WHERE id=1").first<{ document_kinds_json: string; revision: number }>();
  // 舊資料裡的結帳單單別不再使用：結帳單改從 ERP 未收款勾（使用者 2026-12-30）。
  return { receipt: row ? (JSON.parse(row.document_kinds_json) as Partial<DocumentKinds>).receipt ?? [] : [], revision: row?.revision ?? 0 };
}

/** 整份取代其中一種單別（新增、修改、排序、停用、刪除都用這支）；已填的單號是文字，不受影響。 */
export async function saveDocumentKinds(db: D1Database, body: Record<string, unknown>, context: { actor: number; now: string; requestId: string }): Promise<DocumentKinds> {
  const list: DocumentKindList = oneOf(body.list, ["receipt"] as const, "單據種類"), old = await readDocumentKinds(db);
  if (body.revision !== old.revision) throw new FinanceError("設定剛被更新過，請重新整理", "VERSION_CONFLICT", 409);
  if (!Array.isArray(body.rows) || body.rows.length > DOCUMENT_KIND_LIMIT) throw new FinanceError(`單別最多 ${DOCUMENT_KIND_LIMIT} 個`);
  const rows = body.rows.map((raw): DocumentKind => {
    const row = (raw ?? {}) as Record<string, unknown>, code = text(row.code, "單別", 10, true).normalize("NFKC").toUpperCase();
    if (!isDocumentKindCode(code)) throw new FinanceError(`單別「${code}」不正確，請填 3～4 碼英數字`);
    return { code, name: text(row.name, "門市／用途", DOCUMENT_KIND_NAME_LIMIT), isActive: row.isActive !== false };
  });
  const twice = rows.find((row, index) => rows.findIndex(other => other.code === row.code) !== index);
  if (twice) throw new FinanceError(`單別「${twice.code}」已經有了`);
  const next = { [list]: rows };
  const shown = (kinds: readonly DocumentKind[]) => kinds.map(kind => kind.code + (kind.name ? " " + kind.name : "") + (kind.isActive ? "" : "（停用）")).join("、");
  const result = await db.batch([
    db.prepare(`INSERT INTO finance_settings(id,document_kinds_json,revision,updated_at,updated_by) VALUES(1,?1,1,?2,?3)
      ON CONFLICT(id) DO UPDATE SET document_kinds_json=?1,revision=revision+1,updated_at=?2,updated_by=?3 WHERE revision=?4`)
      .bind(JSON.stringify(next), context.now, context.actor, old.revision),
    new AuditService(db).prepareRecord({ entityType: "finance_setting", entityKey: DOCUMENT_KIND_LABELS[list] + "單別", action: "finance_setting.updated", actorEmployeeId: context.actor,
      occurredAt: context.now, requestId: context.requestId, before: { documentKinds: shown(old[list]) }, after: { documentKinds: shown(rows) } }, { sql: "changes()=1" }),
  ]);
  if (result[0].meta.changes !== 1) throw new FinanceError("設定剛被更新過，請重新整理", "VERSION_CONFLICT", 409);
  return readDocumentKinds(db);
}
