import type {
  FileSummary, PostAttachment, PostAttachmentInput, UploadPolicy, UploadPurpose, UploadResult,
} from "@perfectly/contracts";
import type { MockState } from "./fixtures";
import { isPublicComment } from "./comment-visibility";
import { canManage, communityById, inputText, isPublicPost, membershipOf, MockError, paginate, positiveInt, sessionAccount, type MockContext, type MockRoute } from "./router";
import { isReadyAttachment } from "../utils/attachments";
import { wait } from "./wait";
import { videoPoster } from "./video-poster";

export interface MockFile {
  summary: FileSummary;
  purpose: UploadPurpose;
  ownerId: number;
  communityId?: number;
  uploadedAt: number;
  processingError?: string;
  contentError?: number;
  processingMs?: number;
}

export interface MediaScenario {
  availability?: FileSummary["availability"];
  processingError?: string;
  contentError?: 404 | 410;
  processingMs?: number;
}

const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const audioTypes = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"];
const signature = new TextDecoder("ascii");
const policies: Record<UploadPurpose, UploadPolicy> = {
  COMMUNITY_BACKGROUND: { formats: [{ kind: "IMAGE", mimeTypes: imageTypes, maxBytes: 5 * 1024 ** 2 }] },
  AVATAR: { formats: [{ kind: "IMAGE", mimeTypes: imageTypes, maxBytes: 5 * 1024 ** 2 }] },
  COMMENT: { formats: [
    { kind: "IMAGE", mimeTypes: imageTypes, maxBytes: 15 * 1024 ** 2 },
    { kind: "AUDIO", mimeTypes: audioTypes, maxBytes: 20 * 1024 ** 2 },
  ] },
  DRIVE: { formats: [
    { kind: "IMAGE", mimeTypes: imageTypes, maxBytes: 50 * 1024 ** 2 },
    { kind: "VIDEO", mimeTypes: ["video/mp4", "video/webm"], maxBytes: 500 * 1024 ** 2 },
    { kind: "AUDIO", mimeTypes: audioTypes, maxBytes: 50 * 1024 ** 2 },
    { kind: "FILE", mimeTypes: ["application/pdf", "text/plain", "application/zip"], maxBytes: 100 * 1024 ** 2 },
  ] },
  POST: { formats: [
    { kind: "IMAGE", mimeTypes: imageTypes, maxBytes: 15 * 1024 ** 2 },
    { kind: "VIDEO", mimeTypes: ["video/mp4", "video/webm"], maxBytes: 100 * 1024 ** 2 },
    { kind: "AUDIO", mimeTypes: audioTypes, maxBytes: 20 * 1024 ** 2 },
  ] },
  
};

function uploadPurpose(value: unknown): UploadPurpose {
  if (value === "POST" || value === "AVATAR" || value === "COMMENT" || value === "COMMUNITY_BACKGROUND" || value === "DRIVE") return value;
  throw new MockError(400, "上传用途无效");
}

function resolveFile(state: MockState, id: number) {
  const file = state.files?.[id];
  if (!file) throw new MockError(404, "文件不存在");
  return file;
}

function describeFile(file: MockFile): FileSummary {
  if (!file.summary.video) return file.summary;
  const elapsed = Date.now() - file.uploadedAt;
  const duration = file.processingMs ?? 2400;
  if (elapsed < duration / 3) return { ...file.summary, video: { status: "PENDING" } };
  if (elapsed < duration) return { ...file.summary, video: { status: "PROCESSING" } };
  return {
    ...file.summary,
    video: file.processingError
      ? { status: "FAILED", error: file.processingError }
      : { status: "READY", hasPoster: true },
  };
}

