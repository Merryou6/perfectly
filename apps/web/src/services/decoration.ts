import type { DecorationAction, DecorationAppearance, DecorationCandidate, DecorationData, DecorationDraftState, DecorationPreview, DecorationPreviewInput, DecorationRelease, DecorationResource, DecorationResourceKind, DecorationRevision, DecorationTarget, DecorationVersion, DecorationView, GenerateDecoration, PageResult, PublishDecoration, RollbackDecoration, SaveDecoration } from "@perfectly/contracts";
import { request } from "./request";
import { queryString } from "./api";
import type { DecorationUpload } from "@perfectly/contracts";

export function decorationApi(communityId: number) {
  const root = "/communities/" + communityId + "/decoration";
  const call = <T>(suffix: string, method: "GET"|"POST"|"DELETE"|"PUT", data?: unknown, signal?: AbortSignal) =>
    request<T>({ path: root+suffix, method, data, auth: true, signal });
  const path = (pageKey:string,blockId:string) => "/pages/"+encodeURIComponent(pageKey)+"/blocks/"+encodeURIComponent(blockId);
  return {
    uploadAsset:(file:File,uploadId:string,signal:AbortSignal,onProgress:(percent:number)=>void)=>{
      const data=new FormData();
      data.set("file",file);
      data.set("uploadId",uploadId);
      return request<DecorationUpload>({path:root+"/assets",method:"POST",data,auth:true,signal,onProgress});
    },
    assetStatus:(id:string,signal:AbortSignal)=>call<DecorationUpload>("/assets/"+encodeURIComponent(id),"GET",undefined,signal),
    view:(pageKey?: string, signal?: AbortSignal) => call<DecorationView>(queryString({pageKey}),"GET",undefined,signal),
    appearance:(sectionId?: number, signal?: AbortSignal)=>call<DecorationAppearance>("/appearance"+queryString({sectionId}),"GET",undefined,signal),
    data:(view:DecorationView,blockId:string,page:number,sectionId?:number,signal?:AbortSignal)=>call<DecorationData>(path(view.page.pageKey,blockId)+"/data"+queryString({versionId:view.versionId ?? "default",page,sectionId}),"GET",undefined,signal),
    action:(view:DecorationView,blockId:string,itemId?:string)=>call<DecorationTarget>(path(view.page.pageKey,blockId)+"/action","POST",{ versionId:view.versionId,itemId } satisfies DecorationAction),
    draft:(signal?:AbortSignal)=>call<DecorationDraftState>("/draft","GET",undefined,signal),
    save:(data:SaveDecoration)=>call<DecorationDraftState>("/draft","PUT",data),
    clear:(data:DecorationRevision)=>call<DecorationDraftState>("/draft","DELETE",data),
    publish:(data:PublishDecoration)=>call<DecorationDraftState>("/publish","POST",data),
    rollback:(data:RollbackDecoration)=>call<DecorationDraftState>("/rollback","POST",data),
    versions:(page:number,signal?:AbortSignal)=>call<PageResult<DecorationVersion>>("/versions"+queryString({page}),"GET",undefined,signal),
    version:(id:number,signal?:AbortSignal)=>call<DecorationRelease>("/versions/"+id,"GET",undefined,signal),
    preview:(data:DecorationPreviewInput,signal?:AbortSignal)=>call<DecorationPreview>("/preview","POST",data,signal),
    generate:(data:GenerateDecoration,signal?:AbortSignal)=>call<DecorationCandidate>("/generate","POST",data,signal),
    resources:(kind:DecorationResourceKind,query:string,page:number,signal?:AbortSignal)=>call<PageResult<DecorationResource>>("/resources"+queryString({kind,query,page}),"GET",undefined,signal),
  };
}
