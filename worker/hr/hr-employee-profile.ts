import {emptyHrEmployeeProfile, HR_PROFILE_OPTIONS, isFemaleGender, type HrEmployeeProfile, type SkillGroup} from "../../shared/hr-employee-profile";
import {HrValidationError, object, optional, required} from "./hr-validation";

export function profileOption(value: unknown, field: string, options: readonly string[]) {
  const text = optional(value, field, 40) ?? "";
  if (text && !options.includes(text)) throw new HrValidationError(field, "請選擇有效選項");
  return text;
}

function measurement(value: unknown, field: string, max: number) {
  const text = optional(value, field, 8) ?? "";
  if (text && (!/^\d{1,3}(?:\.\d{1,2})?$/.test(text) || Number(text) <= 0 || Number(text) > max)) {
    throw new HrValidationError(field, "請輸入有效數值，最多兩位小數");
  }
  return text ? String(Number(text)) : "";
}

function selection(value: unknown, field: SkillGroup) {
  if (value == null) return {selected: [], other: ""};
  const input = object(value);
  const options: readonly string[] = HR_PROFILE_OPTIONS[field];
  if (!Array.isArray(input.selected) || input.selected.some(item => !options.includes(item))) {
    throw new HrValidationError(field, "請選擇有效選項");
  }
  const chosen = input.selected;
  const selected = options.filter(option => chosen.includes(option));
  return {selected, other: selected.includes("其他") ? required(input.other, field+"Other", 120) : ""};
}

export function normalizeEmployeeProfile(value: unknown, gender: string): HrEmployeeProfile {
  const input = value == null ? {} : object(value);
  const category = profileOption(input.category, "category", HR_PROFILE_OPTIONS.category);
  const email = optional(input.email, "email", 254) ?? "";
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) throw new HrValidationError("email", "電子信箱格式不正確");
  return {
    marital: profileOption(input.marital, "marital", HR_PROFILE_OPTIONS.marital),
    military: isFemaleGender(gender) ? "" : profileOption(input.military, "military", HR_PROFILE_OPTIONS.military),
    height: measurement(input.height, "height", 300),
    weight: measurement(input.weight, "weight", 999),
    blood: profileOption(input.blood, "blood", HR_PROFILE_OPTIONS.blood),
    category,
    disabilityType: category === "身心障礙" ? required(input.disabilityType, "disabilityType", 120) : "",
    disabilityLevel: category === "身心障礙" ? required(input.disabilityLevel, "disabilityLevel", 120) : "",
    email,
    expertise: optional(input.expertise, "expertise", 500) ?? "",
    certificates: optional(input.certificates, "certificates", 500) ?? "",
    licence: selection(input.licence, "licence"),
    vehicle: selection(input.vehicle, "vehicle"),
    language: selection(input.language, "language"),
  };
}

export function decodeEmployeeProfile(value: unknown): HrEmployeeProfile {
  return typeof value === "string" && value ? {...emptyHrEmployeeProfile(), ...JSON.parse(value)} : emptyHrEmployeeProfile();
}
