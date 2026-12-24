import type {
  DecorationUpload, FileSummary, PostAttachment, PostAttachmentInput, UploadPolicy, UploadPurpose, UploadResult,
} from "@perfectly/contracts";
import uploadPolicy from "@perfectly/contracts/upload-policy.json";
import type { MockState } from "./fixtures";
import { isPublicComment } from "./comment-visibility";
import { canEnterChannel, canManage, canReadCommunity, communityById, inputText, isPublicPost, membershipOf, MockError, optionalViewer, paginate, positiveInt, requireCommunityContent, sessionAccount, type MockContext, type MockRoute } from "./router";
import { canSubmitAttachment, isReadyAttachment } from "../utils/attachments";
import { wait } from "./wait";
import { videoPoster } from "../utils/video-poster";
import { evaluateSubmission, recordSubmission } from "./moderation-engine";
import { mockDriveRoutes, driveQuota, mockDriveUsage, reserveMockDriveFile, mockDriveFolder, mockDriveRoot, rejectPendingDriveFiles } from "./drive";
import { mockDecorationFileId } from "./decoration-file-id";

export interface MockFile {
  summary: FileSummary;
  purpose: UploadPurpose | "DECORATION";
  ownerId: number;
  communityId?: number;
  uploadedAt: number;
  processingError?: string;
  contentError?: number;
  processingMs?: number;
  private?: boolean;
  driveParentId?: string;
  driveUpdatedAt?: number;
  driveError?: string;
  decorationUploadId?: string;
}

export interface MediaScenario {
  availability?: FileSummary["availability"];
  processingError?: string;
  contentError?: 404 | 410;
  processingMs?: number;
  private?: boolean;
}

const { maxUploadBytes: MAX_UPLOAD_BYTES } = uploadPolicy;
const driveUsage = mockDriveUsage;
const drivePublic = (file: MockFile) => file.purpose === "DRIVE" && !file.private && file.summary.availability === "AVAILABLE"
  && (!file.summary.reviewStatus || file.summary.reviewStatus === "PUBLISHED");
const downloadTickets = new WeakMap<MockState, Map<string, { id: number; communityId: number; expiry: number }>>();

const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const audioTypes = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-wav", "audio/x-m4a", "application/ogg"];
const audioFormat = { kind: "AUDIO" as const, mimeTypes: audioTypes, maxBytes: MAX_UPLOAD_BYTES };
const videoFormat = { kind: "VIDEO" as const, mimeTypes: ["video/mp4", "video/webm", "video/quicktime", "video/x-m4v"], maxBytes: MAX_UPLOAD_BYTES };
const imageFormat = { kind: "IMAGE" as const, mimeTypes: [...imageTypes, "image/gif"], maxBytes: MAX_UPLOAD_BYTES };
const mediaFormats = [imageFormat, videoFormat, audioFormat];
const signature = new TextDecoder("ascii");
const policies: Record<UploadPurpose, UploadPolicy> = {
  COMMUNITY_BACKGROUND: { formats: [{ kind: "IMAGE", mimeTypes: imageTypes, maxBytes: 5 * 1024 ** 2 }] },
  AVATAR: { formats: [{ kind: "IMAGE", mimeTypes: imageTypes, maxBytes: 5 * 1024 ** 2 }] },
  COMMENT: { formats: [
    imageFormat,
    audioFormat,
  ] },
  CHANNEL: { formats: mediaFormats },
  DRIVE: { formats: mediaFormats, allowOtherFiles: true },
  POST: { formats: mediaFormats },

};

function uploadPurpose(value: unknown): UploadPurpose {
  if (typeof value === "string" && Object.prototype.hasOwnProperty.call(policies, value)) return value as UploadPurpose;
  throw new MockError(400, "上传用途无效");
}

function resolveFile(state: MockState, id: number) {
  const file = state.files?.[id];
  if (!file) throw new MockError(404, "文件不存在");
  return file;
}

function describeFile(file: MockFile): FileSummary {
  const summary = file.purpose === "DRIVE"
    ? { ...file.summary, source: "DRIVE" as const, driveCommunityId: file.communityId } : file.summary;
  if (!summary.video) return summary;
  const elapsed = Date.now() - file.uploadedAt;
  const duration = file.processingMs ?? 2400;
  if (elapsed < duration / 3) return { ...summary, video: { status: "PENDING" } };
  if (elapsed < duration) return { ...summary, video: { status: "PROCESSING" } };
  return {
    ...summary,
    video: file.processingError
      ? { status: "FAILED", error: file.processingError }
      : { status: "READY", hasPoster: true },
  };
}

