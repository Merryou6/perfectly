import type { EditMemberProfileInput, OwnMemberProfile, PublicMemberProfile } from "@perfectly/contracts";
import { request } from "./request";

export const memberProfileApi = {
  get: (id: number, signal?: AbortSignal) => request<PublicMemberProfile>({ path: "/users/" + id + "/profile", auth: true, signal }),
  own: (signal?: AbortSignal) => request<OwnMemberProfile>({ path: "/users/me/profile", auth: true, signal }),
  save: (profile: EditMemberProfileInput, images: { avatar?: File; cover?: File }, signal?: AbortSignal) => {
    const data = new FormData();
    data.set("profile", JSON.stringify(profile));
    if (images.avatar) data.set("avatar", images.avatar);
    if (images.cover) data.set("cover", images.cover);
    return request<OwnMemberProfile>({ path: "/users/me/profile", method: "PATCH", auth: true, data, signal });
  },
  pin: (postId: number | null, signal?: AbortSignal) => request<PublicMemberProfile>({
    path: "/users/me/profile/pin", method: "PATCH", auth: true, data: { postId }, signal,
  }),
};
