import { BACKUP_REHEARSAL_CONFIRMATION, type BackupCreated, type BackupHistory, type BackupProvider, type RehearsalProgress } from "../../../shared/backups";
import { apiRequest } from "../../api/client";
export function loadBackups(signal?: AbortSignal): Promise<BackupHistory> {
  return apiRequest("/api/admin/backups", { method: "GET", signal });
}
export function createBackup(signal?: AbortSignal): Promise<BackupCreated> {
  return apiRequest("/api/admin/backups", { method: "POST", signal });
}
export function retryBackup(backupId: string, signal?: AbortSignal): Promise<BackupHistory> {
  return apiRequest(`/api/admin/backups/${encodeURIComponent(backupId)}/retry`, { method: "POST", signal });
}
/** The next step of a backup that is still being made. */
export function continueBackup(backupId: string, signal?: AbortSignal): Promise<BackupHistory> {
  return apiRequest(`/api/admin/backups/${encodeURIComponent(backupId)}/continue`, { method: "POST", signal });
}
export function startRehearsal(backupId: string, provider: BackupProvider, signal?: AbortSignal): Promise<RehearsalProgress> {
  return apiRequest(`/api/admin/backups/${encodeURIComponent(backupId)}/rehearse`, { method: "POST", signal,
    json: { selectionConfirmation: backupId, provider, reviewed: true, confirmation: BACKUP_REHEARSAL_CONFIRMATION } });
}
export function stepRehearsal(progress: RehearsalProgress, signal?: AbortSignal): Promise<RehearsalProgress> {
  return apiRequest(`/api/admin/backups/${encodeURIComponent(progress.backupId)}/rehearsal-step`, { method: "POST", signal,
    json: { rehearsalId: progress.rehearsalId } });
}
