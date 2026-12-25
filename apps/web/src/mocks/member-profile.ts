import type { EditMemberProfileInput, OwnMemberProfile, ProfilePinInput, PublicMemberProfile, User } from "@perfectly/contracts";
import { profileImageLimit, profileImageTypes, profileInputError } from "../utils/member-profile";
import type { MockAccount, MockState } from "./fixtures";
import { body, canReadCommunity, isPublicPost, MockError, optionalViewer, positiveInt, sessionAccount, type MockContext, type MockRoute } from "./router";

function profileData(state: MockState, { user, profile }: MockAccount, viewer: User | null = user): PublicMemberProfile {
  const pinned = state.posts.find((post) => post.id === profile?.pinnedPostId && post.author.id === user.id &&
    isPublicPost(state, post) && canReadCommunity(state, post.community.id, viewer));
  return { id: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl,
    avatarFileId: user.avatarFileId, coverUrl: null, coverFileId: profile?.coverFileId, interests: profile?.interests ?? [],
    bio: profile?.bio ?? null, birthday: profile?.birthDate?.slice(5) ?? null, gender: profile?.gender ?? null, pinnedPostId: pinned?.id ?? null };
}

function ownProfileData(state: MockState, account: MockAccount): OwnMemberProfile {
  return { ...profileData(state, account), birthDate: account.profile?.birthDate ?? null };
}

function readImage(form: FormData, name: string) {
  const image = form.get(name);
  if (image === null) return;
  if (!(image instanceof Blob) || !profileImageTypes.includes(image.type) || image.size < 24 || image.size > profileImageLimit) {
    throw new MockError(400, "请选择不超过 5 MiB 的 JPEG、PNG 或 WebP 图片");
  }
  return image;
}

async function saveMemberProfile(context: MockContext) {
  const { state, request, media } = context;
  const { account } = sessionAccount(context);
  const { user } = account;
  const form = request.data;
  if (!(form instanceof FormData)) throw new MockError(400, "个人资料格式无效");
  let input: EditMemberProfileInput;
  try { input = JSON.parse(String(form.get("profile"))); } catch { throw new MockError(400, "个人资料格式无效"); }
  const fields = ["displayName", "bio", "birthDate", "gender", "interests", "removeAvatar", "removeCover"];
  if (!input || Object.keys(input).some((key) => !fields.includes(key)) ||
      typeof input.displayName !== "string" || typeof input.bio !== "string" ||
      (input.birthDate != null && typeof input.birthDate !== "string") || (input.gender != null && typeof input.gender !== "string") ||
      !Array.isArray(input.interests) || input.interests.some((tag) => typeof tag !== "string") ||
      [input.removeAvatar, input.removeCover].some((remove) => remove !== undefined && typeof remove !== "boolean")) {
    throw new MockError(400, "个人资料格式无效");
  }
  const error = profileInputError(input);
  if (error) throw new MockError(400, error);
  const avatar = readImage(form, "avatar");
  const cover = readImage(form, "cover");
  if ((avatar && input.removeAvatar) || (cover && input.removeCover)) throw new MockError(400, "替换和移除图片只能选择一种");
  const staged: number[] = [];
  const stage = async (image: Blob | undefined, name: string) => {
    if (!image) return;
    const id = state.nextId++;
    await media.put(id, image);
    staged.push(id);
    return { purpose: "AVATAR" as const, ownerId: user.id, uploadedAt: Date.now(),
      summary: { id, name, mimeType: image.type, kind: "IMAGE" as const, size: image.size, availability: "AVAILABLE" as const } };
  };
  try {
    const avatarFile = await stage(avatar, "头像");
    const coverFile = await stage(cover, "封面");
    request.signal?.throwIfAborted();
    for (const file of [avatarFile, coverFile]) if (file) (state.files ??= {})[file.summary.id] = file;
    const replaced = [avatar || input.removeAvatar ? user.avatarFileId : undefined,
      cover || input.removeCover ? account.profile?.coverFileId : undefined];
    user.displayName = input.displayName.trim();
    if (avatarFile || input.removeAvatar) {
      user.avatarFileId = avatarFile?.summary.id ?? null;
      user.avatarUrl = null;
    }
    account.profile = { bio: input.bio.trim() || null,
      birthDate: input.birthDate === undefined ? account.profile?.birthDate ?? null : input.birthDate,
      gender: input.gender === undefined ? account.profile?.gender ?? null : input.gender,
      interests: [...new Set(input.interests.map((tag) => tag.trim()).filter(Boolean))], pinnedPostId: account.profile?.pinnedPostId ?? null,
      coverFileId: coverFile?.summary.id ?? (input.removeCover ? null : account.profile?.coverFileId) };
    for (const post of state.posts) if (post.author.id === user.id) {
      post.author = { ...post.author, displayName: user.displayName, avatarUrl: user.avatarUrl, avatarFileId: user.avatarFileId };
    }
    for (const id of replaced) if (id && state.files?.[id]) {
      delete state.files[id];
      void media.remove(id).catch(() => undefined);
    }
    return ownProfileData(state, account);
  } catch (error) {
    await Promise.allSettled(staged.map((id) => media.remove(id)));
    throw error;
  }
}

export const memberProfileRoutes: MockRoute[] = [
  ["GET", /^\/users\/me\/profile$/, (context) => ownProfileData(context.state, sessionAccount(context).account)],
  ["GET", /^\/users\/(\d+)\/profile$/, (context) => {
    const { state, params } = context;
    const id = positiveInt(params[1]);
    const account = state.accounts.find(({ user }) => user.id === id && user.status === "ACTIVE");
    if (!account) throw new MockError(404, "个人主页不存在或不可用");
    return profileData(state, account, optionalViewer(context));
  }],
  ["PATCH", /^\/users\/me\/profile$/, saveMemberProfile],
  ["PATCH", /^\/users\/me\/profile\/pin$/, (context) => {
    const { account } = sessionAccount(context);
    const { postId } = body<ProfilePinInput>(context.request);
    if (postId !== null && !context.state.posts.some((post) => post.id === postId && post.author.id === account.user.id && isPublicPost(context.state, post))) {
      throw new MockError(400, "只能置顶自己已公开的帖子");
    }
    const { interests, bio, birthDate, gender, coverFileId } = ownProfileData(context.state, account);
    account.profile = { interests, bio, birthDate, gender, coverFileId, pinnedPostId: postId };
    return profileData(context.state, account);
  }],
];
