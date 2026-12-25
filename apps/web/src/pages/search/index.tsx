import { DropdownSelect } from "@/components/DropdownSelect";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Taro, { useRouter } from "@tarojs/taro";
import type { CommunityDetail, CommunitySummary, ListPostsQuery, Post, PostTagOptions } from "@perfectly/contracts";
import { ArrowLeft, Search } from "lucide-react";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { PostResults } from "@/components/PostResults";
import { TagChoices } from "@/components/PostTags";
import { PollDeadlinePicker } from "@/components/special-posts/PollDeadlinePicker";
import { communitiesApi, listAllCommunities, postExtensionsApi } from "@/services/api";
import { backOrHome } from "@/services/navigation";
import "./index.css";

const emptyFilters = { keyword: "", communityId: 0, sectionId: 0, tagIds: [] as number[], dateFrom: "", dateTo: "" };

function readInitialKeyword(raw?: string) {
  if (!raw) return "";
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

function openPost(post: Post) {
  void Taro.navigateTo({ url: `/pages/post-detail/index?id=${post.id}` });
}

export default function SearchPage() {
  return (
    <PageFrame className="search-page">
      <main className="post-list-page">
        <header className="post-list-page__header">
          <button type="button" className="icon-button raised-surface search-back" aria-label="返回" onClick={backOrHome}>
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <h1>检索帖子</h1>
        </header>
        <SearchForm />
      </main>
    </PageFrame>
  );
}

function SearchForm() {
  const { params } = useRouter();
  const [filters, setFilters] = useState(() => {
    const keyword = readInitialKeyword(params.keyword);
    return keyword ? { ...emptyFilters, keyword } : emptyFilters;
  });
  const [applied, setApplied] = useState<ListPostsQuery>(() => {
    const keyword = readInitialKeyword(params.keyword);
    return keyword ? { keyword } : {};
  });
  const [directory, setDirectory] = useState<CommunitySummary[] | null>(null);
  const [directoryError, setDirectoryError] = useState("");
  const [communityOptions, setCommunityOptions] = useState<{ detail: CommunityDetail; tags: PostTagOptions } | null>(null);
  const [optionsError, setOptionsError] = useState("");
  const [directoryAttempt, setDirectoryAttempt] = useState(0);
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [formError, setFormError] = useState("");
  const readPage = useCallback((page: number, pageSize: number) =>
    postExtensionsApi.search({ ...applied, page, pageSize }), [applied]);

  useEffect(() => {
    let current = true;
    setDirectoryError("");
    void listAllCommunities().then(
      (items) => { if (current) setDirectory(items); },
      (error: Error) => { if (current) setDirectoryError(error.message); },
    );
    return () => { current = false; };
  }, [directoryAttempt]);

  useEffect(() => {
    const id = filters.communityId;
    if (!id) return;
    let current = true;
    setOptionsError("");
    void Promise.all([communitiesApi.get(id), postExtensionsApi.tags(id)]).then(
      ([detail, tags]) => { if (current) setCommunityOptions({ detail, tags }); },
      (error: Error) => { if (current) setOptionsError(error.message); },
    );
    return () => { current = false; };
  }, [filters.communityId, optionsAttempt]);

  const change = (update: Partial<typeof filters>) => {
    setFilters((current) => ({ ...current, ...update }));
    setFormError("");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { keyword, communityId, sectionId, tagIds, dateFrom, dateTo } = filters;
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setFormError("截止日期不能早于起始日期");
      return;
    }
    setApplied({
      keyword: keyword.trim() || undefined, communityId: communityId || undefined,
      sectionId: sectionId || undefined, tagIds, dateFrom: dateFrom || undefined, dateTo: dateTo || undefined,
    });
  };

  const chooseCommunity = (id: number) => {
    change({ communityId: id, sectionId: 0, tagIds: [] });
    setCommunityOptions(null);
    setOptionsError("");
  };

  const clear = () => {
    chooseCommunity(0);
    setFilters(emptyFilters);
    setApplied({});
  };

  const options = communityOptions?.detail.id === filters.communityId ? communityOptions : null;
  return (
    <>
      <form className="post-search-form" onSubmit={submit}>
        <label className="post-search-keyword">
          <span className="field-label">关键词</span>
          <div className="post-search-keyword__field">
            <Search className="post-search-keyword__icon" size={17} aria-hidden="true" />
            <input className="text-input" type="search" value={filters.keyword} maxLength={100}
              placeholder="搜索标题或正文" onChange={(event) => change({ keyword: event.target.value })} />
          </div>
        </label>
        <label>
          <span className="field-label">社区</span>
          <DropdownSelect
            label="社区"
            value={filters.communityId}
            disabled={!directory}
            options={[
              { value: 0, label: "全部社区" },
              ...(directory?.map(({ id, name }) => ({ value: id, label: name })) ?? []),
            ]}
            onChange={chooseCommunity}
          />
        </label>
        <label>
          <span className="field-label">分区</span>
          <DropdownSelect
            label="分区"
            value={filters.sectionId}
            disabled={!options}
            options={[
              { value: 0, label: "全部分区" },
              ...(options?.detail.sections.map(({ id, name }) => ({ value: id, label: name })) ?? []),
            ]}
            onChange={(nextValue) => change({ sectionId: nextValue })}
          />
        </label>
        {directoryError ? (
          <div className="post-search-feedback">
            <span role="alert">{directoryError}</span>
            <button type="button" className="text-button" onClick={() => setDirectoryAttempt(directoryAttempt + 1)}>重试社区列表</button>
          </div>
        ) : !directory ? <p className="post-search-feedback" role="status">正在加载社区列表</p> : null}
        <PollDeadlinePicker label="开始日期" title="选择开始日期" hint="北京时间 · 可留空" mode="date"
          value={filters.dateFrom} onChange={(dateFrom) => change({ dateFrom })} disabled={false} />
        <PollDeadlinePicker label="截止日期" title="选择截止日期" hint="北京时间 · 可留空" mode="date"
          value={filters.dateTo} onChange={(dateTo) => change({ dateTo })} disabled={false} />
        <p className="post-search-hint">按北京时间筛选，包含起止日期。</p>
        <fieldset className="post-search-tags">
          <legend className="field-label">标签</legend>
          {options ? <TagChoices options={options.tags.items} selected={filters.tagIds} onChange={(tagIds) => change({ tagIds })} />
            : optionsError ? (
              <div className="post-search-feedback">
                <span role="alert">{optionsError}</span>
                <button type="button" className="text-button" onClick={() => setOptionsAttempt(optionsAttempt + 1)}>重试分区和标签</button>
              </div>
            ) : filters.communityId ? <p className="post-search-hint" role="status">正在加载分区和标签</p>
              : <p className="post-search-hint">选择社区后可筛选分区和标签。</p>}
          {options?.tags.items.length ? <p className="post-tags-hint">同时选择多个标签时，帖子须包含全部所选标签。</p> : null}
        </fieldset>
        {formError ? <div className="form-error post-search-hint" role="alert">{formError}</div> : null}
        <div className="post-search-actions">
          <button className="primary-button" type="submit"><Search size={16} aria-hidden="true" />搜索</button>
          <button className="secondary-button" type="button" onClick={clear}>清空筛选</button>
        </div>
      </form>
      <PostResults label="检索结果" empty="没有符合条件的帖子" readPage={readPage} onOpen={openPost} />
    </>
  );
}
