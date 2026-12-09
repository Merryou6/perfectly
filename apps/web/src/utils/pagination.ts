import type { PageResult } from "@perfectly/contracts";

export function hasNextPage(result: PageResult<unknown>) {
  return result.items.length > 0 && result.page * result.pageSize < result.total;
}

export function mergePages<T extends { id: number }>(current: T[], incoming: T[]) {
  const items = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) items.set(item.id, item);
  return Array.from(items.values());
}
