import { catalog } from "@perfectly/contracts/hook-catalog";
import type { HookEventType } from "@perfectly/contracts";
import type { AuthUser } from "../auth/current-user.decorator";
import type { Prisma } from "../../generated/prisma/client";
import type { MemberSnapshot } from "../customization/hook-fields";

export type HookEvent = HookEventType;
export const hookEvents = catalog.map(({ event }) => event);
export { catalog };
export interface EventData {
  actor?: Pick<AuthUser, "sub"> & Partial<AuthUser>;
  source?: "ADMIN" | "USER" | "SYSTEM";
  snapshot?: MemberSnapshot;
  post?: { id: number | null; authorId: number; postType: string; title?: string | null; sectionId?: number };
  comment?: { id: number | null; authorId: number; body?: string | null; parentId?: number | null };
  channel?: { id: number; name: string };
  message?: { id: number | null; text: string };
  file?: { id: string; name: string; size: number; mimeType: string; uploaderId: number };
}

export function storedScript(program: Prisma.JsonValue) {
  if (program && typeof program === "object" && !Array.isArray(program) && program.format === "js-v1" && typeof program.script === "string") return program.script;
  return undefined;
}

// Build a fresh projection. ORM objects can include hidden fields and credentials.
export async function projectEvent(tx: Prisma.TransactionClient, communityId: number, data: EventData) {
  const result: Record<string, unknown> = {};
  const author = async (id: number) => ({ id, name: (await tx.user.findUniqueOrThrow({ where: { id }, select: { displayName: true } })).displayName });
  if (data.post) {
    const p = data.post;
    const existing = p.id ? await tx.post.findFirstOrThrow({ where: { id: p.id, communityId }, select: { title: true, sectionId: true, postType: true, authorId: true } }) : p;
    const section = await tx.section.findFirstOrThrow({ where: { id: existing.sectionId, communityId }, select: { id: true, name: true } });
    result.post = { id: p.id, title: existing.title, type: existing.postType, section, author: await author(existing.authorId) };
    result.section = section;
  }
  if (data.comment) {
    const { id, authorId, body, parentId } = data.comment;
    const comment = id ? await tx.comment.findFirstOrThrow({ where: { id, postId: data.post?.id ?? undefined }, select: { parentId: true, body: true } }) : { body, parentId };
    let content = body ?? comment.body ?? "";
    if (id && (data.post?.postType === "POLL" || data.post?.postType === "RATING")) {
      // A pending bundled comment can contain an automatic vote/score summary on its last line.
      const parts = content.split("\n");
      if (/^(?:已选择 |.+ (?:2|4|6|8|10) 分(?:、|$))/.test(parts.at(-1) ?? "")) parts.pop();
      content = parts.join("\n");
    }
    result.comment = { id, author: await author(authorId), parentId: comment.parentId ?? null, content };
  }
  if (data.channel && data.message) {
    result.channel = { id: data.channel.id, name: data.channel.name };
    result.message = { id: data.message.id, text: data.message.text };
  }
  if (data.file) {
    const { id, name, size, mimeType, uploaderId } = data.file;
    result.file = { id, name, size, mimeType, uploaderId };
  }
  return result;
}
