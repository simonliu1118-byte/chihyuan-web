export const HR_OFFICIAL_UPDATE_SCHEDULE="每年 6 月 20 日、12 月 20 日 04:00";
export const HOLIDAY_DATASET="https://data.gov.tw/dataset/14718";
const law=(code:string)=>"https://law.moj.gov.tw/LawClass/LawAll.aspx?PCode="+code;
const mol=(code:string)=>"https://laws.mol.gov.tw/FLAW/FLAWDAT01.aspx?id="+code;
export const HR_LAW_SOURCES=[
 {key:"labor",name:"勞動基準法",url:law("N0030001")},
 {key:"labor-detail",name:"勞動基準法施行細則",url:law("N0030002")},
 {key:"leave",name:"勞工請假規則",url:law("N0030006")},
 {key:"gender",name:"性別平等工作法",url:law("N0030014")},
 {key:"holidays",name:"紀念日及節日實施條例",url:law("D0020095")},
 {key:"minimum",name:"最低工資法",url:law("N0030028")},
 {key:"insurance",name:"勞工保險條例",url:law("N0050001")},
 {key:"employment",name:"就業保險法",url:law("N0050021")},
 {key:"pension",name:"勞工退休金條例",url:law("N0030020")},
 {key:"health",name:"全民健康保險法",url:law("L0060001")},
 {key:"disaster-insurance",name:"勞工職業災害保險及保護法",url:law("N0050031")},
 {key:"withholding",name:"各類所得扣繳率標準",url:law("G0340028")},
 {key:"part-time",name:"僱用部分時間工作勞工應行注意事項",url:mol("FL072875")},
 {key:"disaster",name:"天然災害發生事業單位勞工出勤管理及工資給付要點",url:mol("FL049533")},
] as const;
/** 勞動部行政規則只在 laws.mol.gov.tw；該站拒絕雲端 IP，改由公司電腦（ERP Agent）以 OFFICIAL_DOWNLOAD 代下載（user 2026-12-14 同意此網站）。 */
export const isAgentLawSource=(source:(typeof HR_LAW_SOURCES)[number])=>new URL(source.url).hostname==="laws.mol.gov.tw";
export const HR_DIRECT_LAW_SOURCES=HR_LAW_SOURCES.filter(source=>!isAgentLawSource(source));
export const HR_AGENT_LAW_SOURCES=HR_LAW_SOURCES.filter(isAgentLawSource);
export const LAW_WAITING_TEXT="等待公司電腦下載";
export const LAW_OFFLINE_TEXT="公司電腦未在線，尚未下載";
export const LAW_REJECTED_TEXT="公司電腦程式尚未支援此網站，請更新";
export const LAW_REVIEW_TEXT="待核對";
/** Pre-written when an update is claimed; a finished run clears or replaces it, so seeing it means the run was cut off. */
export const OFFICIAL_UPDATE_INTERRUPTED_TEXT="更新未完成（可能逾時中斷），請按立即更新重試";
/** Pane notice once polling ends and any row has an error. */
export const OFFICIAL_UPDATE_FAILED_NOTICE="更新失敗，請重試";
export const LAW_DOWNLOAD_RUNNING_TEXT="公司電腦下載中";
/** Polling for a queued/running company-PC download stops after this long. */
export const OFFICIAL_DOWNLOAD_POLL_MAX_MS=300000;
/** Latest company-PC download job of a law (status QUEUED/RUNNING/DONE/FAILED/EXPIRED) with its times. */
export type OfficialDownloadProgress={status:string;createdAt:string;startedAt:string|null;completedAt:string|null};
export type OfficialUpdateState={download?:OfficialDownloadProgress|null;key:string;checked_at:string|null;success_at:string|null;error:string;revision:string;review_required:number;source_url:string;/** 1 while a company-PC download job for this law is queued or running. */waiting?:number;/** 1 while this source holds a live update lease (立即更新 running in the background). */running?:number};

/** Poll interval while an official update runs in the background (ms). */
export const OFFICIAL_UPDATE_POLL_MS=4000;
/** One line under the pane title: 「最後更新：…」 plus the schedule. */
export const HR_OFFICIAL_UPDATE_SCHEDULE_HINT=HR_OFFICIAL_UPDATE_SCHEDULE+"（臺灣時間）自動更新";
