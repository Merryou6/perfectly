import { BadRequestException } from "@nestjs/common";
import type { Prisma, CustomField } from "../../generated/prisma/client";
import { lockApprovedCommunityMember } from "../../common/permissions/community-member-lock";
import { validateCustomFieldValue } from "./customization.service";
import type { Value } from "../hooks/hook-engine";

export type MemberSnapshot = Awaited<ReturnType<typeof readMemberFields>>;
export async function readMemberFields(tx: Prisma.TransactionClient, communityId: number, userId: number) {
  if (!await lockApprovedCommunityMember(tx, communityId, userId)) throw new BadRequestException("成员已离会");
  const member = await tx.communityMember.findFirstOrThrow({ where: { userId, communityId, status: "APPROVED", user: { status: "ACTIVE" } },
    select: { role: true, user: { select: { displayName: true } } } });
  await tx.$queryRaw`SELECT id FROM custom_field WHERE community_id = ${communityId} ORDER BY id LOCK IN SHARE MODE`;
  const fields = await tx.customField.findMany({ where: { communityId, active: true, OR: [{ public: true }, { hookEditable: true }] },
    include: { values: { where: { userId }, select: { value: true } } } });
  return {
    id: userId, name: member.user.displayName, role: member.role,
    fields: Object.fromEntries(fields.map(f => [f.key, (f.values[0]?.value ?? f.defaultValue ?? null) as Value])),
    defaults: Object.fromEntries(fields.map(f => [f.key, f.defaultValue as Value])),
    writable: new Map<string, CustomField>(fields.filter(f => f.hookEditable).map(f => [f.key, f])),
  };
}
export async function clearMemberFields(tx: Prisma.TransactionClient, communityId: number, userId: number) {
  return tx.customFieldValue.deleteMany({ where: { userId, field: { communityId } } });
}
export async function applyFieldChanges(tx: Prisma.TransactionClient, userId: number, writable: Map<string, CustomField>, changes: Record<string, Value>) {
  for (const [key, value] of Object.entries(changes)) {
    const field = writable.get(key);
    if (!field) throw new BadRequestException("回调未获准修改该字段");
    const fieldId = field.id;
    if (value === null) await tx.customFieldValue.deleteMany({ where: { userId, fieldId } });
    else {
      validateCustomFieldValue(field.kind, field.constraints, value);
      const data = { value, numericValue: typeof value === "number" ? value : null };
      await tx.customFieldValue.upsert({ where: { fieldId_userId: { fieldId, userId } }, create: { fieldId, userId, ...data }, update: data });
    }
  }
}