function readableFile(context: MockContext) {
  const { state, params } = context;
  const id = positiveInt(params[1]);
  const file = resolveFile(state, id);
  if (file.purpose === "COMMUNITY_BACKGROUND") {
    const community = communityById(state, positiveInt(file.communityId));
    const published = Object.entries(state.pages).some(([key, page]) =>
      key.startsWith(`${community.id}:`) && page.versions[0]?.schema.theme.backgroundFileId === id);
    if (!published && (!context.request.headers.Authorization ||
        !canManage(state, community.id, sessionAccount(context).account.user))) {
      throw new MockError(403, "没有背景文件访问权限");
    }
    return file;
  }
  const published = state.accounts.some(({ user }) => user.avatarFileId === id && user.status === "ACTIVE") ||
    state.posts.some((post) => post.status === "PUBLISHED" &&
      state.communities.some((community) => community.id === post.community.id && community.status === "NORMAL") &&
      post.attachments?.some(({ fileId }) => fileId === id)) ||
    (file.purpose === "COMMENT" && state.comments?.some((comment) =>
      comment.attachments.some(({ fileId }) => fileId === id) && isPublicComment(state, comment) &&
      state.posts.some((post) =>
        post.id === comment.postId && post.community.id === file.communityId && isPublicPost(state, post),
      ),
    )) || (file.purpose === "DRIVE" && file.summary.availability === "AVAILABLE");
  if (!published && !context.request.headers.Authorization) throw new MockError(403, "没有文件访问权限");
  if (!published && sessionAccount(context).account.user.id !== file.ownerId) {
    throw new MockError(403, "没有文件访问权限");
  }
  return file;
}

function knownFileContent({ request, query, media }: MockContext, file: MockFile) {
  return readFileContent(file, query.get("variant"), media, request.signal!);
}

export function moderationFile(context: MockContext, id: number, content = false) {
  const file = resolveFile(context.state, id);
  return content ? knownFileContent(context, file) : describeFile(file);
}

export function avatarFileId(state: MockState, value: unknown, userId: number) {
  const id = positiveInt(value);
  const file = resolveFile(state, id);
  if (file.ownerId !== userId || file.purpose !== "AVATAR") throw new MockError(403, "不能使用此头像文件");
  if (file.summary.availability !== "AVAILABLE") throw new MockError(409, "头像文件不可用");
  return id;
}

export function communityBackgroundId(state: MockState, value: unknown, communityId: number) {
  const id = positiveInt(value);
  const file = resolveFile(state, id);
  if (file.purpose !== "COMMUNITY_BACKGROUND" || file.communityId !== communityId) {
    throw new MockError(403, "不能引用此社区背景");
  }
  if (file.summary.availability !== "AVAILABLE") throw new MockError(422, "背景文件不可用");
  return id;
}

export function describeAttachments(state: MockState, attachments: PostAttachment[] | undefined) {
  return attachments?.map((attachment) => {
    const file = state.files?.[attachment.fileId];
    return file ? { ...attachment, file: describeFile(file) } : attachment;
  });
}

export function readAttachmentInput(
  state: MockState, value: unknown, userId: number, previous: PostAttachment[] = [], commentCommunityId?: number, targetCommunityId?: number,
): PostAttachment[] {
  if (!Array.isArray(value)) throw new MockError(400, "附件格式无效");
  const seen = new Set<number>();
  return value.map((item) => {
    if (!item || typeof item !== "object") throw new MockError(400, "附件格式无效");
    const input = item as PostAttachmentInput;
    if (commentCommunityId !== undefined &&
        (typeof input.fileId !== "number" || Object.keys(input).some((key) => key !== "fileId" && key !== "altText"))) {
      throw new MockError(400, "附件格式无效");
    }
    const id = positiveInt(input.fileId);
    if (seen.has(id)) throw new MockError(400, "不能重复引用附件");
    seen.add(id);
    const file = resolveFile(state, id);
    const retained = previous.some(({ fileId }) => fileId === id);
    const purpose = commentCommunityId === undefined ? "POST" : "COMMENT";
    const driveReference = file.purpose === "DRIVE" && file.communityId === (commentCommunityId ?? targetCommunityId);
    if ((file.purpose !== purpose && !driveReference) || (!retained && file.ownerId !== userId && !driveReference) ||
        (purpose === "COMMENT" && !driveReference && (file.communityId !== commentCommunityId || file.ownerId !== userId))) {
      throw new MockError(403, "不能引用此文件");
    }
    const altText = input.altText === undefined ? undefined : inputText(input.altText, 255, "替代文本");
    const summary = describeFile(file);
    if (purpose === "COMMENT" && !isReadyAttachment(summary)) throw new MockError(409, "评论附件尚未就绪");
    if (!retained && summary.availability !== "AVAILABLE") throw new MockError(409, "附件文件不可用");
    return { fileId: id, altText, file: summary };
  });
}

