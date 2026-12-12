// A synthetic company-PC Agent for OFFICIAL_DOWNLOAD, driven through the real Worker routes.
import { createHash } from "node:crypto";
import { build } from "esbuild";

const compiled = await build({ entryPoints: ["worker/http/erp-item-query-routes.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const { handleErpItemQueryRoute } = await import("data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64"));
const TOKEN = "a".repeat(43);

export const sha256Hex = bytes => createHash("sha256").update(bytes).digest("hex");
export function companyPcAgent(db, sql, { version = "V1.4.6", types = ["OFFICIAL_DOWNLOAD"] } = {}) {
  const env = { DB: db };
  sql.prepare("INSERT OR REPLACE INTO erp_item_agent_credentials(id,token_hash,created_at) VALUES(1,?,?)").run(sha256Hex(TOKEN), new Date().toISOString());
  const call = async (path, body) => {
    const response = await handleErpItemQueryRoute(new Request("https://acceptance.test" + path, {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + TOKEN }, body: JSON.stringify(body),
    }), env, "official-download-synthetic");
    return { status: response.status, body: await response.json() };
  };
  const claim = (queryTypes = types) => call("/api/erp-agent/item-queries/claim", { agentVersion: version, erpState: "NOT_OPEN", queryTypes });
  /** A success body as the Agent sends it for the given raw bytes. */
  const success = (job, bytes, patch = {}) => ({
    outcome: "FOUND", fields: [], warehouses: [], errorCode: null, errorMessage: null, elapsedMs: 800, agentVersion: version, purpose: job.purpose,
    download: { httpStatus: 200, finalUrl: job.url, contentType: "text/csv; charset=utf-8", byteLength: bytes.byteLength, sha256: sha256Hex(bytes), bodyBase64: Buffer.from(bytes).toString("base64"), ...patch },
  });
  const complete = (id, body) => call(`/api/erp-agent/item-queries/${id}/complete`, body);
  /** Claim the pending download and answer it with these bytes. */
  async function download(bytes, patch = {}) {
    // The synthetic sync times are in the past of the wall clock the claim reads.
    sql.prepare("UPDATE erp_item_queries SET expires_at='2999-01-01T00:00:00.000Z' WHERE status='QUEUED'").run();
    const claimed = await claim();
    const job = claimed.body.data.job;
    if (!job) return { claimed };
    return { claimed, job, completed: await complete(job.id, success(job, bytes, patch)) };
  }
  return { claim, complete, success, download };
}
