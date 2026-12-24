import { classicDecoration } from '@perfectly/contracts/decoration-policy';
const { pages, ...appearance } = classicDecoration();
export const memberView = { ...appearance, communityId: 1, versionId: null, versionNo: 0, page: pages[0], damaged: false };
export const posting = { allowed: true, reason: null, signInRequired: false };
