import { CommunitySurface } from "@/decoration/CommunitySurface";
import { useCommunityPresence } from "@/services/presence";
import { useEffect, useRef, useState } from "react";
import Taro, { useRouter } from "@tarojs/taro";
import { Input, Text, View } from "@tarojs/components";
import {
  Check,
  LoaderCircle,
  Plus,
  Send,
  ShieldAlert,
  X,
} from "lucide-react";
import { communitiesApi, listAllCommunities, postsApi, postExtensionsApi } from "@/services/api";
import { backOrHome, useSignedInRoute } from "@/services/navigation";
import { DropdownSelect } from "@/components/DropdownSelect";
import { useDraftGuard } from "@/components/useDraftGuard";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { TagChoices } from "@/components/PostTags";
import { SessionState } from "@/components/SessionState";
import { isSpecialType, specialPosts, specialTypes } from "@/components/special-posts/registry";
import type { SpecialDraft } from "@/components/special-posts/DraftFields";
import "@/components/special-posts/special-posts.css";
import { AttachmentEditor } from "@/components/media/AttachmentEditor";
import { useUploads } from "@/components/media/useUploads";
import { uploadsAvailable } from "@/services/media";
import { driveAvailable } from "@/services/drive";
import { useAuthStore } from "@/store/auth";
import { communityPosting } from "@/utils/community-posting";
import { ApiError } from "@/services/transport";
import { postRestriction } from "@/utils/posts";
import type { Post, PostTag, PostTagOptions, SpecialPostType } from "@perfectly/contracts";
import { LiveAttachmentEditor, useLivePostMedia } from "@/components/media/LivePostMedia";
import type {
  CommunityDetail,
  CommunitySummary,
} from "@/types";
import "./index.css";

export default function PublishPage() {
  const router = useRouter();
  const signedIn = useSignedInRoute("/pages/publish/index", router.params);
  const token = useAuthStore((state) => state.token);
  return signedIn ? <PublishEditor key={`${token}:${router.params.id ?? ""}:${router.params.communityId ?? ""}:${router.params.sectionId ?? ""}`} router={router} /> : <SessionState allowSwitch />;
}

