import type { DecorationDocument, DecorationIssue, DecorationReview } from './src/decoration';
export function classicDecoration(): DecorationDocument;
export function decorationIssues(document: unknown): DecorationIssue[];
export function decorationChanges(before: DecorationDocument, after: DecorationDocument): string[];
export function decorationUsesAsset(document: unknown, fileId: string, manager?: boolean): boolean;
export const decorationByteLimit: number;
export const decorationRanges: Record<string, [number, number]>;
export function candidateReview(before: DecorationDocument, after: DecorationDocument, pageKey?: string, blockId?: string): DecorationReview;
