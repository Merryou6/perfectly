import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Taro from "@tarojs/taro";
import { ArrowLeft, ChevronDown, ImagePlus, Plus, X } from "lucide-react";
import type { MemberGender, OwnMemberProfile } from "@perfectly/contracts";
import { DropdownSelect } from "@/components/DropdownSelect";
import { PollDeadlinePicker } from "@/components/special-posts/PollDeadlinePicker";
import { MemberProfileHero } from "@/components/MemberProfileHero";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { SessionState } from "@/components/SessionState";
import { useAdminRead } from "@/components/management/AdminUi";
import { memberProfileApi } from "@/services/member-profile";
import { backOrHome, confirmAction, EDIT_PROFILE_PATH, memberProfilePath, useSignedInRoute } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { characterCount } from "@/utils/account";
import { genderLabels, latestBirthDate, maxBioLength, maxInterestLength, maxInterests, profileImageLimit, profileImageTypes, profileFieldError } from "@/utils/member-profile";
import { ProfileImageCrop, useObjectUrl, type ImageKind } from "./ProfileImageCrop";
import "./index.css";

const genderOptions = [
  { value: "", label: "不填写" },
  { value: "FEMALE", label: genderLabels.FEMALE },
  { value: "MALE", label: genderLabels.MALE },
  { value: "OTHER", label: genderLabels.OTHER },
] as const;

export default function ProfileEditPage() {
  const signedIn = useSignedInRoute(EDIT_PROFILE_PATH);
  const id = useAuthStore((state) => state.user?.id);
  return <PageFrame className="profile-editor"><main className="profile-editor__layout">
    {signedIn && id ? <LoadProfile key={id} id={id} /> : <SessionState allowSwitch />}
  </main></PageFrame>;
}

function EditorHeader({ dirty = false, pending = false }) {
  const back = async () => {
    if (!dirty || await confirmAction({ title: "放弃主页修改？", content: "离开后，尚未保存的资料和图片将丢失。",
      cancelText: "继续编辑", confirmText: "放弃修改" })) backOrHome();
  };
  return <header className="profile-editor__header">
    <button type="button" className="icon-button secondary-button" disabled={pending} onClick={() => void back()} aria-label="返回"><ArrowLeft size={19} aria-hidden="true" /></button>
    <h1>编辑主页</h1>
  </header>;
}

function LoadProfile({ id }: { id: number }) {
  const result = useAdminRead((signal) => memberProfileApi.own(signal), [id]);
  if (result.data) return <ProfileForm profile={result.data} />;
  return <><EditorHeader />{result.loading ? <PageState kind="loading" message="正在加载主页资料" />
    : <PageState kind="error" title="主页资料没有加载出来" message={result.error} retry={result.retry} />}</>;
}