function PublishEditor({ router }: { router: ReturnType<typeof useRouter> }) {
  const editingId = Number(router.params.id || 0);
  const isEditing = router.params.id !== undefined;
  const { token, user } = useAuthStore();
  const [communities, setCommunities] = useState<CommunitySummary[]>([]);
  const [community, setCommunity] = useState<CommunityDetail | null>(null);
  useCommunityPresence(community?.canReadContent ? community.id : undefined);
  const [communityId, setCommunityId] = useState(Number(router.params.communityId || 0));
  const [sectionId, setSectionId] = useState(Number(router.params.sectionId || 0));
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [postType, setPostType] = useState<"NORMAL" | SpecialPostType>("NORMAL");
  const [editingType, setEditingType] = useState("NORMAL");
  const [typeDrafts, setTypeDrafts] = useState<Partial<Record<SpecialPostType, SpecialDraft>>>({});
  const [canPost, setCanPost] = useState(false);
  const [permissionError, setPermissionError] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  type ErrorField = "title" | "body" | "special" | "general";
  const [error, setFeedback] = useState<{ field: ErrorField; message: string }>();
  const setError = (message: string, field: ErrorField = "general") => setFeedback(message ? { field, message } : undefined);
  const [loadError, setLoadError] = useState("");
  const [tagOptions, setTagOptions] = useState<PostTagOptions | null>(null);
  const [originalTags, setOriginalTags] = useState<PostTag[]>([]);
  const [tagIds, setTagIds] = useState<number[]>([]);
  const [addingTag, setAddingTag] = useState(false);
  const [customTagName, setCustomTagName] = useState("");
  const [creatingTag, setCreatingTag] = useState(false);
  const [tagFeedback, setTagFeedback] = useState("");
  const customTagInputRef = useRef<HTMLInputElement>(null);
  const uploads = useUploads("POST");
  const liveMedia = useLivePostMedia(communityId);
  const submittingRef = useRef(false);
  const loadVersion = useRef(0);
  const original = useRef<Post>();
  const errorRef = useRef<HTMLParagraphElement>(null);
  const was = original.current;
  const dirty = title !== (was?.title ?? "") || body !== (was?.body ?? "") ||
    tagIds.join() !== originalTags.map((tag) => tag.id).join() ||
    specialTypes.some((type) => typeDrafts[type] && JSON.stringify(typeDrafts[type]) !== JSON.stringify(specialPosts[type].empty())) ||
    uploads.items.length !== (was?.attachments?.length ?? 0) || uploads.items.some(({ file, altText }, i) =>
      file?.id !== was?.attachments?.[i]?.fileId || altText !== (was?.attachments?.[i]?.altText ?? "")) ||
    Boolean(liveMedia.phase) || liveMedia.files.map((file) => file.id).join() !== (was?.liveAttachments ?? []).map((file) => file.id).join();
  const leave = useDraftGuard(dirty && !submitting, "帖子");

  useEffect(() => {
    if (!error || !errorRef.current) return;
    errorRef.current.focus({ preventScroll: true });
    errorRef.current.scrollIntoView({ block: "center" });
  }, [error]);
  useEffect(() => {
    if (!addingTag || !customTagInputRef.current) return;
    customTagInputRef.current.focus();
    customTagInputRef.current.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [addingTag]);
  const feedback = error ? <p className="form-error publish-error" tabIndex={-1} ref={errorRef} role="alert">{error.message}</p> : null;

  useEffect(() => {
    void initialize();
    return () => { loadVersion.current += 1; };
  }, [token, editingId, router.params.communityId, router.params.sectionId]);

  const initialize = async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    setCanPost(false);
    setPermissionError("");
    setError("");
    setLoadError("");
    try {
      if (isEditing) {
        if (!Number.isSafeInteger(editingId) || editingId < 1) {
          setLoadError("帖子不存在。");
          return;
        }
        const post = await postExtensionsApi.ownDetail(editingId);
        if (version !== loadVersion.current) return;
        const restriction = postRestriction(post);
        if (post.author.id !== user?.id || restriction) {
          setLoadError(restriction || "只能编辑自己发布的帖子。");
          return;
        }
        await loadCommunity(post.community.id, post.section.id, version, true);
        if (version !== loadVersion.current) return;
        original.current = post;
        setTitle(post.title || "");
        setBody(post.body);
        setEditingType(post.postType);
        setOriginalTags(post.tags ?? []);
        setTagIds(post.tags?.map(({ id }) => id) ?? []);
        if (uploadsAvailable) uploads.initialize(post.attachments);
        else liveMedia.setFiles(post.liveAttachments ?? []);
      } else {
        const requestedCommunity = Number(router.params.communityId ?? 0);
        if (router.params.communityId !== undefined && (!Number.isSafeInteger(requestedCommunity) || requestedCommunity < 1)) {
          setLoadError("社区不存在或已停用。");
          return;
        }
        const items = await listAllCommunities();
        if (version !== loadVersion.current) return;
        setCommunities(items);
        const targetId = requestedCommunity || items[0]?.id;
        if (targetId) {
          await loadCommunity(targetId, Number(router.params.sectionId || 0), version);
        } else {
          setLoadError("目前没有可发帖的社区。");
        }
      }
    } catch (err) {
      if (version === loadVersion.current) setLoadError(err instanceof Error ? err.message : "发帖页面加载失败");
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  };

  const loadCommunity = async (
    nextCommunityId: number,
    preferredSectionId: number,
    version: number,
    editing = false,
  ) => {
    const [detail, tags] = await Promise.all([
      communitiesApi.get(nextCommunityId),
      postExtensionsApi.tags(nextCommunityId),
    ]);
    const selectedSection = detail.sections.find((section) => section.id === preferredSectionId);
    const nextSectionId = preferredSectionId ? selectedSection?.id ?? 0 : detail.sections[0]?.id ?? 0;
    if (version !== loadVersion.current || token !== useAuthStore.getState().token) return;
    let allowed = false;
    let permissionMessage = "";
    try {
      const viewer = await communitiesApi.viewer(nextCommunityId);
      const posting = communityPosting(user, detail, viewer);
      allowed = posting.allowed;
      if (!allowed) permissionMessage = posting.reason || "此社区暂不可发帖";
    } catch (err) {
      permissionMessage = err instanceof Error ? err.message : "暂时无法确认发帖权限";
    }

    if (version !== loadVersion.current || token !== useAuthStore.getState().token) return;
    setCommunity(detail);
    setCommunities((current) => current.some(({ id }) => id === detail.id) ? current : [...current, detail]);
    setCommunityId(detail.id);
    setSectionId(nextSectionId);
    setCanPost(allowed);
    setPermissionError(permissionMessage);
    setTagOptions(tags);
    setAddingTag(false);
    setCustomTagName("");
    setTagFeedback("");
    if (!nextSectionId) {
      setError(editing ? "原帖分区已不存在或停用，无法编辑。" :
        preferredSectionId ? "分区不存在或已停用，请选择可用分区。" : "这个社区还没有可用分区。");
    }
  };

  const changeCommunity = async (nextId: number) => {
    if (isEditing || submittingRef.current || liveMedia.phase || nextId === communityId) return;
    const version = ++loadVersion.current;
    setLoading(true);
    setError("");
    try {
      await loadCommunity(nextId, 0, version);
      if (version === loadVersion.current) {
        setTagIds([]);
        uploads.clearDriveReferences();
        liveMedia.clear();
      }
    } catch (err) {
      if (version === loadVersion.current) setError(err instanceof Error ? err.message : "社区切换失败");
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  };

  const retryPermissions = async () => {
    if (!communityId || loading || submittingRef.current) return;
    const version = ++loadVersion.current;
    setLoading(true);
    try {
      await loadCommunity(communityId, sectionId, version, isEditing);
    } catch (err) {
      if (version === loadVersion.current) setPermissionError(err instanceof Error ? err.message : "暂时无法确认发帖权限");
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  };

  const activeSection = community?.sections.find(({ id }) => id === sectionId);

  const submitCustomTag = async () => {
    if (!tagOptions || !communityId || creatingTag || submitting || !canPost) return;
    const normalized = customTagName.replace(/[\r\n\t]+/g, " ").trim();
    if (!normalized) {
      setTagFeedback("请输入标签名称");
      customTagInputRef.current?.focus();
      return;
    }
    if (normalized.length > 40) {
      setTagFeedback("标签名称不能超过 40 个字符");
      return;
    }
    const localMatch = tagOptions.items.find((item) => item.name.toLowerCase() === normalized.toLowerCase());
    if (localMatch) {
      if (tagIds.includes(localMatch.id)) {
        setTagFeedback("该标签已选中");
        return;
      }
      if (tagIds.length >= tagOptions.maxTagsPerPost) {
        setTagFeedback(`最多选择 ${tagOptions.maxTagsPerPost} 个标签`);
        return;
      }
      setTagIds((current) => [...current, localMatch.id]);
      setCustomTagName("");
      setTagFeedback("");
      setAddingTag(false);
      return;
    }
    if (tagIds.length >= tagOptions.maxTagsPerPost) {
      setTagFeedback(`最多选择 ${tagOptions.maxTagsPerPost} 个标签`);
      return;
    }
    setCreatingTag(true);
    setTagFeedback("");
    try {
      const created = await postExtensionsApi.createTag(communityId, normalized);
      if (token !== useAuthStore.getState().token) return;
      setTagOptions((current) => current ? {
        ...current,
        items: current.items.some((item) => item.id === created.id) ? current.items : [...current.items, created],
      } : current);
      setTagIds((current) => current.includes(created.id) || current.length >= tagOptions.maxTagsPerPost
        ? current : [...current, created.id]);
      setCustomTagName("");
      setAddingTag(false);
    } catch (err) {
      if (token !== useAuthStore.getState().token) return;
      setTagFeedback(err instanceof Error ? err.message : "添加标签失败，请稍后重试");
    } finally {
      setCreatingTag(false);
    }
  };

  const publish = async () => {
    if (token !== useAuthStore.getState().token || submittingRef.current || loading || uploads.uploading || liveMedia.phase || loadError) return;
    if (uploads.items.some(({ phase }) => phase === "FAILED" || phase === "CANCELLED")) {
      setError("请重试上传或移除未上传的附件");
      return;
    }
    if (!isEditing && !selectedType) {
      setError("此分区当前没有可发布的帖子类型");
      return;
    }
    const hasReadyAttachment = uploadsAvailable ? uploads.hasReadyAttachment : liveMedia.files.length > 0;
    if (!body.trim() && !hasReadyAttachment) {
      setError(uploadsAvailable ? "请填写正文或添加至少一个已就绪的附件，视频需等待处理完成" : "请填写正文或添加至少一个已就绪的附件", "body");
      return;
    }
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("请填写标题", "title");
      return;
    }
    if (!communityId || !sectionId) {
      setError("请选择社区和分区");
      return;
    }
    if (!canPost) {
      setError(permissionError || "加入社区后才能发布帖子");
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError("");
    let field: ErrorField = "special";
    try {
      const special = registration && draft ? registration.serialize(draft) : undefined;
      field = "general";
      const content = {
        title: trimmedTitle,
        body: body.replace(/\r\n?/g, "\n").trim(),
        ...(uploadsAvailable ? { attachments: uploads.references } : { fileIds: liveMedia.files.map(({ id }) => id) }),
        tagIds,
      };
      const post = isEditing
        ? await postsApi.update(editingId, content)
        : await postsApi.create({ ...content, communityId, sectionId, ...special });
      if (token !== useAuthStore.getState().token) return;
      const pending = post.status === "PENDING";
      const own = post.status !== "PUBLISHED" || post.moderation?.fallback;
      void Taro.showToast({ title: pending ? "帖子已提交审核" : (post.status === "REJECTED" || post.status === "HIDDEN") ? "帖子未公开，请查看状态"
        : isEditing ? "帖子已更新" : "帖子已发布", icon: "none" });
      const openDetail = () => Taro.redirectTo({ url: `/pages/post-detail/index?id=${post.id}${own ? "&mine=1" : ""}` });
      if (isEditing && router.params.returnToDetail === "1" && !own) {
        Taro.navigateBack({ fail: openDetail });
      } else {
        openDetail();
      }
    } catch (err) {
      if (token !== useAuthStore.getState().token) return;
      if (err instanceof ApiError && err.statusCode === 403) {
        setCanPost(false);
        setPermissionError(err.message);
      } else setError(err instanceof Error ? err.message : "发布失败，请稍后重试", field);
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const allowed = activeSection?.postingRules?.allowedTypes;
  const types: Array<"NORMAL" | SpecialPostType> = ["NORMAL", ...specialTypes];
  const available = types.filter((type) => !allowed || allowed.includes(type));
  const selectedType = available.includes(postType) ? postType : available[0];
  const selectedSpecial = !isEditing && selectedType && isSpecialType(selectedType) ? selectedType : undefined;
  const registration = selectedSpecial ? specialPosts[selectedSpecial] : undefined;
  const draft = selectedSpecial ? typeDrafts[selectedSpecial] ?? registration?.empty() : undefined;
  const Editor = registration?.Editor;
  const disabled = submitting || loading || Boolean(loadError) || !canPost || !sectionId || uploads.uploading || Boolean(liveMedia.phase) || (!isEditing && !selectedType);
  const tagChoices = tagOptions ? [
    ...tagOptions.items, ...originalTags.filter(({ id }) =>
      tagIds.includes(id) && !tagOptions.items.some((tag) => tag.id === id),
    ).map((tag) => ({ ...tag, status: "DISABLED" as const })),
  ] : [];


  return (
    <CommunitySurface id={community?.canReadContent ? community.id : undefined}>
    <PageFrame className="publish-page">
      <View className="publish-topbar">
        <button type="button" className="icon-button raised-surface publish-topbar__close" disabled={submitting} onClick={() => void leave(backOrHome)} aria-label="返回">
          <X size={18} aria-hidden="true" />
        </button>
        <View className="publish-topbar__heading">
          <Text className="publish-topbar__title">
            {isEditing ? "编辑帖子" : "发布帖子"}
          </Text>
          {activeSection?.name ? (
            <Text className="publish-topbar__subtitle">{activeSection.name}</Text>
          ) : null}
        </View>
        <button
          type="button"
          className="primary-button publish-topbar__submit"
          onClick={publish}
          disabled={disabled}
        >
          {submitting ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : <Send size={15} aria-hidden="true" />}
          {submitting ? "保存中" : isEditing ? "保存" : "发布"}
        </button>
      </View>

      <View className="publish-layout">
        <View className="publish-editor">
          {loading ? (
            <View className="publish-loading publish-editor__span">
              <LoaderCircle className="spin" size={22} aria-hidden="true" />
              <Text>正在准备发帖信息</Text>
            </View>
          ) : loadError ? (
            <View className="publish-editor__span">
              <PageState kind="error" title="无法打开编辑器" message={loadError} retry={() => void initialize()} />
            </View>
          ) : (
            <>
              <View className="publish-main">
                <View className="publish-sheet">
                  <View className="publish-selects">
                    <Text className="publish-dest-prefix">发布到</Text>
                    <DropdownSelect
                      label="社区"
                      options={communities.map(({ id, name }) => ({ value: id, label: name }))}
                      value={communityId}
                      placeholder="选择社区"
                      disabled={isEditing || submitting || Boolean(liveMedia.phase)}
                      onChange={(id) => void changeCommunity(id)}
                    />
                    <Text className="publish-dest-slash" aria-hidden="true">/</Text>
                    <DropdownSelect
                      label="分区"
                      options={community?.sections.map(({ id, name }) => ({ value: id, label: name })) ?? []}
                      value={sectionId}
                      placeholder="选择分区"
                      disabled={isEditing || submitting}
                      onChange={(id) => {
                        setSectionId(id);
                        setError("");
                      }}
                    />
                  </View>

                  {permissionError ? (
                    <View className="publish-permission">
                      <ShieldAlert size={17} aria-hidden="true" />
                      <Text className="publish-permission__text">{permissionError}</Text>
                      <button type="button" className="text-button publish-permission__retry" onClick={() => void retryPermissions()}>重新检查权限</button>
                    </View>
                  ) : null}

                  <View className="publish-field publish-field--title">
                    <Text className="field-label publish-sr-only">标题</Text>
                    <Input
                      className="text-input publish-title"
                      value={title}
                      disabled={submitting}
                      maxlength={100}
                      placeholder="给帖子一个清楚的标题"
                      onInput={(event) => setTitle(event.detail.value)}
                    />
                    <Text className="publish-count publish-count--title">{title.length} / 100</Text>
                  </View>

                  {error?.field === "title" ? feedback : null}
                  <View className="publish-field publish-field--content">
                    <textarea
                      className="text-area publish-textarea"
                      aria-label="正文"
                      value={body}
                      disabled={submitting}
                      maxLength={20000}
                      placeholder="写下你想分享的内容、问题或见闻。"
                      onChange={(event) => setBody(event.currentTarget.value)}
                    />
                    <View className="publish-label-row publish-body-meta">
                      <Text className="publish-count">{body.length} / 20000</Text>
                    </View>
                  </View>

                  {error?.field === "body" ? feedback : null}
                  {activeSection && !isEditing ? (
                    <View className="publish-type-row">
                      <div className="publish-type-field">
                        <span className="publish-type-field__label">帖子类型</span>
                        <DropdownSelect
                          label="帖子类型"
                          options={available.map((type) => ({ value: type, label: type === "NORMAL" ? "普通帖子" : specialPosts[type].label }))}
                          value={selectedType}
                          placeholder="无可用类型"
                          disabled={submitting}
                          onChange={(type) => {
                            setPostType(type);
                            setError("");
                          }}
                        />
                      </div>
                    </View>
                  ) : null}
                  {isEditing && isSpecialType(editingType) ? (
                    <p className="publish-editing-type">{specialPosts[editingType].label} · 类型配置已随原帖保存</p>
                  ) : null}
                  {error?.field === "special" ? feedback : null}
                  {Editor && draft && selectedSpecial ? <Editor value={draft} disabled={submitting || !canPost}
                    update={(patch) => setTypeDrafts((current) => ({ ...current, [selectedSpecial]: { ...draft, ...patch } }))} /> : null}

                  {uploadsAvailable ? (
                    <section className="publish-media" aria-label="附件与媒体">
                      <AttachmentEditor
                        uploads={uploads}
                        disabled={submitting || !canPost || loading || !sectionId}
                        enableDoodle
                        cloudCommunityId={driveAvailable ? communityId : 0}
                      />
                    </section>
                  ) : (
                    <section className="publish-media" aria-label="附件与媒体">
                      <LiveAttachmentEditor
                        enableTools
                        classified
                        media={liveMedia}
                        disabled={loading || submitting || !canPost || !communityId || !sectionId}
                      />
                    </section>
                  )}

                  {error?.field === "general" ? feedback : null}
                </View>

                <View className="publish-footer raised-surface">
                  <Text className="publish-footer__hint">
                    {activeSection?.postingRules?.reviewRequired ? "提交后等待审核" : activeSection?.name}
                  </Text>
                  <button
                    type="button"
                    className="primary-button publish-footer__submit"
                    onClick={publish}
                    disabled={disabled}
                  >
                    {submitting ? "保存中" : isEditing ? "保存修改" : "发布帖子"}
                  </button>
                </View>
              </View>

              {(tagOptions || community) ? (
                <View className="publish-side">
                  {tagOptions ? (
                    <View className="publish-side-card">
                      <fieldset className="publish-tags" disabled={submitting || !canPost}>
                        <legend className="publish-side-card__legend">
                          <span className="publish-side-card__title">标签</span>
                          <span className="publish-side-count">{tagIds.length} / {tagOptions.maxTagsPerPost}</span>
                        </legend>
                        <TagChoices
                          options={tagChoices}
                          selected={tagIds}
                          limit={tagOptions.maxTagsPerPost}
                          onChange={setTagIds}
                          footer={
                            <button
                              type="button"
                              className={`publish-tag-add__trigger${addingTag ? " is-open" : ""}`}
                              aria-expanded={addingTag}
                              aria-label="自定义标签"
                              title={tagIds.length >= tagOptions.maxTagsPerPost ? `最多选择 ${tagOptions.maxTagsPerPost} 个标签` : "添加自定义标签"}
                              disabled={submitting || !canPost || creatingTag || (!addingTag && tagIds.length >= tagOptions.maxTagsPerPost)}
                              onClick={() => {
                                setTagFeedback("");
                                setAddingTag((open) => !open);
                              }}
                            >
                              <Plus size={14} strokeWidth={2.2} className="publish-tag-add__plus" aria-hidden="true" />
                              <span>自定义标签</span>
                            </button>
                          }
                        />
                        {addingTag ? (
                          <div className="publish-tag-add__panel">
                            <div className="publish-tag-add__composer">
                              <input
                                ref={customTagInputRef}
                                type="text"
                                className="publish-tag-add__input"
                                aria-label="自定义标签名称"
                                placeholder="输入新标签，回车添加"
                                maxLength={40}
                                value={customTagName}
                                disabled={creatingTag || submitting || !canPost}
                                onChange={(event) => {
                                  setCustomTagName(event.currentTarget.value);
                                  if (tagFeedback) setTagFeedback("");
                                }}
                                onKeyDown={(event) => {
                                  if (event.nativeEvent.isComposing) return;
                                  if (event.key === "Enter") {
                                    event.preventDefault();
                                    void submitCustomTag();
                                  } else if (event.key === "Escape") {
                                    event.preventDefault();
                                    setAddingTag(false);
                                    setTagFeedback("");
                                  }
                                }}
                              />
                              <button
                                type="button"
                                className="publish-tag-add__confirm"
                                disabled={creatingTag || submitting || !canPost || !customTagName.trim()}
                                onClick={() => void submitCustomTag()}
                                aria-label="确认添加标签"
                              >
                                {creatingTag ? <LoaderCircle className="spin" size={13} aria-hidden="true" /> : <Check size={13} strokeWidth={2.4} aria-hidden="true" />}
                                <span>添加</span>
                              </button>
                              <button
                                type="button"
                                className="publish-tag-add__cancel"
                                disabled={creatingTag}
                                onClick={() => {
                                  setAddingTag(false);
                                  setTagFeedback("");
                                }}
                                aria-label="取消添加标签"
                              >
                                <X size={13} strokeWidth={2.2} aria-hidden="true" />
                              </button>
                            </div>
                            {tagFeedback ? <p className="publish-tag-add__error" role="alert">{tagFeedback}</p> : null}
                          </div>
                        ) : null}
                      </fieldset>
                    </View>
                  ) : null}
                  {community ? (
                    <section className="publish-rules publish-side-card" aria-label="发帖规则">
                      <strong className="publish-side-card__title">发帖规则</strong>
                      <ul>
                        <li>仅社区成员可发帖。</li>
                        {activeSection?.postingRules?.guidelines.map((rule) => <li key={rule}>{rule}</li>)}
                        <li>标题必填，正文和附件至少填写一项。</li>
                        {!isEditing && !available.length ? <li>此分区当前没有可发布的帖子类型。</li> : null}
                        {activeSection?.postingRules?.reviewRequired ? <li>提交后须审核通过才会公开。</li> : null}
                      </ul>
                    </section>
                  ) : null}
                </View>
              ) : null}
            </>
          )}
        </View>
      </View>
    </PageFrame>
    </CommunitySurface>
  );
}
