import type { PageResult } from './index';

export type DecorationTemplate = 'classic' | 'tactical' | 'city' | 'film' | 'sakura' | 'reading';
export type DecorationList = 'compact' | 'summary' | 'grid' | 'stream';
export type DecorationDetail = 'modern' | 'classic' | 'article' | 'media';
export type DecorationAccess = 'members' | 'admins';
export type DecorationToken = 'heading' | 'text' | 'muted' | 'link' | 'surface' | 'raised' | 'divider' | 'border' |
  'hover' | 'pressed' | 'focus' | 'selected' | 'selectedText' | 'buttonText' | 'pinned' | 'featured' | 'author' | 'admin' | 'tag';
export interface DecorationTheme {
  mode: 'LIGHT' | 'DARK' | 'SYSTEM'; primary: string; secondary: string; background: string; panel: string; text: string;
  intensity: number; tint: number; navigationTintPercent?: number; light: Partial<Record<DecorationToken,string>>; dark: Partial<Record<DecorationToken,string>>;
  font: 'system' | 'serif' | 'sans'; fontSize: number; weight: number; lineHeight: number;
  density: 'compact' | 'normal' | 'relaxed'; width: number; gap: number; button: 'round' | 'square' | 'pill';
  tag: 'round' | 'square' | 'pill'; radius: number; border: number; shadow: number; opacity: number; glass: number;
}
export type DecorationAssetSource = { builtin: 'map' | 'film' | 'sakura' | 'tactical' | 'paper' | 'classic' | 'lake' | 'tide' | 'dune' | 'ribbon'; fileId?: never } |
  { fileId: string; kind: 'IMAGE' | 'VIDEO'; builtin?: never };
export interface DecorationUpload {
  id: string;
  name: string;
  kind: 'IMAGE' | 'VIDEO';
  status: 'PROCESSING' | 'READY' | 'FAILED';
  error: string | null;
}
export type AssetRef = DecorationAssetSource & {
  alt?: string; fit?: 'cover' | 'contain' | 'original' | 'scale' | 'tile'; x?: number; y?: number;
  offsetX?: number; offsetY?: number; scale?: number; mobile?: DecorationAssetSource | null;
};
export interface DecorationBackground {
  fade?: 'none' | 'top' | 'bottom' | 'sides' | 'radial';
  fill: 'solid' | 'linear' | 'radial'; colors: string[]; angle: number;
  media?: AssetRef | null; poster?: AssetRef | null; scroll: 'fixed' | 'scroll' | 'parallax';
  mask: string; maskOpacity: number; presence: number; blur: number; brightness: number; saturation: number;
  layers: Partial<Record<'left' | 'right' | 'texture' | 'corner' | 'floating' | 'cover',AssetRef>>;
  effect: 'none' | 'snow' | 'sakura' | 'particles' | 'gradient'; speed: number; density: number; strength: number;
}
export type DecorationTarget = { type: 'page'; pageKey: string } | { type: 'section' | 'post' | 'channel' | 'leaderboard'; id: number } |
  { type: 'external'; url: string } | { type: 'drive' | 'discussion' | 'publish' | 'refresh' | 'channels' | 'leaderboards' };
