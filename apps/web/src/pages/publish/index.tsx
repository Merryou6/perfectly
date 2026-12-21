import { LiveDrivePicker } from "@/components/media/LiveDrivePicker";
import { useEffect, useRef, useState } from "react";
import Taro, { useRouter } from "@tarojs/taro";
import { Input, Picker, Text, Textarea, View } from "@tarojs/components";
import {
  ChevronsUpDown,
  HardDrive,
  LoaderCircle,
  Mic,
  PenTool,
  Send,
  ShieldAlert,
  X,
} from "lucide-react";
import { communitiesApi, listAllCommunities, postsApi, postExtensionsApi } from "@/services/api";
import { backOrHome, useSignedInRoute } from "@/services/navigation";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { TagChoices } from "@/components/PostTags";
import { SessionState } from "@/components/SessionState";
import { isSpecialType, specialPosts, specialTypes } from "@/components/special-posts/registry";
import type { SpecialDraft } from "@/components/special-posts/DraftFields";
import "@/components/special-posts/special-posts.css";
import { AttachmentEditor } from "@/components/media/AttachmentEditor";
import { DriveFilePicker } from "@/components/media/DriveFile";
import { useUploads } from "@/components/media/useUploads";
import { uploadsAvailable } from "@/services/media";
import { driveAvailable } from "@/services/drive";
import { useAuthStore } from "@/store/auth";
import { communityPosting } from "@/utils/community-posting";
import { ApiError } from "@/services/transport";
import { postRestriction } from "@/utils/posts";
import type { PostTag, PostTagOptions, SpecialPostType } from "@perfectly/contracts";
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
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [tagOptions, setTagOptions] = useState<PostTagOptions | null>(null);
  const [originalTags, setOriginalTags] = useState<PostTag[]>([]);
  const [tagIds, setTagIds] = useState<number[]>([]);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [doodleOpen, setDoodleOpen] = useState(false);
  const [driveOpen, setDriveOpen] = useState(false);
  const uploads = useUploads("POST");
  const liveMedia = useLivePostMedia(communityId);
  const submittingRef = useRef(false);
  const loadVersion = useRef(0);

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
    if (!nextSectionId) {
      setError(editing ? "原帖分区已不存在或停用，无法编辑。" :
        preferredSectionId ? "分区不存在或已停用，请选择可用分区。" : "这个社区还没有可用分区。");
    }
  };

  const changeCommunity = async (index: number) => {
    if (isEditing || submittingRef.current || liveMedia.phase) return;
    const next = communities[index];
    if (!next || next.id === communityId) return;
    const version = ++loadVersion.current;
    setLoading(true);
    setError("");
    try {
      await loadCommunity(next.id, 0, version);
      if (version === loadVersion.current) {
        setTagIds([]);
        if (next.id !== communityId) { uploads.clearDriveReferences(); liveMedia.clear(); }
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
  const requiredFields = activeSection?.postingRules?.requiredFields;
  const requiresAttachments = requiredFields?.includes("attachments");
  const requiresTags = requiredFields?.includes("tags");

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
    if (!title.trim() && activeSection?.postingRules?.requiresTitle) {
      setError("此分区要求填写标题");
      return;
    }
    if (!body.trim() && activeSection?.postingRules?.requiresBody) {
      setError("此分区要求填写正文");
      return;
    }
    const hasReadyAttachment = uploadsAvailable ? uploads.hasReadyAttachment : liveMedia.files.length > 0;
    if (requiresAttachments && !hasReadyAttachment) {
      setError("此分区要求添加至少一个已就绪的附件");
      return;
    }
    if (requiresTags && !tagIds.length) {
      setError("此分区要求选择至少一个标签");
      return;
    }
    if (!body.trim() && !hasReadyAttachment) {
      setError(uploadsAvailable ? "请填写正文或添加至少一个已就绪的附件，视频需等待处理完成" : "请填写正文或添加至少一个已就绪的附件");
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
    try {
      const special = registration && draft ? registration.serialize(draft) : undefined;
      const content = {
        title: isEditing ? title.trim() : title.trim() || undefined,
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
      } else setError(err instanceof Error ? err.message : "发布失败，请稍后重试");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const communityIndex = Math.max(
    0,
    communities.findIndex((item) => item.id === communityId),
  );
  const sectionIndex = Math.max(
    0,
    community?.sections.findIndex((item) => item.id === sectionId) ?? 0,
  );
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

  const showMediaTools = uploadsAvailable ? uploads.visible : true;
  const showDriveTool = communityId > 0 && (!uploadsAvailable || driveAvailable);

  return (
    <PageFrame className="publish-page">
      <View className="publish-topbar">
        <button type="button" className="icon-button raised-surface publish-topbar__close" onClick={backOrHome} aria-label="返回">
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
                    <View className="publish-dest-field">
                      <Text className="field-label publish-sr-only">社区</Text>
                      <Picker
                        mode="selector"
                        range={communities.map((item) => item.name)}
                        value={communityIndex}
                        disabled={isEditing || submitting}
                        onChange={(event) => void changeCommunity(Number(event.detail.value))}
                      >
                        <View className="select-control">
                          <Text>{community?.name || "选择社区"}</Text>
                          <ChevronsUpDown size={14} aria-hidden="true" />
                        </View>
                      </Picker>
                    </View>
                    <Text className="publish-dest-slash" aria-hidden="true">/</Text>
                    <View className="publish-dest-field">
                      <Text className="field-label publish-sr-only">分区</Text>
                      <Picker
                        mode="selector"
                        range={community?.sections.map((item) => item.name) ?? []}
                        value={sectionIndex}
                        disabled={isEditing || submitting || !community?.sections.length}
                        onChange={(event) => {
                          setSectionId(
                            community?.sections[Number(event.detail.value)]?.id ?? 0,
                          );
                          setError("");
                        }}
                      >
                        <View className="select-control">
                          <Text>{activeSection?.name || "选择分区"}</Text>
                          <ChevronsUpDown size={14} aria-hidden="true" />
                        </View>
                      </Picker>
                    </View>
                  </View>

                  {permissionError ? (
                    <View className="publish-permission">
                      <ShieldAlert size={17} aria-hidden="true" />
                      <Text className="publish-permission__text">{permissionError}</Text>
                      <button type="button" className="text-button publish-permission__retry" onClick={() => void retryPermissions()}>重新检查权限</button>
                    </View>
                  ) : null}

                  <View className="publish-field publish-field--title">
                    <Text className="field-label publish-sr-only">标题（可选）</Text>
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

                  <View className="publish-field publish-field--content">
                    <Text className="field-label publish-sr-only">正文</Text>
                    <Textarea
                      className="text-area publish-textarea"
                      value={body}
                      disabled={submitting}
                      maxlength={20000}
                      placeholder="写下你想分享的内容、问题或见闻。"
                      onInput={(event) => setBody(event.detail.value)}
                    />
                    <View className="publish-label-row publish-body-meta">
                      <Text className="publish-count">{body.length} / 20000</Text>
                    </View>
                  </View>

                  {activeSection && !isEditing ? (
                    <View className="publish-type-row">
                      <label className="publish-type-field">
                        <span className="publish-type-field__label">帖子类型</span>
                        <select className="text-input publish-type-select" value={selectedType ?? ""} disabled={submitting || !available.length}
                          onChange={(event) => {
                            const next = event.target.value;
                            if (next === "NORMAL" || isSpecialType(next)) setPostType(next);
                            setError("");
                          }}>
                          {!available.length ? <option value="">无可用类型</option> : null}
                          {available.map((type) => <option key={type} value={type}>
                            {type === "NORMAL" ? "普通帖子" : specialPosts[type].label}
                          </option>)}
                        </select>
                      </label>
                      <Text className="publish-type-hint">选择特殊类型后，会在正文下方附加设置</Text>
                    </View>
                  ) : null}
                  {isEditing && isSpecialType(editingType) ? (
                    <p className="publish-editing-type">{specialPosts[editingType].label} · 类型配置已随原帖保存</p>
                  ) : null}
                  {Editor && draft && selectedSpecial ? <Editor value={draft} disabled={submitting || !canPost}
                    update={(patch) => setTypeDrafts((current) => ({ ...current, [selectedSpecial]: { ...draft, ...patch } }))} /> : null}

                  {uploadsAvailable ? (
                    <section className="publish-media" aria-label="附件与媒体">
                      <AttachmentEditor
                        uploads={uploads}
                        disabled={submitting || !canPost}
                        enableVoice
                        enableDoodle
                        voiceOpen={voiceOpen}
                        doodleOpen={doodleOpen}
                      />
                      {driveOpen && communityId ? (
                        <div className="publish-tool-panel">
                          <DriveFilePicker
                            key={communityId}
                            communityId={communityId}
                            disabled={submitting || !canPost || loading}
                            onSelect={uploads.addReference}
                          />
                        </div>
                      ) : null}
                    </section>
                  ) : (
                    <section className="publish-media" aria-label="附件与媒体">
                      <LiveAttachmentEditor
                        enableTools
                        voiceOpen={voiceOpen}
                        doodleOpen={doodleOpen}
                        media={liveMedia}
                        disabled={loading || submitting || !canPost || !communityId || !sectionId}
                      />
                      {driveOpen && communityId > 0 ? (
                        <div className="publish-tool-panel">
                          <LiveDrivePicker
                            key={communityId}
                            communityId={communityId}
                            disabled={loading || submitting || !canPost || !sectionId || Boolean(liveMedia.phase)}
                            onSelect={(file) => liveMedia.setFiles((current) => current.some(({ id }) => id === file.id) ? current : [...current, file])}
                          />
                        </div>
                      ) : null}
                    </section>
                  )}

                  {error ? <View className="form-error publish-error" role="alert">{error}</View> : null}
                </View>

                <View className="publish-footer raised-surface">
                  <View className="publish-footer__tools">
                    {showMediaTools ? (
                      <button
                        type="button"
                        className="publish-tool-btn"
                        aria-label="录音"
                        aria-expanded={voiceOpen}
                        onClick={() => setVoiceOpen((open) => !open)}
                      >
                        <Mic size={17} aria-hidden="true" />
                        <span className="publish-tool-btn__label">录音</span>
                      </button>
                    ) : null}
                    {showMediaTools ? (
                      <button
                        type="button"
                        className="publish-tool-btn"
                        aria-label="涂鸦"
                        aria-expanded={doodleOpen}
                        onClick={() => setDoodleOpen((open) => !open)}
                      >
                        <PenTool size={17} aria-hidden="true" />
                        <span className="publish-tool-btn__label">涂鸦</span>
                      </button>
                    ) : null}
                    {showDriveTool ? (
                      <button
                        type="button"
                        className="publish-tool-btn"
                        aria-label="云盘"
                        aria-expanded={driveOpen}
                        onClick={() => setDriveOpen((open) => !open)}
                      >
                        <HardDrive size={17} aria-hidden="true" />
                        <span className="publish-tool-btn__label">云盘</span>
                      </button>
                    ) : null}
                  </View>
                  <span className="publish-footer__sep" aria-hidden="true" />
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
                          <span className="publish-side-card__title">
                            标签
                            {requiresTags ? <span className="publish-req">必填</span> : null}
                          </span>
                          <span className="publish-side-count">{tagIds.length} / {tagOptions.maxTagsPerPost}</span>
                        </legend>
                        <TagChoices options={tagChoices} selected={tagIds} limit={tagOptions.maxTagsPerPost} onChange={setTagIds} />
                      </fieldset>
                    </View>
                  ) : null}
                  {community ? (
                    <section className="publish-rules publish-side-card" aria-label="发帖规则">
                      <strong className="publish-side-card__title">发帖规则</strong>
                      <ul>
                        <li>{community.memberPostingOnly ? "仅社区成员可发帖。" : "登录后可发帖。"}</li>
                        {activeSection?.postingRules?.guidelines.map((rule) => <li key={rule}>{rule}</li>)}
                        {activeSection?.postingRules?.requiresBody ? <li>此分区要求填写正文。</li> : null}
                        {activeSection?.postingRules?.requiresTitle ? <li>此分区要求填写标题。</li> : null}
                        {requiresAttachments ? <li>此分区要求添加至少一个已就绪的附件。</li> : null}
                        {requiresTags ? <li>此分区要求选择至少一个标签。</li> : null}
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
  );
}
