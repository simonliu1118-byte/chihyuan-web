import test from "node:test";
import assert from "node:assert/strict";
import { continueRehearsal, finishBackup } from "../src/runtime/modules/backup-steps.ts";

const history = (progress, inProgress = progress < 100) => ({ configured: true, sets: [{ backupId: "a", inProgress, copies: [{ provider: "r2", progress }] }] });
const options = () => { const waits = []; return { waits, signal: new AbortController().signal, wait: async ms => { waits.push(ms); } }; };
const script = steps => async () => { const step = steps.shift(); assert.ok(step, "asked for a step too many"); if (step instanceof Error) throw step; return step; };
const httpError = (status, code) => Object.assign(new Error(code), { status, code });

test("a backup is continued until no copy is waiting, showing every step", async () => {
  const shown = [], o = options();
  const last = await finishBackup(history(10), "a", script([history(40), history(80), history(100)]), value => shown.push(value.sets[0].copies[0].progress), o);
  assert.deepEqual(shown, [40, 80, 100]); assert.equal(last.sets[0].inProgress, false); assert.deepEqual(o.waits, []);
  await finishBackup(history(100), "a", script([]), () => {}, o);
});
test("temporary errors are waited out, refusals are not", async () => {
  const o = options();
  await finishBackup(history(10), "a", script([httpError(0, "NETWORK_ERROR"), httpError(503, "BACKUP_UNAVAILABLE"), history(100)]), () => {}, o);
  assert.equal(o.waits.length, 2);
  await assert.rejects(finishBackup(history(10), "a", script([httpError(403, "ACCESS_DENIED")]), () => {}, options()), { code: "ACCESS_DENIED" });
  await assert.rejects(finishBackup(history(10), "a", script(Array.from({ length: 6 }, () => httpError(503, "X"))), () => {}, options()), { code: "X" });
});
test("while another run holds the backup it asks more slowly, and not forever", async () => {
  const o = options();
  await finishBackup(history(10), "a", script([history(10), history(10), history(100)]), () => {}, o);
  assert.equal(o.waits.length, 2);
  await assert.rejects(finishBackup(history(10), "a", async () => history(10), () => {}, options()), { message: "BACKUP_STEP_STALLED" });
});
test("a restore stops when completed or paused for the day; leaving the page ends the loop", async () => {
  const at = (phase, percent, resumeAfter = null) => ({ phase, percent, resumeAfter });
  assert.equal((await continueRehearsal(at("load", 0), script([httpError(409, "BACKUP_REHEARSAL_STEP_INTERRUPTED"), at("apply", 10), at("completed", 100)]), () => {}, options())).phase, "completed");
  const tomorrow = new Date(Date.now() + 3600000).toISOString();
  assert.equal((await continueRehearsal(at("apply", 0), script([at("apply", 50, tomorrow)]), () => {}, options())).resumeAfter, tomorrow);
  await assert.rejects(continueRehearsal(at("apply", 0), script([httpError(409, "BACKUP_ISOLATED_RECOVERY_FAILED")]), () => {}, options()), { code: "BACKUP_ISOLATED_RECOVERY_FAILED" });
  const controller = new AbortController();
  await assert.rejects(continueRehearsal(at("load", 0), async () => { controller.abort(); return at("load", 5); }, () => {}, { ...options(), signal: controller.signal }), { name: "AbortError" });
});
