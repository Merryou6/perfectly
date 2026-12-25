import type { MatchedModerationRule, ModerationMode, ModerationRule } from "./src/moderation";
export type { MatchedModerationRule, ModerationMode, ModerationPolicyScope, ModerationPreviewInput, ModerationPreviewResult, ModerationRisk, ModerationRule } from "./src/moderation";

export const moderationModes: readonly ModerationMode[];
export const moderationRuleLength: number;
export const moderationRuleLimit: number;
export const moderationSystemPrompt: string;
export function activeModerationRules(rules: readonly ModerationRule[]): MatchedModerationRule[];
export function assembleModerationPrompt(rules: readonly ModerationRule[]): string;
