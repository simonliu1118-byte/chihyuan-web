/**
 * CY Web uses ONE cron trigger (2026-11-03): the Cloudflare Free plan allows 5 per account, shared
 * with the other CY services. Every 5 minutes it checks ERP query timeouts and purges finished
 * results; the daily jobs run on the tick at their UTC time. Taiwan = UTC+8. Adding a daily job adds a field here, never a trigger.
 */
export const CYWEB_CRON = "*/5 * * * *";
export interface CywebCronTasks {
  /** Every tick: ERP queries stuck in the queue or running too long, and finished results to purge. */
  erp: true;
  /** Taiwan 00:00: month rows for 月度待辦 (daily catch-up). */
  storeMonthly: boolean;
  /** Taiwan 00:00, and 00:30 as a second chance: future-dated personnel records reaching their date update hr_employees (人事目前值). */
  hrCurrentValues: boolean;
  /** Taiwan 03:00: the public CY 程式 catalog. */
  programCatalog: boolean;
  /** Taiwan 03:15: ERP queries older than 7 days. */
  erpRetention: boolean;
  /** Taiwan 03:15 (same slot): BOT 巡視成果與場次超過 90 天的清理。 */
  botRetention: boolean;
  /** Taiwan 03:30-05:55, reserving 04:00 for HR. One bounded backup step per tick; a tick with nothing left to do is only a few reads. */
  backup: boolean;
  /** Taiwan 6/20 and 12/20 at 04:00: official payroll, holidays and legal source checks. */
  hrOfficialUpdates: boolean;
}
export function cywebCronTasks(scheduledTime: number): CywebCronTasks {
  if (!Number.isFinite(scheduledTime)) throw new Error("CYWEB_CRON_INVALID_TIME");
  const at = new Date(scheduledTime), h = at.getUTCHours(), m = at.getUTCMinutes();
  const tw = new Date(scheduledTime+8*3600000);
  const hrOfficialUpdates = h===20&&m===0&&tw.getUTCDate()===20&&[5,11].includes(tw.getUTCMonth());
  return { erp: true, hrOfficialUpdates, storeMonthly: h === 16 && m === 0, hrCurrentValues: h === 16 && (m === 0 || m === 30), programCatalog: h === 19 && m === 0,
    erpRetention: h === 19 && m === 15, botRetention: h === 19 && m === 15, backup: m % 5 === 0 && ((h === 19 && m >= 30) || (h === 20 && m > 0) || h === 21) };
}
