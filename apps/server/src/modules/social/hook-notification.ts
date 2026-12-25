import type { Prisma } from "../../generated/prisma/client";
export function notifyCommunityMember(tx: Prisma.TransactionClient, userId: number, communityId: number, message: string) {
  return tx.notification.create({ data: { userId, kind: "COMMUNITY_HOOK", message, data: { communityId } } });
}
