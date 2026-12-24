// Mock file storage uses numeric keys, while the decoration document stores UUIDs.
export function mockDecorationFileId(id: number | string) {
  return "00000000-0000-4000-8000-" + String(id).padStart(12, "0");
}