function readableFile(context: MockContext) {
  const { state, params } = context;
  const id = positiveInt(params[1]);
  const file = resolveFile(state, id);
  if (file.communityId !== undefined && file.purpose !== "COMMUNITY_BACKGROUND") requireCommunityContent(context, file.communityId);
  if (file.purpose === "DRIVE") {
    communityById(state, positiveInt(file.communityId));
    if (file.summary.availability === "DELETED") throw new MockError(404, "云盘文件已删除");
    if (drivePublic(file)) return file;
    const user = context.request.headers.Authorization ? sessionAccount(context).account.user : undefined;
    if (!user || (user.id !== file.ownerId && !canManage(state, file.communityId!, user))) {
      throw new MockError(403, "没有云盘文件访问权限");
    }
    return file;
  }
  if (file.purpose === "CHANNEL") {
    const community = communityById(state, positiveInt(file.communityId));
    const { user } = sessionAccount(context).account;
    if (user.id === file.ownerId || state.channels?.some((channel) => channel.communityId === community.id &&
        canEnterChannel(state, channel, user) && state.channelMessages?.some((message) =>
          message.channelId === channel.id && message.status === "PUBLISHED" &&
          Date.parse(message.createdAt) >= Date.now() - 30 * 24 * 60 * 60 * 1000 &&
          message.attachments.some(({ fileId }) => fileId === id)))) return file;
    throw new MockError(403, "没有频道附件访问权限");
  }
  if (file.purpose === "COMMUNITY_BACKGROUND") {
    const community = communityById(state, positiveInt(file.communityId));
    if (!canManage(state, community.id, sessionAccount(context).account.user)) {
      throw new MockError(403, "没有背景文件访问权限");
    }
    return file;
  }
  const published = state.accounts.some(({ user, profile }) =>
    (user.avatarFileId === id || profile?.coverFileId === id) && user.status === "ACTIVE") ||
    state.posts.some((post) => post.status === "PUBLISHED" &&
      canReadCommunity(state, post.community.id, optionalViewer(context)) &&
      state.communities.some((community) => community.id === post.community.id && community.status === "NORMAL") &&
      post.attachments?.some(({ fileId }) => fileId === id)) ||
    (file.purpose === "COMMENT" && state.comments?.some((comment) =>
      comment.attachments.some(({ fileId }) => fileId === id) && isPublicComment(state, comment) &&
      state.posts.some((post) =>
        post.id === comment.postId && post.community.id === file.communityId && isPublicPost(state, post),
      ),
    ));
  if (!published && !context.request.headers.Authorization) throw new MockError(403, "没有文件访问权限");
  if (!published && sessionAccount(context).account.user.id !== file.ownerId) {
    throw new MockError(403, "没有文件访问权限");
  }
  return file;
}

function reusableDoodles(state: MockState, canRead: (id: number) => boolean) {
  const ids = new Set<number>();
  for (const post of state.posts) {
    if (canRead(post.community.id) && isPublicPost(state, post)) post.attachments?.forEach(({ fileId }) => ids.add(fileId));
  }
  for (const comment of state.comments ?? []) {
    if (isPublicComment(state, comment) && state.posts.some((post) => post.id === comment.postId && canRead(post.community.id) && isPublicPost(state, post))) {
      comment.attachments.forEach(({ fileId }) => ids.add(fileId));
    }
  }
  return [...ids].map((id) => state.files?.[id]?.summary).filter((file): file is FileSummary =>
    file?.availability === "AVAILABLE" && file.doodle?.reusable === true);
}

