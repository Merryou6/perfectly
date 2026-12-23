import { useState, type ReactNode } from "react";
import type { PublicMemberProfile } from "@perfectly/contracts";
import { genderLabels, profileImageUrl } from "@/utils/member-profile";
import { Avatar } from "./Avatar";
import { useMediaResource } from "./media/useMediaResource";
import "./MemberProfileHero.css";

export function MemberProfileHero({ profile, actions, avatarPreview, coverPreview, preview = false }: {
  profile: PublicMemberProfile;
  actions?: ReactNode;
  avatarPreview?: string;
  coverPreview?: string;
  preview?: boolean;
}) {
  const [failedCover, setFailedCover] = useState("");
  const coverFile = useMediaResource(profile.coverFileId ?? undefined, "original", true, 0, true);
  const cover = coverPreview || coverFile?.url || profileImageUrl(profile.coverUrl);
  const birthday = profile.birthday?.split("-").map(Number);
  const Name = preview ? "h3" : "h1";
  return <section className="member-hero" aria-label={preview ? "主页外观" : undefined}>
    <div className="member-hero__cover" aria-hidden="true">
      {cover && cover !== failedCover ? <img src={cover} alt="" onError={() => setFailedCover(cover)} referrerPolicy="no-referrer" /> : null}
    </div>
    <div className="member-hero__body">
      <div className="member-hero__top">
        <div className="member-hero__avatar">
          {avatarPreview ? <img src={avatarPreview} alt="" /> :
            <Avatar name={profile.displayName} src={profile.avatarUrl} fileId={profile.avatarFileId} size="large" />}
        </div>
        {actions ? <div className="member-hero__actions">{actions}</div> : null}
      </div>
      <Name className="member-hero__name">{profile.displayName}</Name>
      <p className="member-hero__handle"><span>@{profile.username}</span><span>用户ID {profile.id}</span></p>
      {birthday || profile.gender ? <ul className="member-hero__facts" aria-label="基本资料">
        {birthday ? <li>生日 {birthday[0]}月{birthday[1]}日</li> : null}
        {profile.gender ? <li>性别 {genderLabels[profile.gender]}</li> : null}
      </ul> : null}
      {profile.bio ? <p className="member-hero__bio">{profile.bio}</p> : null}
      {profile.interests.length ? <ul className="member-hero__interests" aria-label="兴趣">
        {profile.interests.map((interest) => <li key={interest}>{interest}</li>)}
      </ul> : null}
    </div>
  </section>;
}
