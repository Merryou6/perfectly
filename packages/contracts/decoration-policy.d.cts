import type { DecorationDocument, DecorationIssue } from './src/decoration';
export function classicDecoration(): DecorationDocument;
export function decorationIssues(document: unknown): DecorationIssue[];
export function decorationChanges(before: DecorationDocument, after: DecorationDocument): string[];
export const decorationByteLimit: number;
export const decorationRanges: Record<string, [number, number]>;
