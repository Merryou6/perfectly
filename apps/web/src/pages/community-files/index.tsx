import { useEffect, useRef, useState } from "react";
import Taro, { useRouter } from "@tarojs/taro";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { driveApi, driveAvailable } from "@/services/drive";
import { useAuthStore } from "@/store/auth";
import type { DriveFile } from "@perfectly/contracts";
import "./index.css";

export default function CommunityFilesPage() {
  const { params } = useRouter();
  const { token, user } = useAuthStore();
  const communityId = Number(params.communityId || 1);
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const load = async () => { try { setError(""); setFiles((await driveApi.list(communityId)).items); } catch (err) { setError(err instanceof Error ? err.message : "云盘加载失败"); } };
  useEffect(() => { if (token) void load(); }, [token, communityId]);
  if (!driveAvailable) return <PageFrame><PageState kind="error" title="云盘服务尚未接入" /></PageFrame>;
  const upload = async (file: File) => { setBusy(true); try { await driveApi.upload(communityId, file, new AbortController().signal, () => {}); await load(); } catch (err) { setError(err instanceof Error ? err.message : "上传失败"); } finally { setBusy(false); } };
  return <PageFrame className="drive-page"><header className="drive-header"><button className="secondary-button" onClick={() => Taro.navigateBack()}>返回</button><h1>社区云盘</h1>{token ? <button className="primary-button" disabled={busy} onClick={() => input.current?.click()}>上传文件</button> : <button className="secondary-button" onClick={() => void Taro.navigateTo({ url: "/pages/login/index" })}>登录后上传</button>}<input ref={input} hidden type="file" onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void upload(file); event.currentTarget.value = ""; }} /></header>{error ? <p className="form-error" role="alert">{error}<button className="text-button" onClick={() => void load()}>重试</button></p> : null}<ul className="drive-list">{files.map((file) => <li key={file.id}><div><strong>{file.name}</strong><span>{file.kind} · {Math.ceil(file.size / 1024)} KB · {file.uploadedBy.displayName}</span></div><button className="secondary-button" onClick={async () => { try { const result = await driveApi.download(file.id); window.open(result.url, "_blank"); } catch (err) { setError(err instanceof Error ? err.message : "下载失败"); } }}>下载</button>{token && user?.id === file.uploadedBy.id ? <button className="text-button" onClick={async () => { await driveApi.remove(communityId, file.id); await load(); }}>删除</button> : null}</li>)}</ul>{!files.length && !error ? <p className="empty-state">当前社区还没有公开文件。</p> : null}</PageFrame>;
}
