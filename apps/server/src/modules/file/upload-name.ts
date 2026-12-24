// Busboy can report the browser's UTF-8 filename bytes as Latin-1.
export function decodeUploadName(input: string): string {
  if (/^[\x00-\xff]+$/.test(input) && /[\x80-\xff]/.test(input)) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(input, "latin1")); }
    catch { /* Keep a genuinely Latin-1 filename. */ }
  }
  return input;
}

export function normalizeUploadName(input: string): string {
  return decodeUploadName(input).normalize("NFC").split(/[\\/]/).pop()?.replace(/[\x00-\x1f\x7f]/g, "") ?? "";
}
