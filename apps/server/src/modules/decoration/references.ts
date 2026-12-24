import { contrastIssues } from '@perfectly/contracts/decoration-colors';
import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import type { DecorationDocument, DecorationIssue, DecorationNav, DecorationResourceKind, DecorationTarget } from '@perfectly/contracts';
import { decorationIssues } from '@perfectly/contracts/decoration-policy';
import type { Prisma } from '../../generated/prisma/client';

export function rejectIssues(issues: DecorationIssue[]) {
  if (!issues.length) return;
  const body = {message:issues[0].message,issues:issues.slice(0,100)};
  if (issues[0].code==='TOO_LARGE') throw new PayloadTooLargeException(body);
  throw new BadRequestException(body);
}
export function checkDocument(d: DecorationDocument) {
  const issues=decorationIssues(d);
  rejectIssues(issues.filter(i=>i.code!=='UNBOUND'));
  return [...issues,...contrastIssues(d.theme,d.pages)];
}
export function validDocument(d:unknown): d is DecorationDocument {
  return !decorationIssues(d).some(i=>i.code!=='UNBOUND');
}
export const activeAsset = {OR:[{shared:true},{decorationAsset:true}],status:'READY',reviewStatus:'PUBLISHED',kind:{in:['IMAGE','VIDEO']}} satisfies Prisma.DriveFileWhereInput;
export const activeBoard = {active:true,field:{active:true,public:true,kind:'NUMBER'}};
export const activeMember = {status:'APPROVED',user:{status:'ACTIVE'}} satisfies Prisma.CommunityMemberWhereInput;
export const activePost = {status:'PUBLISHED',section:{status:'NORMAL'}} satisfies Prisma.PostWhereInput;

type Ref = { kind:DecorationResourceKind; id:number|string; path:string; media?:string; remove?:()=>void };
const targetKinds = { post:'posts', section:'sections', channel:'channels', leaderboard:'leaderboards' } as const;

// Collect once, then query each kind in a batch inside the caller's transaction.
export async function inspectReferences(tx:Prisma.TransactionClient,communityId:number,d:DecorationDocument,project=false){
  const refs:Ref[]=[];
  const add=(kind:Ref['kind'],id:Ref['id']|undefined,path:string,remove?:()=>void)=>{
    if(id!==undefined)refs.push({kind,id,path,remove});
  };
  function target(t:DecorationTarget,path:string,remove:()=>void){
    if('id' in t)add(targetKinds[t.type],t.id,path+'.id',remove);
  }
  function navigation(items:DecorationNav[],path:string){
    items.forEach((n,i)=>target(n.target,path+'.'+i+'.target',()=>items.splice(items.indexOf(n),1)));
  }
  function assets(value:unknown,path:string){
    if(!value||typeof value!=='object')return;
    for(const [k,v] of Object.entries(value)){
      if(v&&typeof v==='object'&&typeof v.fileId==='string') {
        refs.push({kind:'assets',id:v.fileId,path:path+'.'+k+'.fileId',media:v.kind,remove:()=>{
          if(Array.isArray(value))value.splice(value.indexOf(v),1);
          else if(k==='mobile')Reflect.set(value,k,null);
          else Reflect.deleteProperty(value,k);
        }});
      }
      assets(v,path+'.'+k);
    }
  }
  assets(d,'document');
  navigation(d.navigation,'document.navigation');
  for(const k of Object.keys(d.sectionOverrides))add('sections',Number(k),'document.sectionOverrides.'+k,()=>delete d.sectionOverrides[k]);
  d.pages.forEach((p,i)=>{
    for(const b of Object.values(p.blocks)){
      const path='document.pages.'+i+'.blocks.'+b.id+'.props.';
      const disable=()=>{b.enabled=false};
      switch(b.type){
        case 'post-list':case 'gallery':case 'videos':
          add('sections',b.props?.sectionId,path+'sectionId',disable);
          b.props?.tagIds?.forEach((n,j)=>add('tags',n,path+'tagIds.'+j,disable));break;
        case 'fields':
          b.props?.fieldIds?.forEach((n,j)=>add('fields',n,path+'fieldIds.'+j,disable));
          add('members',b.props?.userId,path+'userId',disable);break;
        case 'post':add('posts',b.props?.postId,path+'postId',disable);break;
        case 'leaderboard':add('leaderboards',b.props?.leaderboardId,path+'leaderboardId',disable);break;
        case 'channel':add('channels',b.props?.channelId,path+'channelId',disable);break;
        case 'links':case 'shortcuts':if(b.props?.links)navigation(b.props.links,path+'links');break;
        case 'button':if(b.props?.target)target(b.props.target,path+'target',disable);break;
      }
    }
  });
  const issues:DecorationIssue[]=[];
  await Promise.all([...new Set(refs.map(r=>r.kind))].map(async kind=>{
    const group=refs.filter(r=>r.kind===kind);
    const ids=[...new Set(group.map(r=>r.id))];
    const id={in:ids as number[]}; const select={id:true};
    const available=new Map<string|number,string|undefined>();
    if(kind==='assets'){
      const files=await tx.driveFile.findMany({where:{communityId,...activeAsset,id:{in:ids as string[]}},select:{id:true,kind:true}});
      for(const f of files)available.set(f.id,f.kind);
    }else{
      const rows=kind==='sections'?await tx.section.findMany({where:{id,communityId,status:'NORMAL'},select}):
        kind==='posts'?await tx.post.findMany({where:{id,communityId,...activePost},select}):
        kind==='channels'?await tx.channel.findMany({where:{id,communityId,active:true},select}):
        kind==='tags'?await tx.tag.findMany({where:{id,active:true},select}):
        kind==='members'?await tx.user.findMany({where:{id,status:'ACTIVE',memberships:{some:{communityId,status:'APPROVED'}}},select}):
        kind==='fields'?await tx.customField.findMany({where:{id,communityId,public:true,active:true},select}):
        await tx.leaderboard.findMany({where:{id,communityId,...activeBoard},select});
      for(const row of rows)available.set(row.id,undefined);
    }
    for(const r of group){
      if(available.has(r.id)&&available.get(r.id)===r.media)continue;
      const [,scope,i,field,blockId]=r.path.split('.');
      issues.push({code:'UNAVAILABLE',message:kind==='assets'?'素材不可用，请重新上传图片或视频':'绑定的资源不可用，请重新选择',path:r.path,
        ...(scope==='pages'&&{pageKey:d.pages[Number(i)].pageKey}),...(field==='blocks'&&{blockId})});
      if(project)r.remove?.();
    }
  }));
  return issues;
}
