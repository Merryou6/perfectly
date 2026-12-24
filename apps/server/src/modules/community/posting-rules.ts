import type { Prisma } from "../../generated/prisma/client";

export const postRequiredFields = ["title"];

export function activePostingRules(input: Prisma.JsonValue): Prisma.JsonObject | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  if (typeof input.effectiveAt === "string" && Date.parse(input.effectiveAt) > Date.now()) {
    const previous = input.previous;
    return previous && typeof previous === "object" && !Array.isArray(previous)
      ? { ...previous, requiredFields: postRequiredFields } : null;
  }
  const { previous, ...rules } = input;
  return { ...rules, requiredFields: postRequiredFields };
}
