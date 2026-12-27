import type { BackupHistory, RehearsalProgress } from "../../../shared/backups";

/**
 * A backup and an isolated restore both run in small steps, so each fits one request however much data there is.
 * These loops ask for the next step until there is none. Every step is safe to ask for again: the server keeps the progress.
 */
export interface StepOptions { signal: AbortSignal; wait?: (milliseconds: number) => Promise<void> }
const pause = (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds));
const RETRIES = 5, IDLE_STEPS = 180, IDLE_WAIT = 5000;

/** The connection, the server's time limit, or a step that kept its progress; not a refusal. */
function temporary(error: unknown): boolean {
  const { status, code } = (error ?? {}) as { status?: number; code?: string };
  return code === "BACKUP_REHEARSAL_STEP_INTERRUPTED" || code === "INVALID_API_RESPONSE" || status === 0 || (typeof status === "number" && status >= 500);
}
async function loop<T>(first: T, step: () => Promise<T>, settled: (value: T) => boolean, mark: (value: T) => string,
  show: (value: T) => void, { signal, wait = pause }: StepOptions): Promise<T> {
  let value = first, failures = 0, idle = 0;
  while (!settled(value)) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    try {
      const next = await step(), moved = mark(next) !== mark(value);
      value = next; failures = 0; idle = moved ? 0 : idle + 1;
      show(value);
    } catch (error) {
      if (signal.aborted || !temporary(error) || ++failures > RETRIES) throw error;
      await wait(IDLE_WAIT); continue;
    }
    // Nothing moved: another page, the nightly run or an interrupted step holds it (up to ten minutes). Ask again more slowly.
    if (idle && !settled(value)) {
      if (idle > IDLE_STEPS) throw new Error("BACKUP_STEP_STALLED");
      await wait(IDLE_WAIT);
    }
  }
  return value;
}
export function finishBackup(history: BackupHistory, backupId: string, step: () => Promise<BackupHistory>,
  show: (history: BackupHistory) => void, options: StepOptions): Promise<BackupHistory> {
  const row = (value: BackupHistory) => value.sets.find(set => set.backupId === backupId);
  return loop(history, step, value => !row(value)?.inProgress, value => JSON.stringify(row(value)?.copies ?? null), show, options);
}
/** Ends when the restore is completed, or paused until `resumeAfter`. */
export function continueRehearsal(progress: RehearsalProgress, step: () => Promise<RehearsalProgress>,
  show: (progress: RehearsalProgress) => void, options: StepOptions): Promise<RehearsalProgress> {
  return loop(progress, step, value => value.phase === "completed" || !!(value.resumeAfter && Date.parse(value.resumeAfter) > Date.now()),
    value => value.phase + value.percent, show, options);
}
