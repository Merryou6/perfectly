import type { CommunityAnnouncement, PageResult, PublishCommunityAnnouncementInput } from "@perfectly/contracts";
import { request } from "./request";

export const communityAnnouncementsApi = {
  list: (id: number, page: number, signal: AbortSignal) => request<PageResult<CommunityAnnouncement>>({
    path: `/communities/${id}/announcements?page=${page}&pageSize=5`, auth: true, signal,
  }),
  publish: (id: number, data: PublishCommunityAnnouncementInput) => request<CommunityAnnouncement>({
    path: `/communities/${id}/announcements`, method: "POST", auth: true, data,
  }),
};
