import { BadRequestException } from "@nestjs/common";

export function pagination(query: { page?: number; pageSize?: number }) {
  const page = query.page ?? 1;
  const pageSize = Math.min(query.pageSize ?? 20, 100);
  return { page, pageSize, skip: (page - 1) * pageSize };
}

export function dateRange(from?: string, to?: string) {
  function parse(value: string, end: boolean) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const date = new Date(value + "T00:00:00.000Z");
      if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) {
        throw new BadRequestException("日期不合法");
      }
      return new Date(+date - 8 * 3600_000 + (end ? 86_400_000 - 1 : 0));
    }
    const date = new Date(value);
    if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(+date)) {
      throw new BadRequestException("日期须为 YYYY-MM-DD 或带时区的 ISO 时间");
    }
    return date;
  }

  const gte = from === undefined ? undefined : parse(from, false);
  const lte = to === undefined ? undefined : parse(to, true);
  if (gte && lte && gte > lte) throw new BadRequestException("起始时间不能晚于结束时间");
  return gte || lte ? { gte, lte } : undefined;
}
