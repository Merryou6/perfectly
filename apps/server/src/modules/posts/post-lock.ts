import { NotFoundException } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client";

export async function lockPost(tx: Prisma.TransactionClient, id: number) {
  const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM post WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw new NotFoundException("帖子不存在");
}
