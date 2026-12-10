import { LiveActionAssist } from "./LiveActionAssist";
import { LiveEditorPreview } from "./LiveEditorPreview";
import type { BackendCommunityCard, BackendCommunityPageSchema } from "@perfectly/contracts";
import { LiveBindingFields } from "./LiveBindingFields";
import { liveCardEditor, type LiveBindingResources } from "@/services/live-cards";
import { liveCardsApi } from "@/services/live-cards";
import { LiveCardGenerationPanel } from "./LiveCardGenerationPanel";
import { useEffect, useRef, useState } from "react";
import Taro, { useRouter } from "@tarojs/taro";
import { Input, Picker, Text, Textarea, View } from "@tarojs/components";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Eye,
  History,
  LoaderCircle,
  Plus,
  Save,
  Send,
  Trash2,
} from "lucide-react";
import { CommunityCardRenderer } from "@/components/CommunityCardRenderer";
import { cardsApi, communitiesApi } from "@/services/api";
import { cardDataApi } from "@/services/card-data";
import { confirmAction, useSignedInRoute } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { SessionState } from "@/components/SessionState";
import { schemaIssues } from "@/utils/community-cards";
import type { CardGenerationAudit, CardIssue, CardResources, CommunityPageVersionDetail } from "@perfectly/contracts";
import { cardPageLabels } from "@/utils/card-schema-diff";
import { CardBindingFields, defaultBinding } from "./CardBindingFields";
import { CardGenerationPanel, GenerationAudit } from "./CardGenerationPanel";
import { ThemeBackgroundField } from "./ThemeBackgroundField";
import { VersionChanges } from "./VersionChanges";
import type {
  CommunityCard,
  CommunityCardAction,
  CommunityCardType,
  CommunityDetail,
  CommunityPageAccent,
  CommunityPageDraftState,
  CommunityPageSchema,
} from "@/types";
import { fullDate } from "@/utils/date";
import "./index.css";

const CARD_TYPES: CommunityCardType[] = ["hero", "notice", "stats", "action", ...(__MOCK_MODE__ ? ["data" as const] : [])];
const CARD_TYPE_NAMES = ["主视觉", "公告", "数据统计", "动作", ...(__MOCK_MODE__ ? ["数据卡"] : [])];
const ACTIONS: CommunityCardAction[] = [
  "publish-post",
  "join-community",
  "browse-posts",
];
const ACTION_NAMES = ["发布帖子", "加入社区", "浏览帖子"];
const ACCENTS: CommunityPageAccent[] = ["forest", "ocean", "amber"];
const ACCENT_NAMES = ["松林绿", "海岸蓝", "暖琥珀"];

export default function CardEditorPage() {
  const router = useRouter();
  const communityId = Number(router.params.communityId || 0);
  const [selectedPage, setSelectedPage] = useState<string>();
  const pageKey = selectedPage ?? router.params.pageKey ?? "home";
  const signedIn = useSignedInRoute("/pages/card-editor/index", { ...router.params, pageKey });
  const token = useAuthStore((state) => state.token);
  return signedIn ? <CardEditor key={`${communityId}:${pageKey}:${token}`} communityId={communityId}
    pageKey={pageKey} token={token} onPageChange={setSelectedPage} /> : <SessionState allowSwitch />;
}

