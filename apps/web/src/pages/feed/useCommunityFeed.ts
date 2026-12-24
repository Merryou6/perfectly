import { useEffect, useRef, useState } from "react";
import type { CommunityDetail, Post, DecorationView } from "@perfectly/contracts";
import { decorationApi } from "@/services/decoration";
import { communitiesApi, postsApi } from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { ApiError } from "@/services/transport";
import { hasNextPage, mergePages } from "@/utils/pagination";

const POST_PAGE_SIZE = 20;

function fetchPosts(communityId: number, sectionId: number | null, page: number) {
  return postsApi.list({ communityId, sectionId: sectionId ?? undefined, page, pageSize: POST_PAGE_SIZE });
}

export function useCommunityFeed(initialCommunityId: number | null, initialSectionId: number | null, initialPageKey?: string) {
  const [community, setCommunity] = useState<CommunityDetail | null>(null);
  const [selectedId, setSelectedId] = useState(initialCommunityId);
  const [sectionId, setSectionId] = useState(initialSectionId);
  const token = useAuthStore(state => state.token);
  const [viewerToken,setViewerToken] = useState(token);
  const [pageKey,setPageKey] = useState(initialPageKey);
  const [pageError,setPageError] = useState("");
  const [current,setCurrent] = useState<DecorationView>();
  const view = current?.communityId === community?.id && token === viewerToken ? current : undefined;
  const [posts, setPosts] = useState<Post[]>([]);
  const [postTotal, setPostTotal] = useState(0);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [loading, setLoading] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<{ message: string; unavailable: boolean } | null>(null);
  const [postError, setPostError] = useState("");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [sectionUnavailable, setSectionUnavailable] = useState(false);
  const selection = useRef({ communityId: initialCommunityId, sectionId: initialSectionId, pageKey:initialPageKey });
  const communityRequest = useRef(0);
  const postRequest = useRef(0);
  const loadedPage = useRef(0);
  const loadingMoreRef = useRef(false);
  const refreshInProgress = useRef(false);

  useEffect(() => () => {
    communityRequest.current += 1;
    postRequest.current += 1;
  }, []);

  const clearPosts = () => {
    ++postRequest.current;
    loadedPage.current = 0;
    refreshInProgress.current = false;
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setPosts([]);
    setPostTotal(0);
    setHasMorePosts(false);
    setPostError("");
    setRefreshFailed(false);
    setSectionUnavailable(false);
  };

  const markPostsUnavailable = (section: number | null, message: string) => {
    if (section !== null) {
      setSectionUnavailable(true);
      return;
    }
    setCommunity(null);
    setCurrent(undefined);
    setPosts([]);
    setError({ unavailable: true, message });
  };

  const readPosts = async (detail: CommunityDetail, targetSection: number | null, refresh = false) => {
    const request = ++postRequest.current;
    if (targetSection !== null && !detail.sections.some(({ id }) => id === targetSection)) {
      clearPosts();
      setSectionUnavailable(true);
      setListLoading(false);
      return;
    }
    const pageCount = refresh ? Math.max(1, loadedPage.current) : 1;
    refreshInProgress.current = refresh;
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setListLoading(!refresh || loadedPage.current === 0);
    setSectionUnavailable(false);
    setPostError("");
    setRefreshFailed(false);
    try {
      const first = await fetchPosts(detail.id, targetSection, 1);
      if (request !== postRequest.current) return;
      const remainingPages = Math.min(pageCount, Math.ceil(first.total / first.pageSize));
      const pages = await Promise.all(Array.from({ length: Math.max(0, remainingPages - 1) }, (_, index) =>
        fetchPosts(detail.id, targetSection, index + 2),
      ));
      if (request !== postRequest.current) return;
      const last = pages[pages.length - 1] ?? first;
      loadedPage.current = last.page;
      setPosts(mergePages([], [first, ...pages].flatMap(({ items }) => items).filter(({ status }) => status === "PUBLISHED")));
      setPostTotal(last.total);
      setHasMorePosts(hasNextPage(last));
    } catch (err) {
      if (request !== postRequest.current) return;
      if (err instanceof ApiError && err.statusCode === 404) {
        markPostsUnavailable(targetSection, err.message);
      } else {
        setPostError(err instanceof Error ? err.message : "帖子加载失败");
        setRefreshFailed(refresh);
      }
    } finally {
      if (request === postRequest.current) {
        refreshInProgress.current = false;
        setListLoading(false);
      }
    }
  };

  const loadCommunity = async (id: number, targetSection: number | null, refresh = false, key = selection.current.pageKey) => {
    if (targetSection !== null) key = "discussion";
    if (key === "announcements") key = "";
    const request = ++communityRequest.current;
    const requestToken = useAuthStore.getState().token;
    const previousPostRequest = postRequest.current;
    selection.current = { communityId: id, sectionId: targetSection, pageKey:key };
    const switching = !refresh && !!view && community?.id !== id;
    const selectContent = () => {
      setPageKey(key);
      setSectionId(targetSection);
      if (!refresh) { clearPosts(); setListLoading(false); }
    };
    setPageError("");
    setSelectedId(id);
    setError(null);
    if (!refresh) {
      setLoading(true);
      if (!switching) {
        selectContent();
        setCommunity(null);
        setCurrent(undefined);
      }
    }
    try {
      const detail = await communitiesApi.get(id);
      if (request !== communityRequest.current || requestToken !== useAuthStore.getState().token) return;
      if (switching && !detail.canReadContent) selectContent();
      if (!switching || !detail.canReadContent) setCommunity(detail);
      if (!detail.canReadContent) {
        clearPosts();
        setCurrent(undefined);
        setListLoading(false);
        return;
      }
      let response: DecorationView;
      try {
        response = await decorationApi(id).view(!key || key === "discussion" ? undefined : key);
      } catch (e) {
        if (request !== communityRequest.current || requestToken !== useAuthStore.getState().token) return;
        if (switching) { selectContent(); setCommunity(detail); }
        setCurrent(undefined);
        if (e instanceof ApiError && e.statusCode === 403 && e.communityAccessRequired) {
          setCommunity({...detail,canReadContent:false});clearPosts();
        } else setPageError(e instanceof ApiError && [403,404].includes(e.statusCode) ? "页面不可用" : e instanceof Error ? e.message : "页面加载失败");
        return;
      }
      if (request !== communityRequest.current || requestToken !== useAuthStore.getState().token) return;
      if (switching) { selectContent(); setCommunity(detail); }
      setCurrent(response); setViewerToken(requestToken);
      const latestSection = selection.current.sectionId;
      if ((key === "discussion" || response.damaged || response.versionId === null) &&
          (!refresh || previousPostRequest === postRequest.current || (latestSection !== null && !detail.sections.some(s=>s.id===latestSection)))) {
        void readPosts(detail,latestSection,refresh);
      }
    } catch (err) {
      if (request !== communityRequest.current || requestToken !== useAuthStore.getState().token) return;
      const unavailable = err instanceof ApiError && err.statusCode === 404;
      if (unavailable || !refresh) {
        clearPosts();
        setCommunity(null);
        setCurrent(undefined);
      }
      setError({ unavailable, message: err instanceof Error ? err.message : "社区内容加载失败" });
    } finally {
      if (request === communityRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (!selection.current.communityId || token === viewerToken) return;
    setViewerToken(token);
    void loadCommunity(selection.current.communityId, selection.current.sectionId);
  }, [token]);

  const selectSection = (id: number | null) => {
    if (!community || id === selection.current.sectionId) return;
    selection.current = { ...selection.current, sectionId: id };
    setSectionId(id);
    clearPosts();
    void readPosts(community, id);
  };

  const retryPosts = () => {
    if (community) void readPosts(community, selection.current.sectionId, loadedPage.current > 0);
  };

  const loadMore = async () => {
    if (!community || !hasMorePosts || loadingMoreRef.current || refreshInProgress.current || listLoading) return;
    const request = postRequest.current;
    const nextPage = loadedPage.current + 1;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setPostError("");
    setRefreshFailed(false);
    try {
      const result = await fetchPosts(community.id, selection.current.sectionId, nextPage);
      if (request !== postRequest.current) return;
      setPosts((current) => mergePages(current, result.items.filter(({ status }) => status === "PUBLISHED")));
      loadedPage.current = result.page;
      setPostTotal(result.total);
      setHasMorePosts(hasNextPage(result));
    } catch (err) {
      if (request === postRequest.current) {
        if (err instanceof ApiError && err.statusCode === 404) {
          markPostsUnavailable(selection.current.sectionId, err.message);
        } else {
          setPostError(err instanceof Error ? err.message : "更多帖子加载失败");
        }
      }
    } finally {
      if (request === postRequest.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  return {
    community, selectedId, sectionId, view, pageKey, pageError, posts, postTotal, hasMorePosts, loading,
    listLoading, loadingMore, error, postError, refreshFailed, sectionUnavailable, selection,
    loadCommunity, selectSection, retryPosts, loadMore,
  };
}
