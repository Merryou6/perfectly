import type { Prisma } from "../../generated/prisma/client";

/**
 * All custom profile value writers lock the approved membership first, under
 * READ COMMITTED. It exists even before a member has saved their first value.
 */
export async function lockApprovedCommunityMember(tx: Prisma.TransactionClient, communityId: number, userId: number) {
  const rows = await tx.$queryRaw<{ id: number }[]>`
    SELECT id FROM community_member
    WHERE community_id = ${communityId} AND user_id = ${userId} AND status = 'APPROVED'
    FOR UPDATE
  `;
  return rows.length > 0;
}
