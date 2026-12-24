import type { EditMemberProfileInput, MemberGender } from "@perfectly/contracts";
import { characterCount } from "./account";

export const profileImageLimit = 5 * 1024 ** 2;
export const profileImageTypes = ["image/jpeg", "image/png", "image/webp"];
export const maxBioLength = 160;
export const maxInterests = 5;
export const maxInterestLength = 16;

export const genderLabels: Record<MemberGender, string> = { FEMALE: "女", MALE: "男", OTHER: "其他" };

export function latestBirthDate() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function validBirthDate(value: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) || value > latestBirthDate()) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function profileFieldError(input: EditMemberProfileInput) {
  if (!input.displayName.trim() || characterCount(input.displayName) > 32) return { field: "displayName", message: "昵称需要 1 到 32 个字符" };
  if (characterCount(input.bio) > maxBioLength) return { field: "bio", message: "个人简介最多 160 字" };
  if (input.interests.length > maxInterests || input.interests.some((tag) => characterCount(tag) > maxInterestLength)) {
    return { field: "interests", message: "最多填写 5 个兴趣，每个最多 16 字" };
  }
  if (input.birthDate != null && !validBirthDate(input.birthDate)) return { field: "birthDate", message: "请输入有效的生日，日期不能晚于今天" };
  if (input.gender != null && !Object.prototype.hasOwnProperty.call(genderLabels, input.gender)) return { field: "gender", message: "请选择有效的性别" };
}

export function profileInputError(input: EditMemberProfileInput) {
  return profileFieldError(input)?.message ?? "";
}

export function profileImageUrl(value?: string | null) {
  const prefix = "/api/v1/users/profile-images/";
  return value?.startsWith(prefix) ? __API_BASE__.replace(/\/$/, "") + value.slice("/api/v1".length) : value;
}