export interface DecorationNav { id: string; title: string; icon?: string; access?: DecorationAccess; hidden?: boolean; target: DecorationTarget }
export interface DecorationFeedOptions {
  sectionId?: number; tagIds?: number[]; sort?: 'newest' | 'oldest' | 'comments'; media?: 'all' | 'image' | 'video' | 'mixed';
  query?: string; limit?: number; paginate?: boolean;
}
export interface DecorationProps {
  'rich-text': { text?: string; description?: boolean; runs?: Array<{text: string; bold?: boolean; italic?: boolean} | {asset: AssetRef}> };
  'image-text': { asset?: AssetRef; text?: string; direction?: 'left' | 'right' | 'top' };
  intro: { text?: string };
  videos: DecorationFeedOptions;
  links: { source?: 'navigation' | 'custom'; links?: DecorationNav[] };
  channel: { label?: string; channelId?: number };
  drive: { label?: string };
  image: { asset?: AssetRef }; button: { label?: string; target?: DecorationTarget }; divider: { thickness?: number };
  carousel: { slides?: AssetRef[]; interval?: number }; cover: { asset?: AssetRef; height?: number; description?: boolean; navigation?: boolean };
  announcements: { limit?: number }; stats: { fields?: ('members' | 'posts' | 'sections')[] }; members: { limit?: number };
  'post-list': DecorationFeedOptions; post: { postId?: number }; gallery: DecorationFeedOptions;
  sections: { targetBlockId?: string }; shortcuts: { source?: 'navigation' | 'custom'; links?: DecorationNav[] };
  leaderboard: { leaderboardId?: number; limit?: number; avatar?: boolean; value?: boolean; podium?: boolean };
  fields: { fieldIds?: number[]; subject?: 'self' | 'member'; userId?: number };
}
export type DecorationBlockType = keyof DecorationProps;
export type DecorationVariant = DecorationList | 'list' | 'single' | 'horizontal' | 'vertical' | 'cover' | 'default';
export type DecorationBlock = { [K in DecorationBlockType]: {
  id: string; type: K; enabled?: boolean; access?: DecorationAccess; title?: string; showTitle?: boolean;
  origin?: { template: DecorationTemplate; id: string }; showBorder?: boolean;
  material?: 'inherit' | 'solid' | 'transparent' | 'glass'; glassOpacity?: number; glassBlur?: number;
  hideWhenEmpty?: boolean; variant?: DecorationVariant;
  props?: DecorationProps[K];
} }[DecorationBlockType];
export interface DecorationMobileOverride { hidden?: boolean; variant?: DecorationVariant; asset?: AssetRef; slides?: AssetRef[] }
export interface DecorationPage {
  pageKey: string; name: string; access?: DecorationAccess; order: string[]; blocks: Record<string, DecorationBlock>;
  colors?: Partial<Pick<DecorationTheme,'background'|'panel'|'text'|'primary'>>;
  background?: AssetRef | null; mobile?: { order?: string[]; overrides?: Record<string, DecorationMobileOverride> };
}
export interface DecorationPostRules { list: DecorationList; detail: DecorationDetail; width?: number; density?: 'compact' | 'normal' | 'relaxed'; mediaHeight?: number; showAuthor?: boolean }
export interface DecorationDocument {
  kind: 'community-decoration'; schemaVersion: 1; algorithmVersion: 1; template: DecorationTemplate;
  theme: DecorationTheme; background: DecorationBackground; homePageKey: string; navigation: DecorationNav[];
  pages: DecorationPage[]; postDefaults: DecorationPostRules; sectionOverrides: Record<string,Partial<DecorationPostRules>>;
}
export interface DecorationIssue { code: string; message: string; path: string; pageKey?: string; blockId?: string }
export interface DecorationAppearance extends Pick<DecorationDocument,'algorithmVersion'|'template'|'theme'|'background'|'postDefaults'|'sectionOverrides'> {
  communityId: number; versionId: number | null; versionNo: number; damaged?: boolean;
}
export interface DecorationView extends DecorationAppearance { homePageKey: string; navigation: DecorationNav[]; page: DecorationPage }
export interface DecorationVersion {
  communityId: number; versionId: number; versionNo: number; createdById: number; createdAt: string; changeSummary: string;
  sourceVersionId: number | null; changes: string[]; model?: string | null;
}
export interface DecorationRelease extends DecorationVersion { document: DecorationDocument; issues: DecorationIssue[] }
export interface DecorationDraftState {
  communityId: number; revision: number; currentVersionId: number | null; baseVersionId: number | null;
  current: DecorationRelease | null; draft: DecorationDocument | null; updatedById: number | null; updatedAt: string | null;
  issues: DecorationIssue[]; changes: string[]; damaged?: boolean; sourceVersionId?: number | null;
}
export interface DecorationRevision { expectedRevision: number; baseVersionId: number | null }
export interface SaveDecoration extends DecorationRevision { document: DecorationDocument; sourceVersionId?: number | null; generationId?: string }
export interface PublishDecoration extends DecorationRevision { operationId: string; changeSummary: string }
export interface RollbackDecoration extends PublishDecoration { targetVersionId: number }
export interface GenerateDecoration extends DecorationRevision { document: DecorationDocument; prompt: string; scope: 'all' | 'theme' | 'order' | 'block'; pageKey?: string; blockId?: string }
export interface DecorationReview {
  pageKey?: string; blockId?: string; changes: string[];
  differences: Array<{ path: string; operation: 'add' | 'remove' | 'change' }>;
  actions: Array<{ path: string; label: string; target: DecorationTarget }>;
}
export interface DecorationCandidate extends DecorationReview { document: DecorationDocument; unsupported: string[]; model: string; generationId: string; scope: GenerateDecoration['scope'] }
export type DecorationResourceKind = 'sections' | 'tags' | 'posts' | 'channels' | 'leaderboards' | 'fields' | 'assets' | 'members';
export interface DecorationResource { id: number | string; name: string; kind?: 'IMAGE' | 'VIDEO' }
export interface DecorationData extends PageResult<Record<string, unknown>> { hidden: boolean }
export interface DecorationPreviewInput { document: DecorationDocument; perspective: 'guest' | 'member'; pageKey?: string; blockId?: string; page?: number; sectionId?: number; postId?: number }
export interface DecorationPreview { view: DecorationView | null; issues: DecorationIssue[]; data?: DecorationData; post?: Record<string,unknown>; community: { id: number; name: string; description: string } }
export interface DecorationAction { versionId: number | null; itemId?: string }