async function audioDuration(file: File) {
  const audio = new AudioContext();
  try {
    const decoded = await audio.decodeAudioData(await file.arrayBuffer());
    if (!decoded.duration) throw new MockError(422, "音频时长无效");
    return decoded.duration;
  } catch (err) {
    if (err instanceof MockError) throw err;
    throw new MockError(422, "音频无法解码，请检查文件格式");
  } finally {
    await audio.close();
  }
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

export function describeAttachments(state: MockState, attachments: PostAttachment[] | undefined, communityId?: number) {
  return attachments?.map((attachment) => {
    const file = state.files?.[attachment.fileId];
    if (!file) return attachment.file.source === "DRIVE"
      ? { ...attachment, file: { ...attachment.file, availability: "DELETED" as const } } : attachment;
    const summary = describeFile(file);
    const reviewVisible = summary.reviewStatus && summary.reviewStatus !== "PUBLISHED" && !file.private;
    return { ...attachment, file: file.purpose === "DRIVE" && ((!drivePublic(file) && !reviewVisible) || (communityId !== undefined && file.communityId !== communityId))
      ? { ...attachment.file, availability: file.summary.availability === "QUARANTINED" ? "QUARANTINED" as const : "DELETED" as const }
      : summary };
  });
}

export function readAttachmentInput(
  state: MockState, value: unknown, userId: number, scope: { communityId: number; purpose: "POST" | "COMMENT" | "CHANNEL" }, previous: PostAttachment[] = [],
): PostAttachment[] {
  if (!Array.isArray(value)) throw new MockError(400, "附件格式无效");
  const seen = new Set<number>();
  return value.map((item) => {
    if (!item || typeof item !== "object") throw new MockError(400, "附件格式无效");
    const input = item as PostAttachmentInput;
    if (scope.purpose !== "POST" &&
        (typeof input.fileId !== "number" || Object.keys(input).some((key) => key !== "fileId" && key !== "altText"))) {
      throw new MockError(400, "附件格式无效");
    }
    const id = positiveInt(input.fileId);
    if (seen.has(id)) throw new MockError(400, "不能重复引用附件");
    seen.add(id);
    const altText = input.altText === undefined ? undefined : inputText(input.altText, 255, "替代文本");
    const previousReference = previous.find(({ fileId }) => fileId === id);
    if (scope.purpose === "POST" && previousReference?.file.source === "DRIVE") {
      const existing = describeAttachments(state, [previousReference], scope.communityId)![0];
      if (existing.file.availability !== "AVAILABLE") return { ...existing, altText };
    }
    const file = resolveFile(state, id);
    const retained = Boolean(previousReference);
    const driveReference = file.purpose === "DRIVE" && file.communityId === scope.communityId;
    const ownUpload = file.purpose === scope.purpose && (retained || file.ownerId === userId) &&
      (scope.purpose === "POST" || file.communityId === scope.communityId);
    if (!driveReference && !ownUpload) {
      throw new MockError(403, "不能引用此文件");
    }
    const summary = describeFile(file);
    const ownPending = driveReference && file.ownerId === userId && summary.reviewStatus === "PENDING" && canSubmitAttachment(summary);
    if (driveReference && !retained && !ownPending && (!drivePublic(file) || !isReadyAttachment(summary))) throw new MockError(409, "云盘文件已不可引用");
    if (scope.purpose !== "POST" && !retained && !ownPending && !isReadyAttachment(summary)) throw new MockError(409, "附件尚未就绪");
    if (!retained && summary.availability !== "AVAILABLE") throw new MockError(409, "附件文件不可用");
    return { fileId: id, altText, file: summary };
  });
}

async function hasFileHeader(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  switch (file.type) {
    case "image/png": return bytes[0] === 137 && signature.decode(bytes.slice(1, 4)) === "PNG";
    case "image/jpeg": return bytes[0] === 255 && bytes[1] === 216;
    case "image/gif": return /^GIF8[79]a/.test(signature.decode(bytes.slice(0, 6)));
    case "image/webp": return signature.decode(bytes.slice(0, 4)) === "RIFF" && signature.decode(bytes.slice(8, 12)) === "WEBP";
    case "video/webm": return bytes[0] === 26 && bytes[1] === 69 && bytes[2] === 223 && bytes[3] === 163;
    case "video/mp4": case "video/quicktime": case "video/x-m4v": return signature.decode(bytes.slice(4, 8)) === "ftyp";
    case "audio/webm": return bytes[0] === 26 && bytes[1] === 69 && bytes[2] === 223 && bytes[3] === 163;
    case "audio/ogg": case "application/ogg": return signature.decode(bytes.slice(0, 4)) === "OggS";
    case "audio/wav": case "audio/x-wav": return signature.decode(bytes.slice(0, 4)) === "RIFF" && signature.decode(bytes.slice(8, 12)) === "WAVE";
    case "audio/mpeg": return signature.decode(bytes.slice(0, 3)) === "ID3" || (bytes[0] === 255 && (bytes[1] & 224) === 224);
    case "audio/mp4": case "audio/x-m4a": return signature.decode(bytes.slice(4, 8)) === "ftyp";
    default: return false;
  }
}

async function mockUpload(context: MockContext, decorationCommunityId?: number): Promise<UploadResult> {
    const { state, request, media, mediaScenario } = context;
    sessionAccount(context);
    if (!(request.data instanceof FormData)) throw new MockError(400, "上传需要文件表单");
    const purpose = decorationCommunityId === undefined ? uploadPurpose(request.data.get("purpose")) : "DECORATION";
    const community = decorationCommunityId !== undefined ? communityById(state, decorationCommunityId) :
      purpose === "COMMENT" || purpose === "COMMUNITY_BACKGROUND" || purpose === "DRIVE" || purpose === "CHANNEL"
      ? communityById(state, positiveInt(request.data.get("communityId"))) : undefined;
    const folderId = request.data.get("folderId");
    if (folderId && (typeof folderId !== "string" || purpose !== "DRIVE")) throw new MockError(400, "直传附件不能指定云盘目录");
    const checkUploadPermission = () => {
      const { user } = sessionAccount(context).account;
      if (!community) return;
      communityById(state, community.id);
      const manager = canManage(state, community.id, user);
      if ((purpose === "COMMUNITY_BACKGROUND" || purpose === "DECORATION") && !manager) {
        throw new MockError(403, "没有修改该社区背景的权限");
      }
      if (purpose === "DRIVE" && membershipOf(state, community.id, user.id)?.status !== "APPROVED") {
        throw new MockError(403, "只有社区成员可以上传文件");
      }
    };
    checkUploadPermission();
    const file = request.data.get("file");
    if (!(file instanceof File) || !file.size) throw new MockError(400, "请选择非空文件");
    const formats = purpose === "DECORATION" ? [imageFormat, videoFormat] : policies[purpose].formats;
    const format = formats.find(({ mimeTypes }) => mimeTypes.includes(file.type));
    const validMedia = format && await hasFileHeader(file);
    if (!validMedia && purpose !== "DRIVE") throw new MockError(422, format ? "文件内容与格式不符或已损坏" : "不支持此文件格式");
    const maxBytes = format?.maxBytes ?? MAX_UPLOAD_BYTES;
    if (file.size > maxBytes) throw new MockError(413, "文件超过上传大小限制");
    const kind = validMedia ? format.kind : "FILE";
    const uploadId = purpose === "DECORATION" ? request.data.get("uploadId") : null;
    if (typeof uploadId === "string") {
      const existing = Object.values(state.files ?? {}).find(item => item.decorationUploadId === uploadId);
      if (existing) {
        if (existing.communityId !== community?.id || existing.ownerId !== sessionAccount(context).account.user.id) {
          throw new MockError(409, "此上传编号已失效");
        }
        return {file: describeFile(existing)};
      }
    }
    const mimeType = validMedia ? file.type : "application/octet-stream";
    const durationSeconds = kind === "AUDIO" ? await audioDuration(file) : undefined;
    const reusable = request.data.get("doodleReusable");
    const original = request.data.get("originalId");
    if (reusable !== null && (file.type !== "image/png" || !["POST", "COMMENT"].includes(purpose) ||
        (reusable !== "true" && reusable !== "false"))) throw new MockError(400, "涂鸦参数无效");
    const originalId = original === null ? undefined : positiveInt(original);
    const checkOriginal = () => {
      const { user } = sessionAccount(context).account;
      if (originalId && (reusable === null || !reusableDoodles(state, (id) => canReadCommunity(state, id, user)).some(({ id }) => id === originalId))) {
        throw new MockError(403, "原作已不可复用");
      }
    };
    checkOriginal();
    const checkQuota = () => {
      if (purpose === "DRIVE" && community && driveUsage(state, community.id) + file.size > driveQuota) {
        throw new MockError(409, "社区云盘剩余容量不足");
      }
      if (community && purpose === "DRIVE") mockDriveFolder(state, community.id, typeof folderId === "string" ? folderId : undefined);
    };
    checkQuota();

    for (const percent of [20, 55, 85]) {
      request.onProgress?.(percent);
      await wait(120, request.signal);
    }
    const { account } = sessionAccount(context);
    if (community) communityById(state, community.id);
    const id = state.nextId++;
    const summary: FileSummary = {
      id, name: file.name, mimeType, kind, size: file.size,
      availability: mediaScenario?.availability ?? "AVAILABLE",
      ...(durationSeconds === undefined ? {} : { durationSeconds }),
      ...(reusable === null ? {} : { doodle: { reusable: reusable === "true", originalId } }),
      ...(purpose === "DRIVE" && community ? { source: "DRIVE" as const, driveCommunityId: community.id } : {}),
      ...(purpose === "DECORATION" ? { reviewStatus: "PUBLISHED" as const } : {}),
      ...(kind === "VIDEO" ? { video: { status: "PENDING" } } : {}),
    };
    try {
      await media.put(id, file);
    } catch {
      throw new MockError(507, "浏览器无法保存上传文件，请检查可用存储空间后重试");
    }
    try {
      request.signal?.throwIfAborted();
      checkUploadPermission();
      checkQuota();
      checkOriginal();
      if (purpose === "DRIVE" && community) {
        const assessment = evaluateSubmission(state, community.id, file.name + " " + mimeType, false, context.moderationScenario, "CLOUD");
        summary.reviewStatus = recordSubmission(state, "FILE", id, assessment);
        if (summary.reviewStatus === "REJECTED") throw new MockError(422, "文件未通过审核", true);
        summary.name = reserveMockDriveFile(state, community.id, typeof folderId === "string" ? folderId : undefined, file.name);
      }
      (state.files ??= {})[id] = {
        ...mediaScenario, summary, purpose, ownerId: account.user.id, uploadedAt: Date.now(),
        ...(community ? { communityId: community.id } : {}),
        ...(typeof uploadId === "string" ? { decorationUploadId: uploadId } : {}),
        ...(community && purpose === "DRIVE" ? { driveParentId: typeof folderId === "string" ? folderId : mockDriveRoot(community.id).id } : {}),
      };
      if (purpose === "DRIVE" && community && summary.reviewStatus === "PUBLISHED") rejectPendingDriveFiles(state, community.id);
      request.onProgress?.(100);
      return { file: summary };
    } catch (error) {
      await media.remove(id);
      throw error;
    }
}

function decorationUploadResult(file: FileSummary): DecorationUpload {
  if (file.kind !== "IMAGE" && file.kind !== "VIDEO") throw new MockError(422, "装修只支持图片或视频");
  const status = file.availability !== "AVAILABLE" || file.video?.status === "FAILED" ? "FAILED" :
    file.video && file.video.status !== "READY" ? "PROCESSING" : "READY";
  return {id: mockDecorationFileId(file.id), name: file.name, kind: file.kind, status, error: file.video?.error ?? null};
}

export const fileRoutes: MockRoute[] = [
  ...mockDriveRoutes,
  ["GET", /^\/files\/reusable-doodles$/, (context) => {
    const { user } = sessionAccount(context).account;
    return reusableDoodles(context.state, (id) => canReadCommunity(context.state, id, user));
  }],
  ["GET", /^\/files\/upload-policy$/, ({ query }) => policies[uploadPurpose(query.get("purpose"))]],
  ["POST", /^\/files$/, context => mockUpload(context)],
  ["POST", /^\/communities\/(\d+)\/decoration\/assets$/, async context => {
    const {file} = await mockUpload(context, positiveInt(context.params[1]));
    return decorationUploadResult(file);
  }],
  ["GET", /^\/communities\/(\d+)\/decoration\/assets\/00000000-0000-4000-8000-(\d{12})$/, context => {
    const id = positiveInt(context.params[1]);
    if (!canManage(context.state, id, sessionAccount(context).account.user)) throw new MockError(403, "需要社区管理权限");
    const file = resolveFile(context.state, Number(context.params[2]));
    if (file.purpose !== "DECORATION" || file.communityId !== id) throw new MockError(404, "装修素材不存在");
    return decorationUploadResult(describeFile(file));
  }],
  ["GET", /^\/communities\/(\d+)\/files$/, (context) => {
    const community = communityById(context.state, positiveInt(context.params[1]));
    const user = context.request.headers.Authorization ? sessionAccount(context).account.user : undefined;
    const manager = !!user && canManage(context.state, community.id, user);
    const member = !!user && membershipOf(context.state, community.id, user.id)?.status === "APPROVED";
    const keyword = context.query.get("keyword")?.trim().toLowerCase();
    const kind = context.query.get("kind");
    const items = Object.values(context.state.files ?? {}).filter((file) => file.purpose === "DRIVE" && file.communityId === community.id &&
      file.summary.availability !== "DELETED" && (drivePublic(file) || (file.private && (manager || user?.id === file.ownerId))) &&
      (context.query.get("reference") !== "1" || (drivePublic(file) && isReadyAttachment(describeFile(file)))) &&
      (!keyword || file.summary.name.toLowerCase().includes(keyword)) && (!kind || file.summary.kind === kind))
      .sort((a, b) => b.uploadedAt - a.uploadedAt || b.summary.id - a.summary.id)
      .flatMap((file) => {
        const owner = context.state.accounts.find(({ user }) => user.id === file.ownerId)?.user;
        if (!owner) return [];
        const { id, username, displayName, avatarUrl } = owner;
        return [{ ...describeFile(file), communityId: community.id, uploadedBy: { id, username, displayName, avatarUrl },
          uploadedAt: new Date(file.uploadedAt).toISOString(), canRemove: manager || user?.id === id }];
      });
    return { ...paginate(items, context.query), canUpload: manager || member, quota: { usedBytes: driveUsage(context.state, community.id), maxBytes: driveQuota } };
  }],
  ["DELETE", /^\/communities\/(\d+)\/files\/(\d+)$/, (context) => {
    const community = communityById(context.state, positiveInt(context.params[1]));
    requireCommunityContent(context, community.id);
    const account = sessionAccount(context).account;
    const file = resolveFile(context.state, positiveInt(context.params[2]));
    if (file.purpose !== "DRIVE" || file.communityId !== community.id) throw new MockError(404, "文件不存在");
    if (file.ownerId !== account.user.id && !canManage(context.state, community.id, account.user)) throw new MockError(403, "没有删除云盘文件的权限");
    file.summary = { ...file.summary, availability: "DELETED", reviewStatus: "DELETED" };
    return null;
  }],
  ["GET", /^\/files\/(\d+)\/download$/, (context) => {
    const file = readableFile(context);
    if (file.purpose !== "DRIVE" || !isReadyAttachment(describeFile(file))) throw new MockError(410, "文件已不可下载");
    const communityId = positiveInt(context.query.get("communityId"));
    if (communityId !== file.communityId) throw new MockError(404, "文件已移出当前社区");
    const tickets = downloadTickets.get(context.state) ?? new Map();
    downloadTickets.set(context.state, tickets);
    const now = Date.now();
    for (const [key, ticket] of tickets) if (ticket.expiry <= now) tickets.delete(key);
    const key = Array.from(crypto.getRandomValues(new Uint8Array(18)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const expiry = now + 5 * 60 * 1000;
    tickets.set(key, { id: file.summary.id, communityId, expiry });
    return { url: `/files/${file.summary.id}/download-content?ticket=${key}&communityId=${file.communityId}`, expiresAt: new Date(expiry).toISOString() };
  }],
  ["GET", /^\/files\/(\d+)\/download-content$/, (context) => {
    const ticket = downloadTickets.get(context.state)?.get(context.query.get("ticket") ?? "");
    if (!ticket || ticket.id !== positiveInt(context.params[1]) || ticket.expiry <= Date.now()) {
      throw new MockError(410, "下载地址已失效，请重新下载");
    }
    const file = readableFile(context);
    if (!isReadyAttachment(describeFile(file))) throw new MockError(410, "文件已不可下载");
    if (ticket.communityId !== file.communityId || positiveInt(context.query.get("communityId")) !== file.communityId) {
      throw new MockError(404, "文件已移出当前社区");
    }
    return readFileContent(file, "original", context.media, context.request.signal!);
  }],
  ["GET", /^\/files\/(\d+)$/, (context) => describeFile(readableFile(context))],
  ["GET", /^\/files\/(\d+)\/content$/, (context) => {
    const file = readableFile(context);
    if (file.purpose === "DRIVE") {
      if (context.query.get("preview") !== "1" || file.summary.kind === "FILE" || !drivePublic(file)) throw new MockError(403, "请先申请下载地址");
      return readFileContent(file, "original", context.media, context.request.signal!);
    }
    return knownFileContent(context, file);
  }],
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
