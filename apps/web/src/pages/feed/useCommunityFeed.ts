import { useEffect, useRef, useState } from "react";
import type { CommunityDetail, Post, PublishedCommunityPage } from "@perfectly/contracts";
import { cardsApi, communitiesApi, postsApi } from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { ApiError } from "@/services/transport";
import { hasNextPage, mergePages } from "@/utils/pagination";

const POST_PAGE_SIZE = 20;

function fetchPosts(communityId: number, sectionId: number | null, page: number) {
  return postsApi.list({ communityId, sectionId: sectionId ?? undefined, page, pageSize: POST_PAGE_SIZE });
}

export function useCommunityFeed(initialCommunityId: number | null, initialSectionId: number | null) {
  const [community, setCommunity] = useState<CommunityDetail | null>(null);
  const [selectedId, setSelectedId] = useState(initialCommunityId);
  const [sectionId, setSectionId] = useState(initialSectionId);
  const [storedCardPage, setCardPage] = useState<PublishedCommunityPage | null>(null);
  const token = useAuthStore((state) => state.token);
  const [cardToken, setCardToken] = useState(token);
  const cardPage = token === cardToken ? storedCardPage : null;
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
  const selection = useRef({ communityId: initialCommunityId, sectionId: initialSectionId });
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
    setCardPage(null);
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

  const loadCommunity = async (id: number, targetSection: number | null, refresh = false) => {
    const request = ++communityRequest.current;
    const requestToken = useAuthStore.getState().token;
    const previousPostRequest = postRequest.current;
    selection.current = { communityId: id, sectionId: targetSection };
    setSelectedId(id);
    setSectionId(targetSection);
    setError(null);
    if (!refresh) {
      clearPosts();
      setLoading(true);
      setCommunity(null);
      setCardPage(null);
      setListLoading(false);
    }
    try {
      const detail = await communitiesApi.get(id);
      if (request !== communityRequest.current || requestToken !== useAuthStore.getState().token) return;
      setCommunity(detail);
      if (!detail.canReadContent) {
        clearPosts();
        setCardPage(null);
        setListLoading(false);
        return;
      }
      const latestSection = selection.current.sectionId;
      if (!refresh || previousPostRequest === postRequest.current ||
          (latestSection !== null && !detail.sections.some(({ id }) => id === latestSection))) {
        void readPosts(detail, latestSection, refresh);
      }
      const cardViewer = useAuthStore.getState().token;
      void cardsApi.published(id, "home").then(
        (page) => {
          if (request === communityRequest.current && cardViewer === useAuthStore.getState().token) {
            setCardToken(cardViewer);
            setCardPage(page);
          }
        },
        () => { if (request === communityRequest.current && !refresh) setCardPage(null); },
      );
    } catch (err) {
      if (request !== communityRequest.current) return;
      const unavailable = err instanceof ApiError && err.statusCode === 404;
      if (unavailable || !refresh) {
        clearPosts();
        setCommunity(null);
        setCardPage(null);
      }
      setError({ unavailable, message: err instanceof Error ? err.message : "社区内容加载失败" });
    } finally {
      if (request === communityRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (!selection.current.communityId || token === cardToken) return;
    void loadCommunity(selection.current.communityId, selection.current.sectionId);
  }, [token]);

  const selectSection = (id: number | null) => {
    if (!community || id === selection.current.sectionId) return;
    selection.current = { communityId: community.id, sectionId: id };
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
    community, selectedId, sectionId, cardPage, posts, postTotal, hasMorePosts, loading,
    listLoading, loadingMore, error, postError, refreshFailed, sectionUnavailable, selection,
    loadCommunity, selectSection, retryPosts, loadMore,
  };
}
