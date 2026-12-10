export const HR_PROFILE_OPTIONS = {
  marital: ["已婚", "未婚", "其他"],
  military: ["役畢", "待役", "免役"],
  blood: ["A", "B", "AB", "O", "不詳"],
  category: ["一般", "原住民", "外籍人士", "身心障礙"],
  graduation: ["畢業", "肄業"],
  licence: ["機車", "汽車", "其他"],
  vehicle: ["機車", "汽車", "其他"],
  language: ["國語", "台語", "客語", "英語", "日語", "其他"],
} as const;

export type SkillGroup = "licence" | "vehicle" | "language";
export interface ProfileSelection { selected: string[]; other: string }
export interface HrEmployeeProfile {
  marital: string; military: string; height: string; weight: string; blood: string;
  category: string; disabilityType: string; disabilityLevel: string; email: string;
  expertise: string; certificates: string;
  licence: ProfileSelection; vehicle: ProfileSelection; language: ProfileSelection;
}
export function emptyHrEmployeeProfile(): HrEmployeeProfile {
  return {
    marital: "", military: "", height: "", weight: "", blood: "", category: "", disabilityType: "",
    disabilityLevel: "", email: "", expertise: "", certificates: "",
    licence: {selected: [], other: ""}, vehicle: {selected: [], other: ""}, language: {selected: [], other: ""},
  };
}

export function isFemaleGender(value:string|null|undefined):boolean {
  return ["女","女性","f","female"].includes(value?.trim().toLowerCase()??"");
}

export function completedYears(birth: string, today: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || birth.startsWith("0000") || birth > today) return null;
  const parsed = new Date(birth + "T00:00:00Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== birth) return null;
  return Number(today.slice(0,4)) - Number(birth.slice(0,4)) - Number(today.slice(5) < birth.slice(5));
}

export type HrProfileFileKind = "portrait" | "personnel-form";
export interface HrProfileFile { id:string; name:string; uploadedAt:string }
export const HR_PROFILE_FILE_LIMITS = {
  portrait: {bytes: 1_048_576, side: 1200},
  "personnel-form": {bytes: 6_291_456, side: 3800},
} as const;