function CardEditor({ communityId, pageKey, token, onPageChange }: {
  communityId: number;
  pageKey: string;
  token: string;
  onPageChange: (pageKey: string) => void;
}) {
  const [community, setCommunity] = useState<CommunityDetail | null>(null);
  const [pageState, setPageState] = useState<CommunityPageDraftState | null>(null);
  const [schema, setSchema] = useState<CommunityPageSchema | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<CardIssue[]>([]);
  const [resources, setResources] = useState<CardResources>();
  const [liveResources, setLiveResources] = useState<LiveBindingResources>();
  const [resourceError, setResourceError] = useState("");
  const [viewport, setViewport] = useState(0);
  const [memberPreview, setMemberPreview] = useState(false);
  const [changeSummary, setChangeSummary] = useState("");
  const [generation, setGeneration] = useState<CardGenerationAudit>();
  const [preview, setPreview] = useState<{ schema: CommunityPageSchema; baseline: CommunityPageSchema }>();
  const [generationTransient, setGenerationTransient] = useState(false);
  const [versionDetail, setVersionDetail] = useState<CommunityPageVersionDetail | null>(null);
  const [versionPending, setVersionPending] = useState(false);
  const [versionError, setVersionError] = useState("");
  const operation = useRef(false);
  const loadSequence = useRef(0);

  async function loadResources(sequence = loadSequence.current) {
    setResourceError("");
    try {
      if (__MOCK_MODE__) {
        const result = await cardDataApi.resources(communityId, pageKey);
        if (loadSequence.current === sequence) setResources(result);
      } else {
        const result = await liveCardEditor.resources(communityId, pageKey);
        if (loadSequence.current === sequence) setLiveResources(result);
      }
    } catch (err) {
      if (loadSequence.current === sequence) setResourceError(err instanceof Error ? err.message : "无法读取数据资源");
    }
  }

  useEffect(() => {
    void loadEditor();
    return () => { ++loadSequence.current; };
  }, [communityId, pageKey]);

  const loadEditor = async () => {
    const sequence = ++loadSequence.current;
    if (!communityId) {
      setError("社区参数缺失");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    setIssues([]);
    setResources(undefined);
    setCommunity(null);
    setSchema(null);
    setPageState(null);
    setVersionDetail(null);
    try {
      const [communityDetail, draftState] = await Promise.all([
        communitiesApi.get(communityId),
        cardsApi.draft(communityId, pageKey),
      ]);
      if (loadSequence.current !== sequence) return;
      setCommunity(communityDetail);
      setPageState(draftState);
      setSchema(draftState.draftSchema);
      setGeneration(draftState.draftGeneration);
      void loadResources(sequence);
    } catch (err) {
      if (loadSequence.current === sequence) setError(err instanceof Error ? err.message : "卡片编辑器加载失败");
    } finally {
      if (loadSequence.current === sequence) setLoading(false);
    }
  };

  async function validate(current: CommunityPageSchema) {
    if (!__MOCK_MODE__) return true; // Authoritative validation uses the real backend schema on draft/save/publish.
    const local = schemaIssues(current);
    const next = local.length ? local : await cardDataApi.validate(communityId, pageKey, current);
    setIssues(next);
    return next.length === 0;
  }

  const sameSession = () => token === useAuthStore.getState().token;

  const hasUnsavedChanges = Boolean(preview || generationTransient || changeSummary.trim() || (schema && pageState && (
    JSON.stringify(schema) !== JSON.stringify(pageState.draftSchema) || generation?.id !== pageState.draftGeneration?.id
  )));
  const changePage = async (nextPage: string) => {
    if (nextPage === pageKey || operation.current) return;
    operation.current = true;
    try {
      if (hasUnsavedChanges && !await confirmAction({
        title: "放弃未保存的改动？",
        content: "切换页面会关闭当前编辑器。选择取消可返回并保存草稿。",
        confirmText: "确认切换",
      })) return;
      if (sameSession()) onPageChange(nextPage);
    } catch {
      setError("无法确认页面切换，未保存的改动仍然保留。");
    } finally {
      operation.current = false;
    }
  };

  const saveDraft = async () => {
    if (!schema || operation.current) return;
    operation.current = true;
    setSaving(true);
    setError("");
    try {
      if (!await validate(schema) || !sameSession()) return;
      const result = await cardsApi.save(communityId, pageKey, { schema, generationId: generation?.id });
      if (!sameSession()) return;
      setPageState(result);
      setSchema(result.draftSchema);
      setGeneration(result.draftGeneration);
      Taro.showToast({ title: "草稿已保存", icon: "none" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "草稿保存失败");
    } finally {
      operation.current = false;
      setSaving(false);
    }
  };

  const publish = async () => {
    if (!schema || operation.current) return;
    operation.current = true;
    setPublishing(true);
    setError("");
    try {
      if (!await validate(schema) || !sameSession()) return;
      const confirmed = await confirmAction({
        title: "确认发布新版本",
        content: "发布成功后，访客将看到当前预览中的配置。",
        confirmText: "确认发布",
      });
      if (!confirmed || !sameSession()) return;
      const result = await cardsApi.publish(communityId, pageKey, {
        schema, generationId: generation?.id, changeSummary: changeSummary.trim() || "手动编辑并发布社区卡片",
      });
      if (!sameSession()) return;
      setPageState(result);
      setSchema(result.draftSchema);
      setVersionDetail(null);
      setGeneration(result.draftGeneration);
      setChangeSummary("");
      Taro.showToast({ title: "新版本已发布", icon: "none" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "发布失败");
    } finally {
      operation.current = false;
      setPublishing(false);
    }
  };

  const rollback = async (versionId: number, versionNo: number) => {
    if (operation.current) return;
    operation.current = true;
    setPublishing(true);
    setError("");
    try {
      const confirmed = await confirmAction({
        title: `回滚到 v${versionNo}`,
        content: "系统会复制该版本并生成一个新的发布版本，历史记录不会删除。",
        confirmText: "回滚",
      });
      if (!confirmed || !sameSession()) return;
      const result = await cardsApi.rollback(communityId, pageKey, { versionId, changeSummary: `回滚到版本 ${versionNo}` });
      if (!sameSession()) return;
      setPageState(result);
      setSchema(result.draftSchema);
      setVersionDetail(null);
      setGeneration(result.draftGeneration);
      Taro.showToast({ title: "已生成新的回滚版本", icon: "none" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "回滚失败");
    } finally {
      operation.current = false;
      setPublishing(false);
    }
  };

  async function compareVersion(id: number) {
    const sequence = loadSequence.current;
    setVersionPending(true);
    setVersionError("");
    setVersionDetail(null);
    try {
      const version = pageState?.versions.find((row) => row.id === id);
      if (!version) throw new Error("版本不存在");
      const detail = __MOCK_MODE__ ? await cardsApi.version(communityId, pageKey, id)
        : pageState?.pageId ? await liveCardsApi.version(pageState.pageId, version)
        : null;
      if (sequence === loadSequence.current) setVersionDetail(detail);
    } catch (err) {
      if (sequence === loadSequence.current) setVersionError(err instanceof Error ? err.message : "版本差异未能加载");
    } finally {
      if (sequence === loadSequence.current) setVersionPending(false);
    }
  }

  const updateCard = (index: number, patch: Partial<CommunityCard>) => {
    setIssues([]);
    setSchema((current) =>
      current
        ? {
            ...current,
            version: patch.type === "data" || patch.span !== undefined ? 2 : current.version,
            cards: current.cards.map((card, cardIndex) =>
              cardIndex === index ? { ...card, ...patch } : card,
            ),
          }
        : current,
    );
  };

  const changeCardType = (index: number, type: CommunityCardType) => {
    updateCard(index, {
      type,
      binding: !__MOCK_MODE__ ? schema?.cards[index].binding : type === "data" ? schema?.cards[index].binding ?? defaultBinding("posts") : undefined,
      interaction: type === "data" ? schema?.cards[index].interaction : undefined,
      action:
        type === "action"
          ? schema?.cards[index].action ?? "publish-post"
          : null,
    });
  };

  const addCard = (type: CommunityCardType) => {
    setSchema((current) => {
      if (!current || current.cards.length >= 8) return current;
      return {
        ...current,
        version: type === "data" ? 2 : current.version,
        cards: [...current.cards, createCard(type)],
      };
    });
  };

  const removeCard = (index: number) => {
    setSchema((current) =>
      current && current.cards.length > 1
        ? {
            ...current,
            cards: current.cards.filter((_, cardIndex) => cardIndex !== index),
          }
        : current,
    );
  };

  const moveCard = (index: number, direction: -1 | 1) => {
    setSchema((current) => {
      if (!current) return current;
      const target = index + direction;
      if (target < 0 || target >= current.cards.length) return current;
      const cards = [...current.cards];
      [cards[index], cards[target]] = [cards[target], cards[index]];
      return { ...current, cards };
    });
  };

  const goBack = () => {
    Taro.navigateBack({
      fail: () =>
        Taro.reLaunch({
          url: `/pages/feed/index?communityId=${communityId}`,
        }),
    });
  };

  const onPreviewAction = (action: CommunityCardAction) => {
    Taro.showToast({
      title: `预览动作：${ACTION_NAMES[ACTIONS.indexOf(action)]}`,
      icon: "none",
    });
  };

  const accentIndex = schema ? ACCENTS.indexOf(schema.theme.accent) : 0;
  const previewSchema = preview && preview.baseline === schema ? preview.schema : null;
  const supportedPage = Object.prototype.hasOwnProperty.call(cardPageLabels, pageKey);

  return (
    <PageFrame className="card-editor-page">
      <View className="card-editor-topbar">
        <button type="button" className="icon-button" onClick={goBack} aria-label="返回">
          <ArrowLeft size={18} />
        </button>
        <View className="card-editor-topbar__copy">
          <Text className="card-editor-topbar__title">社区卡片编辑器</Text>
          <Text className="card-editor-topbar__meta">
            {community?.name || "加载中"}
            {pageState?.published ? ` · 线上 v${pageState.published.versionNo}` : " · 尚未发布"}
          </Text>
        </View>
        <View className="card-editor-topbar__actions">
          {<label className="field-label">目标页面
            <select className="text-input" value={pageKey} disabled={saving || publishing}
              onChange={(event) => void changePage(event.target.value)}>
              {!supportedPage && <option value={pageKey}>{pageKey}</option>}
              {Object.entries(cardPageLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>}
          <button
            type="button"
            className="secondary-button"
            onClick={saveDraft}
            disabled={loading || saving || publishing || !schema || Boolean(previewSchema)}
          >
            {saving ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />}
            {saving ? "保存中" : "保存草稿"}
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={publish}
            disabled={loading || saving || publishing || !schema || Boolean(previewSchema)}
          >
            {publishing ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />}
            {publishing ? "发布中" : "发布"}
          </button>
        </View>
      </View>

      {loading ? (
        <PageState kind="loading" message="正在准备卡片编辑器" />
      ) : error && !schema ? (
        <PageState kind="error" title="编辑器没有打开" message={error} retry={loadEditor} />
      ) : schema && community ? (
        <View className="card-editor-layout">
          <fieldset className="card-editor-panel editor-fields" disabled={saving || publishing}>
            {__MOCK_MODE__ && supportedPage && <CardGenerationPanel communityId={communityId} pageKey={pageKey}
              schema={schema} publishedId={pageState?.versions.find(({ versionNo }) => versionNo === pageState.published?.versionNo)?.id ?? null} acceptedId={generation?.id}
              locked={saving || publishing}
              onPreview={(draft, baseline) => setPreview(draft ? { schema: draft, baseline } : undefined)}
              onAccept={(draft) => {
                setGeneration(draft.audit);
                setChangeSummary(draft.audit.summary.slice(0, 255));
                setIssues([]);
                setSchema(draft.schema);
              }} />}
            {!__MOCK_MODE__ && supportedPage && <LiveCardGenerationPanel communityId={communityId} pageKey={pageKey} counts={{ memberCount: community.memberCount, postCount: community.postCount }}
              afterPublish={loadEditor} onTransientChange={setGenerationTransient} />}
            {generation && <details className="editor-version-diff">
              <summary>已接受的生成记录</summary>
              <GenerationAudit audit={generation} />
              <button type="button" className="text-button" onClick={() => setGeneration(undefined)}>解除生成记录关联</button>
            </details>}
            <View className="card-editor-section">
              <View className="card-editor-section__heading">
                <View>
                  <Text className="card-editor-section__eyebrow">PAGE STYLE</Text>
                  <Text className="card-editor-section__title">页面风格</Text>
                </View>
              </View>
              <Text className="field-label">强调色</Text>
              <Picker
                mode="selector"
                range={ACCENT_NAMES}
                value={accentIndex}
                onChange={(event) =>
                  setSchema({
                    ...schema,
                    theme: {
                      ...schema.theme,
                      accent: ACCENTS[Number(event.detail.value)] ?? "forest",
                    },
                  })
                }
              >
                <View className="editor-select">
                  <Text>{ACCENT_NAMES[accentIndex]}</Text>
                  <ArrowDown size={15} />
                </View>
              </Picker>
              {__MOCK_MODE__ ? (
                <>
                  <label className="editor-field field-label">卡片样式
                    <select className="text-input" value={schema.theme.cardStyle ?? "outlined"} onChange={(event) => {
                      const cardStyle = event.target.value === "tinted" ? "tinted" : "outlined";
                      setSchema({ ...schema, theme: { ...schema.theme, cardStyle } });
                    }}>
                      <option value="outlined">白底描边</option>
                      <option value="tinted">主题浅色</option>
                    </select>
                  </label>
                  <ThemeBackgroundField key={community.id} communityId={community.id} selected={schema.theme.backgroundFileId}
                    onSelect={(backgroundFileId) => setSchema({ ...schema, theme: { ...schema.theme, backgroundFileId } })} />
                  <button type="button" className="secondary-button"
                    onClick={() => setSchema({ ...schema, theme: { accent: "forest" } })}>恢复默认主题</button>
                  <label className="editor-field field-label">页面布局
                    <select className="text-input" value={schema.layout ?? "grid"}
                      onChange={(event) => setSchema({ ...schema, version: 2, layout: event.target.value === "stack" ? "stack" : "grid" })}>
                      <option value="grid">响应式网格</option><option value="stack">单列</option>
                    </select>
                  </label>
                  {resourceError && <p role="status">{resourceError} <button type="button"
                    className="text-button" onClick={() => void loadResources()}>重试读取资源</button></p>}
                </>
              ) : <>
                <label className="editor-field field-label">页面布局
                  <select className="text-input" value={(() => {
                    const layout = (schema as unknown as BackendCommunityPageSchema).layout;
                    return layout?.type === "stack" ? "stack" : String(layout?.columns ?? 2);
                  })()} onChange={(event) => {
                    const value = event.target.value;
                    const layout: BackendCommunityPageSchema["layout"] = value === "stack" ? { type: "stack", columns: 1 }
                      : { type: "grid", columns: value === "3" ? 3 : value === "1" ? 1 : 2 };
                    setSchema({ ...schema, layout } as unknown as CommunityPageSchema);
                  }}><option value="1">单列网格</option><option value="2">双列网格</option><option value="3">三列网格</option><option value="stack">单列堆叠</option></select>
                </label>
                {resourceError ? <p role="status">{resourceError} <button type="button" className="text-button" onClick={() => void loadResources()}>重试读取资源</button></p> : null}
              </>}
            </View>

            <View className="card-editor-section">
              <View className="card-editor-section__heading">
                <View>
                  <Text className="card-editor-section__eyebrow">CARDS</Text>
                  <Text className="card-editor-section__title">
                    页面卡片 · {schema.cards.length}/8
                  </Text>
                </View>
              </View>

              <View className="editor-card-list">
                {schema.cards.map((card, index) => (
                  <View className="editor-card" key={card.id} id={`editor-card-${index}`}>
                    <View className="editor-card__header">
                      <View className="editor-card__number">{index + 1}</View>
                      <Picker
                        mode="selector"
                        range={CARD_TYPE_NAMES}
                        value={CARD_TYPES.indexOf(card.type)}
                        onChange={(event) =>
                          changeCardType(
                            index,
                            CARD_TYPES[Number(event.detail.value)] ?? "notice",
                          )
                        }
                      >
                        <View className="editor-type-picker">
                          {CARD_TYPE_NAMES[CARD_TYPES.indexOf(card.type)]}
                          <ArrowDown size={13} />
                        </View>
                      </Picker>
                      <View className="editor-card__tools">
                        <button
                          type="button"
                          className="editor-tool"
                          onClick={() => moveCard(index, -1)}
                          disabled={index === 0}
                          aria-label="上移卡片"
                        >
                          <ArrowUp size={15} />
                        </button>
                        <button
                          type="button"
                          className="editor-tool"
                          onClick={() => moveCard(index, 1)}
                          disabled={index === schema.cards.length - 1}
                          aria-label="下移卡片"
                        >
                          <ArrowDown size={15} />
                        </button>
                        <button
                          type="button"
                          className="editor-tool editor-tool--danger"
                          onClick={() => removeCard(index)}
                          disabled={schema.cards.length === 1}
                          aria-label="删除卡片"
                        >
                          <Trash2 size={15} />
                        </button>
                      </View>
                    </View>

                    <View className="editor-field">
                      <Text className="field-label">标题</Text>
                      <Input
                        className="text-input"
                        value={card.title}
                        maxlength={60}
                        onInput={(event) =>
                          updateCard(index, { title: event.detail.value })
                        }
                      />
                    </View>
                    <View className="editor-field">
                      <Text className="field-label">说明文字</Text>
                      <Textarea
                        className="text-area editor-card__body"
                        value={card.body}
                        maxlength={240}
                        onInput={(event) =>
                          updateCard(index, { body: event.detail.value })
                        }
                      />
                    </View>
                    {card.type === "action" && __MOCK_MODE__ ? (
                      <View className="editor-field">
                        <Text className="field-label">点击动作</Text>
                        <Picker
                          mode="selector"
                          range={ACTION_NAMES}
                          value={Math.max(0, ACTIONS.indexOf(card.action ?? "publish-post"))}
                          onChange={(event) =>
                            updateCard(index, {
                              action:
                                ACTIONS[Number(event.detail.value)] ?? "publish-post",
                            })
                          }
                        >
                          <View className="editor-select">
                            <Text>
                              {
                                ACTION_NAMES[
                                  Math.max(
                                    0,
                                    ACTIONS.indexOf(card.action ?? "publish-post"),
                                  )
                                ]
                              }
                            </Text>
                            <ArrowDown size={15} />
                          </View>
                        </Picker>
                      </View>
                    ) : null}
                    {!__MOCK_MODE__ && card.type === "action" ? <>
                      <LiveActionFields card={card as unknown as BackendCommunityCard} resources={liveResources}
                        update={(patch) => updateCard(index, patch as unknown as Partial<CommunityCard>)} />
                      <LiveActionAssist id={communityId} pageKey={pageKey} card={card as unknown as BackendCommunityCard}
                        apply={(patch) => updateCard(index, patch as unknown as Partial<CommunityCard>)} />
                    </> : null}
                    {!__MOCK_MODE__ ? <LiveBindingFields card={card as unknown as BackendCommunityCard} resources={liveResources}
                      id={communityId} pageKey={pageKey} update={(patch) => updateCard(index, patch as unknown as Partial<CommunityCard>)} /> : null}
                    {__MOCK_MODE__ ? (
                      <>
                      <label className="editor-field field-label">卡片宽度
                        <select className="text-input" value={card.span ?? "cell"}
                          onChange={(event) => updateCard(index, { span: event.target.value === "full" ? "full" : "cell" })}>
                          <option value="cell">随布局</option><option value="full">整行</option>
                        </select>
                      </label>
                      {card.type === "data" && <CardBindingFields card={card} communityId={communityId} resources={resources}
                        update={(patch) => updateCard(index, patch)} />}
                      <label className="editor-field">
                        <input type="checkbox" checked={card.enabled !== false}
                          onChange={(event) => updateCard(index, { enabled: event.target.checked })} /> 显示此卡片
                      </label>
                      </>
                    ) : null}
                    {issues.filter(({ path }) => path.startsWith(`cards.${index}.`)).map(({ path, message }) =>
                      <p key={path} className="form-error" role="alert">{path} · {message}</p>)}
                  </View>
                ))}
              </View>

              {schema.cards.length < 8 ? (
                <View className="editor-add-row">
                  {CARD_TYPES.map((type, index) => (
                    <button
                      type="button"
                      key={type}
                      className="editor-add-button"
                      onClick={() => addCard(type)}
                    >
                      <Plus size={14} />
                      {CARD_TYPE_NAMES[index]}
                    </button>
                  ))}
                </View>
              ) : null}
            </View>

            <label className="editor-field field-label">发布说明
              <input className="text-input" value={changeSummary} maxLength={255}
                onChange={(event) => setChangeSummary(event.target.value)} />
            </label>
            {error ? <p className="form-error" role="alert">{error}</p> : null}
            {issues.length > 0 && <div role="alert" className="form-error">
              <strong>请修正卡片配置</strong>
              <ul>{issues.map(({ path, message }, index) => <li key={`${path}:${index}`}>
                {path} · {message}
              </li>)}</ul>
            </div>}
          </fieldset>

          <View className="card-editor-preview">
            <View className="card-editor-preview__heading">
              <View>
                <Text className="card-editor-section__eyebrow">PREVIEW</Text>
                <Text className="card-editor-section__title">{previewSchema ? "生成草稿预览" : "发布效果预览"}</Text>
              </View>
              <View className="editor-preview-badge">
                <Eye size={14} />
                {memberPreview ? "成员视图" : "访客视图"}
              </View>
            </View>
            <div className="editor-preview-controls" aria-label="预览宽度">
              {[[0, "自适应"], [375, "手机"], [768, "平板"], [1440, "桌面"]].map(([width, label]) => (
                <button key={width} type="button" className="secondary-button" aria-pressed={width === viewport}
                  onClick={() => setViewport(Number(width))}>{label}</button>
              ))}
              {(!__MOCK_MODE__ || (previewSchema ?? schema).version === 2) && <label>
                <input type="checkbox" checked={memberPreview} onChange={(event) => setMemberPreview(event.target.checked)} />
                预览成员视图
              </label>}
            </div>
            <div className="card-preview-scroll" tabIndex={viewport ? 0 : undefined}>
            <div className="card-preview-frame" style={viewport ? { width: viewport } : undefined}>
              {!__MOCK_MODE__ ? <LiveEditorPreview schema={schema as unknown as BackendCommunityPageSchema}
                communityId={communityId} pageKey={pageKey} memberView={memberPreview}
                counts={{ memberCount: community.memberCount, postCount: community.postCount }} /> : <CommunityCardRenderer
                schema={previewSchema ?? schema}
                memberCount={community.memberCount}
                postCount={community.postCount}
                onAction={onPreviewAction}
                dataContext={__MOCK_MODE__ ? { communityId, pageKey, memberView: memberPreview } : undefined}
                preview
              />}
            </div>
            </div>

            <View className="editor-history">
              <View className="editor-history__heading">
                <History size={16} />
                <Text>版本历史</Text>
              </View>
              {pageState?.versions.length ? (
                <View className="editor-history__list">
                  {pageState.versions.map((version) => {
                    const isCurrent = version.versionNo === pageState.published?.versionNo;
                    return (
                      <View className="editor-version" key={version.id}>
                        <View>
                          <Text className="editor-version__name">
                            v{version.versionNo}
                            {isCurrent ? " · 当前" : version.publishedAt ? " · 曾发布" : " · 未发布"}
                          </Text>
                          <Text className="editor-version__meta">
                            {version.createdBy.displayName} · {fullDate(version.createdAt)}
                          </Text>
                          <Text className="editor-version__summary">
                            {version.changeSummary || "未填写变更说明"}
                          </Text>
                        </View>
                        <div className="editor-preview-controls">
                        <button type="button" className="text-button" disabled={versionPending || saving || publishing}
                          onClick={() => void compareVersion(version.id)} aria-label={`查看 v${version.versionNo} 差异`}>查看差异</button>
                        {!isCurrent && Boolean(version.publishedAt) ? (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => void rollback(version.id, version.versionNo)}
                            disabled={saving || publishing}
                          >
                            回滚
                          </button>
                        ) : null}
                        </div>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <Text className="editor-history__empty">发布后会在这里生成第一个版本。</Text>
              )}
              {versionPending ? <p role="status">正在读取版本</p> : null}
              {versionError ? <p role="alert" className="form-error">{versionError}</p> : null}
              {versionDetail ? <VersionChanges detail={versionDetail} /> : null}
            </View>
          </View>
        </View>
      ) : null}
    </PageFrame>
  );
}

function createCard(type: CommunityCardType): CommunityCard {
  const id = `card-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  if (type === "data") return { id, type, title: "帖子数据", body: "", action: null, binding: defaultBinding("posts") };
  if (type === "hero") {
    return {
      id,
      type,
      title: "一句新的社区介绍",
      body: "补充一段简短说明，让访客快速理解这里。",
      action: null,
    };
  }
  if (type === "stats") {
    return {
      id,
      type,
      title: "社区概览",
      body: "成员与帖子数据会实时更新。",
      action: null,
    };
  }
  if (type === "action") {
    return {
      id,
      type,
      title: "参与社区",
      body: "从这里进入你最需要的社区操作。",
      action: "browse-posts",
    };
  }
  return {
    id,
    type,
    title: "社区公告",
    body: "写下需要成员注意的一条信息。",
    action: null,
  };
}


function LiveActionFields({ card, resources, update }: {
  card: BackendCommunityCard; resources?: LiveBindingResources; update: (patch: Partial<BackendCommunityCard>) => void;
}) {
  return <>
    <label className="editor-field field-label">点击动作
      <select className="text-input" value={card.action ?? "browse-posts"} onChange={(event) =>
        update({ action: event.target.value as CommunityCardAction, actionParams: undefined })}>
        <option value="browse-posts">浏览帖子</option><option value="publish-post">发布帖子</option>
        <option value="join-community">加入社区</option><option value="view-post">查看指定帖子</option>
        <option value="refresh" disabled={!card.binding}>刷新数据</option><option value="filter-posts">筛选到指定分区</option>
      </select>
    </label>
    {(card.action === "filter-posts" || card.action === "publish-post") ? <label className="editor-field field-label">目标分区
      <select className="text-input" value={card.actionParams?.sectionId ?? ""} onChange={(event) =>
        update({ actionParams: { sectionId: Number(event.target.value) || undefined } })}>
        <option value="">{card.action === "publish-post" ? "默认分区" : "选择分区"}</option>
        {resources?.sections.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label> : null}
    {card.action === "view-post" ? <label className="editor-field field-label">目标帖子编号
      <input className="text-input" type="number" min={1} value={card.actionParams?.postId ?? ""} onChange={(event) =>
        update({ actionParams: { postId: Number(event.target.value) || undefined } })} />
    </label> : null}
  </>;
}
