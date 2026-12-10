export const USERNAME_LIMIT = 32;
export const PASSWORD_LIMIT = 72;
export const DISPLAY_NAME_LIMIT = 32;
export const AVATAR_URL_LIMIT = 255;
export const PASSWORD_HINT = "8–72 个字符，至少包含小写字母、大写字母、数字、特殊符号中的两类";

export function characterCount(value: string) {
  return Array.from(value).length;
}

export function isStrongPassword(value: string) {
  const length = characterCount(value);
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/];
  return length >= 8 && length <= PASSWORD_LIMIT &&
    classes.filter((pattern) => pattern.test(value)).length >= 2;
}

export function isAvatarUrl(value: string) {
  try {
    const url = new URL(value, "https://avatar.invalid");
    return (/^https?:\/\//i.test(value) || /^\/[^/\\]/.test(value)) &&
      (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}
