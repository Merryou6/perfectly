import type { Prisma } from "../../generated/prisma/client";

export function publicAuthorPosts(authorId: number): Prisma.PostWhereInput {
  return { authorId, status: "PUBLISHED", author: { status: "ACTIVE" }, community: { status: "NORMAL" } };
}
