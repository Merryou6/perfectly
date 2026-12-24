import { NotFoundException } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client";
export async function lockCommunity(tx: Prisma.TransactionClient, id: number) {
  const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM community WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw new NotFoundException("社区不存在");
}