async function hasFileHeader(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  switch (file.type) {
    case "image/png": return bytes[0] === 137 && signature.decode(bytes.slice(1, 4)) === "PNG";
    case "image/jpeg": return bytes[0] === 255 && bytes[1] === 216;
    case "image/webp": return signature.decode(bytes.slice(0, 4)) === "RIFF" && signature.decode(bytes.slice(8, 12)) === "WEBP";
    case "video/webm": return bytes[0] === 26 && bytes[1] === 69 && bytes[2] === 223 && bytes[3] === 163;
    case "video/mp4": return signature.decode(bytes.slice(4, 8)) === "ftyp";
    case "audio/webm": return bytes[0] === 26 && bytes[1] === 69 && bytes[2] === 223 && bytes[3] === 163;
    case "audio/ogg": return signature.decode(bytes.slice(0, 4)) === "OggS";
    case "audio/wav": return signature.decode(bytes.slice(0, 4)) === "RIFF" && signature.decode(bytes.slice(8, 12)) === "WAVE";
    case "audio/mpeg": return signature.decode(bytes.slice(0, 3)) === "ID3" || (bytes[0] === 255 && (bytes[1] & 224) === 224);
    case "audio/mp4": return signature.decode(bytes.slice(4, 8)) === "ftyp";
    case "text/plain": return bytes.length > 0;
    case "application/pdf": return signature.decode(bytes.slice(0, 4)) === "%PDF";
    case "application/zip": return bytes[0] === 80 && bytes[1] === 75;
    default: return false;
  }
}