function ProfileForm({ profile }: { profile: OwnMemberProfile }) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio ?? "");
  const [birthDate, setBirthDate] = useState(profile.birthDate ?? "");
  const [gender, setGender] = useState<MemberGender | null>(profile.gender ?? null);
  const [interests, setInterests] = useState(profile.interests);
  const [interest, setInterest] = useState("");
  const [pictures, setPictures] = useState<Partial<Record<ImageKind, File | null>>>({});
  const [crop, setCrop] = useState<{ id: number; kind: ImageKind; file: File }>();
  const cropSeq = useRef(0);
  const [pending, setPending] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<ReturnType<typeof profileFieldError>>();
  const [pictureError, setPictureError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const dirty = displayName !== profile.displayName || bio !== (profile.bio ?? "") || birthDate !== (profile.birthDate ?? "") ||
    gender !== (profile.gender ?? null) || Boolean(interest.trim()) || interests.length !== profile.interests.length || interests.some((tag, i) => tag !== profile.interests[i]) ||
    pictures.avatar !== undefined || pictures.cover !== undefined;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    if (invalid) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [invalid]);
  const [interestError, setInterestError] = useState("");
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);
  const avatarPreview = useObjectUrl(pictures.avatar);
  const coverPreview = useObjectUrl(pictures.cover);

  const choose = (kind: ImageKind, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!profileImageTypes.includes(file.type) || file.size > profileImageLimit || !file.size) {
      setPictureError("请选择不超过 5 MiB 的 JPEG、PNG 或 WebP 图片");
      return;
    }
    setError("");
    setPictureError("");
    setCrop({ id: ++cropSeq.current, kind, file });
  };

  const addInterest = () => {
    const tag = interest.trim();
    if (!tag) return;
    if (interests.includes(tag)) { setInterestError("这个兴趣已添加"); return; }
    if (interests.length >= maxInterests || characterCount(tag) > maxInterestLength) { setInterestError("最多填写 5 个兴趣，每个最多 16 字"); return; }
    setInterests((items) => [...items, tag]);
    setInterest("");
    setInterestError("");
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (request.current) return;
    const tag = interest.trim();
    const input = { displayName: displayName.trim(), bio: bio.trim(), birthDate: birthDate || null, gender,
      interests: tag && !interests.includes(tag) ? [...interests, tag] : interests,
      removeAvatar: pictures.avatar === null, removeCover: pictures.cover === null };
    const issue = profileFieldError(input);
    setInvalid(issue);
    setInterestError("");
    setError("");
    if (issue) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    try {
      const saved = await memberProfileApi.save(input, { avatar: pictures.avatar ?? undefined, cover: pictures.cover ?? undefined }, controller.signal);
      const { user, setUser } = useAuthStore.getState();
      if (user?.id !== saved.id) return;
      const { displayName: name, avatarUrl, avatarFileId } = saved;
      setUser({ ...user, displayName: name, avatarUrl, avatarFileId });
      void Taro.showToast({ title: "主页已保存", icon: "none" });
      if (Taro.getCurrentPages().length > 1) void Taro.navigateBack();
      else void Taro.redirectTo({ url: memberProfilePath(saved.id) });
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "主页保存失败");
    } finally {
      request.current = undefined;
      if (!controller.signal.aborted) setPending(false);
    }
  };

  const preview = { ...profile, displayName: displayName.trim() || profile.displayName, bio, interests, gender,
    birthday: birthDate ? birthDate.slice(5) : null,
    avatarUrl: pictures.avatar === null ? null : profile.avatarUrl,
    avatarFileId: pictures.avatar === null ? null : profile.avatarFileId,
    coverUrl: pictures.cover === null ? null : profile.coverUrl,
    coverFileId: pictures.cover === null ? null : profile.coverFileId };
  const hasAvatar = Boolean(pictures.avatar || (pictures.avatar !== null && (profile.avatarUrl || profile.avatarFileId)));
  const hasCover = Boolean(pictures.cover || (pictures.cover !== null && (profile.coverUrl || profile.coverFileId)));
  return <><EditorHeader dirty={dirty} pending={pending} />
  <div className="profile-editor__columns">
    <aside className={previewOpen ? "profile-editor__preview is-open" : "profile-editor__preview"} aria-labelledby="preview-heading">
      <h2 id="preview-heading">公开主页预览</h2>
      <button type="button" className="secondary-button profile-editor__preview-toggle" aria-expanded={previewOpen}
        aria-controls="profile-preview" onClick={() => setPreviewOpen((open) => !open)}>
        公开主页预览<ChevronDown size={16} aria-hidden="true" />
      </button>
      <div id="profile-preview"><MemberProfileHero profile={preview} avatarPreview={avatarPreview} coverPreview={coverPreview} preview /></div>
    </aside>
    <form ref={form} className="profile-editor__form" onInput={() => setInvalid(undefined)} onSubmit={save} noValidate aria-busy={pending}>
      <fieldset disabled={pending}>
        <div className="profile-editor__images">
          {(["avatar", "cover"] as const).map((kind) => {
            const label = kind === "avatar" ? "头像" : "封面";
            const present = kind === "avatar" ? hasAvatar : hasCover;
            return <div className="profile-editor__image" key={kind}>
              <label className="secondary-button profile-editor__picker"><ImagePlus size={16} aria-hidden="true" />上传{label}
                <input type="file" aria-label={"上传" + label} accept={profileImageTypes.join(",")} onChange={(event) => choose(kind, event)} />
              </label>
              {present ? <button type="button" className="text-button" aria-label={"移除" + label}
                onClick={() => setPictures((current) => ({ ...current, [kind]: null }))}>移除</button> : null}
            </div>;
          })}
          <p className="muted profile-editor__hint">JPEG、PNG 或 WebP，单张最多 5 MiB</p>
        </div>
        {pictureError && <p role="alert" className="form-error">{pictureError}</p>}
        <dl className="profile-editor__account-id"><dt>用户ID</dt><dd>{profile.id}</dd></dl>
        <label className="profile-editor__field">昵称<input className="text-input" value={displayName} required maxLength={64}
          aria-invalid={invalid?.field === "displayName"} aria-describedby={invalid?.field === "displayName" ? "nickname-error" : undefined} onChange={(event) => setDisplayName(event.target.value)} /></label>
        {invalid?.field === "displayName" && <p id="nickname-error" className="form-error" role="alert">{invalid.message}</p>}
        <div className="profile-editor__facts">
          <PollDeadlinePicker label="生日" title="选择生日" hint="公开主页只显示月日" mode="date"
            showYearMonth minDate="1000-01-01" maxDate={latestBirthDate()} value={birthDate} onChange={setBirthDate} disabled={pending} />
          <div className="profile-editor__field">
            <label htmlFor="profile-gender">性别</label>
            <DropdownSelect id="profile-gender" label="性别" options={genderOptions} value={gender ?? ""}
              disabled={pending} onChange={(value) => setGender(value || null)} />
          </div>
        </div>
        {(invalid?.field === "gender" || invalid?.field === "birthDate") && <p className="form-error" role="alert">{invalid.message}</p>}
        <label className="profile-editor__field"><span className="profile-editor__label">个人简介 <span className="muted">{characterCount(bio)} / {maxBioLength}</span></span>
          <textarea className="text-input" aria-invalid={invalid?.field === "bio"} aria-describedby={invalid?.field === "bio" ? "bio-error" : undefined} rows={3} value={bio} maxLength={320} onChange={(event) => setBio(event.target.value)} /></label>
        {invalid?.field === "bio" && <p id="bio-error" className="form-error" role="alert">{invalid.message}</p>}
        <div className="profile-editor__field">
          <label htmlFor="profile-interest">兴趣 <span className="muted">{interests.length} / {maxInterests}</span></label>
          {interests.length ? <ul className="profile-editor__tags">{interests.map((tag) => <li key={tag}>{tag}
            <button type="button" aria-label={"移除兴趣 " + tag} onClick={() => { setInterests((items) => items.filter((item) => item !== tag)); setInterestError(""); }}><X size={13} aria-hidden="true" /></button>
          </li>)}</ul> : null}
          <div className="profile-editor__interest-input">
            <input id="profile-interest" aria-invalid={Boolean(interestError || invalid?.field === "interests")}
              aria-describedby={interestError || invalid?.field === "interests" ? "interest-error" : undefined} className="text-input" value={interest} maxLength={maxInterestLength * 2} disabled={interests.length >= maxInterests}
              onChange={(event) => { setInterest(event.target.value); setInterestError(""); }}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); addInterest(); } }} />
            <button type="button" className="secondary-button" onClick={addInterest} disabled={!interest.trim() || interests.length >= maxInterests}>
              <Plus size={16} aria-hidden="true" />添加
            </button>
          </div>
          {interestError || invalid?.field === "interests" ? <p id="interest-error" className="form-error" role="alert">{interestError || invalid?.message}</p> : null}
        </div>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <div className="profile-editor__actions">
          <button type="button" className="secondary-button" onClick={backOrHome}>取消</button>
          <button type="submit" className="primary-button">{pending ? "正在保存" : "保存资料"}</button>
        </div>
      </fieldset>
    </form>
    {crop ? <ProfileImageCrop key={crop.id} kind={crop.kind} file={crop.file} onCancel={() => setCrop((current) => current?.id === crop.id ? undefined : current)} onApply={(image) => {
      const activeId = crop.id;
      const activeKind = crop.kind;
      setPictures((current) => ({ ...current, [activeKind]: image }));
      setPreviewOpen(true);
      setCrop((current) => current?.id === activeId ? undefined : current);
    }} /> : null}
  </div></>;
}