export const fileRoutes: MockRoute[] = [
  ["GET", /^\/files\/upload-policy$/, ({ query }) => policies[uploadPurpose(query.get("purpose"))]],
  ["POST", /^\/files$/, async (context): Promise<UploadResult> => {
    const { state, request, media, mediaScenario } = context;
    sessionAccount(context);
    if (!(request.data instanceof FormData)) throw new MockError(400, "上传需要文件表单");
    const purpose = uploadPurpose(request.data.get("purpose"));
    const community = purpose === "COMMENT" || purpose === "COMMUNITY_BACKGROUND" || purpose === "DRIVE"
      ? communityById(state, positiveInt(request.data.get("communityId"))) : undefined;
    const checkBackgroundPermission = () => {
      if (purpose === "COMMUNITY_BACKGROUND" && community &&
          !canManage(state, community.id, sessionAccount(context).account.user)) {
        throw new MockError(403, "没有修改该社区背景的权限");
      }
    };
    if (purpose === "DRIVE" && community && !membershipOf(state, community.id, sessionAccount(context).account.user.id)?.status?.includes("APPROVED") &&
        !canManage(state, community.id, sessionAccount(context).account.user)) {
      throw new MockError(403, "只有社区成员可以上传云盘文件");
    }
    checkBackgroundPermission();
    const file = request.data.get("file");
    if (!(file instanceof File) || !file.size) throw new MockError(400, "请选择非空文件");
    const format = policies[purpose].formats.find(({ mimeTypes }) => mimeTypes.includes(file.type));
    if (!format) throw new MockError(422, "不支持此文件格式");
    if (format.maxBytes !== undefined && file.size > format.maxBytes) throw new MockError(413, "文件超过上传大小限制");
    if (!await hasFileHeader(file)) throw new MockError(422, "文件内容与格式不符或已损坏");

    for (const percent of [20, 55, 85]) {
      request.onProgress?.(percent);
      await wait(120, request.signal);
    }
    const { account } = sessionAccount(context);
    if (community) communityById(state, community.id);
    const id = state.nextId++;
    const summary: FileSummary = {
      id, name: file.name, mimeType: file.type, kind: format.kind, size: file.size,
      availability: mediaScenario?.availability ?? "AVAILABLE",
      ...(format.kind === "VIDEO" ? { video: { status: "PENDING" } } : {}),
    };
    try {
      await media.put(id, file);
    } catch {
      throw new MockError(507, "浏览器无法保存上传文件，请检查可用存储空间后重试");
    }
    try {
      request.signal?.throwIfAborted();
      checkBackgroundPermission();
      (state.files ??= {})[id] = {
        ...mediaScenario, summary, purpose, ownerId: account.user.id, uploadedAt: Date.now(),
        ...(community ? { communityId: community.id } : {}),
      };
      request.onProgress?.(100);
      return { file: summary };
    } catch (error) {
      await media.remove(id);
      throw error;
    }
  }],
  ["GET", /^\/communities\/(\d+)\/files$/, (context) => {
    const community = communityById(context.state, positiveInt(context.params[1]));
    const keyword = context.query.get("keyword")?.trim().toLowerCase();
    const kind = context.query.get("kind");
    const items = Object.values(context.state.files ?? {}).filter((file) => file.purpose === "DRIVE" && file.communityId === community.id &&
      file.summary.availability !== "DELETED" && (!keyword || file.summary.name.toLowerCase().includes(keyword)) && (!kind || file.summary.kind === kind))
      .map((file) => ({ ...file.summary, communityId: community.id, uploadedBy: context.state.accounts.find(({ user }) => user.id === file.ownerId)!.user, uploadedAt: new Date(file.uploadedAt).toISOString(), deletedAt: null }));
    return paginate(items, context.query);
  }],
  ["DELETE", /^\/communities\/(\d+)\/files\/(\d+)$/, (context) => {
    const community = communityById(context.state, positiveInt(context.params[1]));
    const account = sessionAccount(context).account;
    const file = resolveFile(context.state, positiveInt(context.params[2]));
    if (file.purpose !== "DRIVE" || file.communityId !== community.id) throw new MockError(404, "文件不存在");
    if (file.ownerId !== account.user.id && !canManage(context.state, community.id, account.user)) throw new MockError(403, "没有删除云盘文件的权限");
    file.summary = { ...file.summary, availability: "DELETED" };
    return null;
  }],
  ["GET", /^\/files\/(\d+)\/download$/, (context) => {
    const file = readableFile(context);
    if (file.summary.availability !== "AVAILABLE") throw new MockError(410, "文件已不可下载");
    return { url: `/files/${file.summary.id}/content?variant=original`, expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString() };
  }],
  ["GET", /^\/files\/(\d+)$/, (context) => describeFile(readableFile(context))],
  ["GET", /^\/files\/(\d+)\/content$/, (context) => knownFileContent(context, readableFile(context))],
];

async function readFileContent(file: MockFile, variant: string | null, media: MockContext["media"], signal: AbortSignal) {
  if (variant !== "original" && variant !== "poster") throw new MockError(400, "文件读取类型无效");
  if (file.summary.availability === "QUARANTINED") throw new MockError(403, "文件已隔离");
  if (file.summary.availability === "DELETED") throw new MockError(404, "文件已删除");
  if (file.contentError) throw new MockError(file.contentError, "媒体访问已失效");
  const summary = describeFile(file);
  if (summary.video && summary.video.status !== "READY") throw new MockError(409, "视频暂不可播放");
  const bytes = await media.get(summary.id);
  if (!bytes) throw new MockError(404, "文件内容不存在");
  if (variant === "poster") {
    if (!summary.video?.hasPoster || typeof document === "undefined") throw new MockError(404, "没有视频封面");
    try {
      return await videoPoster(bytes, signal);
    } catch {
      throw new MockError(422, "无法读取视频封面");
    }
  }
  return bytes;
}
