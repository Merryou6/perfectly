import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { DecorationBlock, DecorationDocument, DecorationNav, DecorationTarget, DecorationView, DecorationPreview, DecorationData } from '@perfectly/contracts';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionService } from '../../common/permissions/permission.service';
import { pagination } from '../../common/query';
import type { AuthUser } from '../auth/current-user.decorator';
import { PostsService } from '../posts/posts.service';
import { CustomizationService } from '../customization/customization.service';
import { DecorationService } from './decoration.service';
import { activeAsset, activeBoard, activeMember, activePost, checkDocument, inspectReferences } from './references';
import type { ActionDto, DataDto, PreviewDto, ResourcesDto } from './decoration.dto';

function project(d:DecorationDocument,communityId:number,versionId:number|null,versionNo:number,manager:boolean,key?:string,damaged=false):DecorationView{
  const {algorithmVersion,template,theme,background,postDefaults,sectionOverrides,homePageKey}=d;
  const pages=d.pages.filter(p=>manager||p.access!=='admins');
  const page=pages.find(p=>p.pageKey===(damaged?homePageKey:key??homePageKey));
  if(!page)throw new NotFoundException('页面不可用');
  const allowed=(t:DecorationTarget)=>t.type!=='page'||pages.some(p=>p.pageKey===t.pageKey);
  const visible=(n:DecorationNav)=>!n.hidden&&(manager||n.access!=='admins')&&allowed(n.target);
  for(const b of Object.values(page.blocks)){
    if(!manager&&b.access==='admins'||b.enabled===false||b.type==='button'&&b.props?.target&&!allowed(b.props.target))delete page.blocks[b.id];
    if((b.type==='shortcuts'||b.type==='links')&&b.props?.links)b.props.links=b.props.links.filter(visible);
  }
  const keep=(id:string)=>Object.hasOwn(page.blocks,id);
  page.order=page.order.filter(keep);
  if(page.mobile?.order)page.mobile.order=page.mobile.order.filter(keep);
  if(page.mobile?.overrides)for(const k of Object.keys(page.mobile.overrides))if(!keep(k))delete page.mobile.overrides[k];
  for(const b of Object.values(page.blocks))if(b.type==='sections'&&b.props?.targetBlockId&&!keep(b.props.targetBlockId))delete b.props.targetBlockId;
  return {communityId,versionId,versionNo,algorithmVersion,template,theme,background,postDefaults,sectionOverrides,homePageKey,
    navigation:d.navigation.filter(visible),page,damaged};
}

@Injectable()
export class DecorationReader {
  constructor(private readonly db:PrismaService,private readonly permissions:PermissionService,private readonly decorations:DecorationService,
    private readonly posts:PostsService,private readonly custom:CustomizationService){}

  async view(id:number,user:AuthUser,key?:string){
    const [{document,versionId,versionNo,damaged},manager]=await Promise.all([this.decorations.online(id),this.permissions.canManageCommunity(user,id)]);
    await inspectReferences(this.db,id,document,true);
    return project(document,id,versionId,versionNo,manager,key,damaged);
  }
  async appearance(id:number,sectionId?:number){
    const {document,versionId,versionNo,damaged}=await this.decorations.online(id);
    document.pages=[];document.navigation=[];
    if(sectionId){
      if(!await this.db.section.count({where:{id:sectionId,communityId:id,status:'NORMAL'}}))throw new NotFoundException('分区不可用');
      const rule=document.sectionOverrides[sectionId];document.sectionOverrides=rule?{[sectionId]:rule}:{};
    }
    await inspectReferences(this.db,id,document,true);
    const {algorithmVersion,template,theme,background,postDefaults,sectionOverrides}=document;
    return {communityId:id,versionId,versionNo,damaged,algorithmVersion,template,theme,background,postDefaults,sectionOverrides};
  }
  async resources(communityId:number,user:AuthUser,q:ResourcesDto){
    await this.decorations.manager(communityId,user);
    const {page,pageSize,skip}=pagination(q);
    const opts={skip,take:pageSize,orderBy:{id:'asc' as const}};
    const name=q.query?{contains:q.query}:undefined;
    const select={id:true,name:true};const db=this.db;
    const result=(items:unknown[],total:number)=>({items,total,page,pageSize});
    switch(q.kind){
      case 'assets':{
        const where={communityId,name,...activeAsset};
        return result(await db.driveFile.findMany({...opts,where,select:{...select,kind:true}}),await db.driveFile.count({where}));
      }
      case 'sections':{
        const where={communityId,name,status:'NORMAL' as const};
        return result(await db.section.findMany({...opts,select,where}),await db.section.count({where}));
      }
      case 'tags':{
        const where={name,active:true};
        return result(await db.tag.findMany({...opts,select,where}),await db.tag.count({where}));
      }
      case 'channels':{
        const where={communityId,name,active:true};
        return result(await db.channel.findMany({...opts,select,where}),await db.channel.count({where}));
      }
      case 'fields':{
        const where={communityId,name,active:true,public:true};
        return result(await db.customField.findMany({...opts,select,where}),await db.customField.count({where}));
      }
      case 'leaderboards':{
        const where={communityId,name,...activeBoard};
        return result(await db.leaderboard.findMany({...opts,select,where}),await db.leaderboard.count({where}));
      }
      case 'posts':{
        const where={communityId,title:name,...activePost};
        const rows=await db.post.findMany({...opts,where,select:{id:true,title:true},orderBy:{id:'desc'}});
        return result(rows.map(r=>({id:r.id,name:r.title||'帖子 '+r.id})),await db.post.count({where}));
      }
      case 'members':{
        const where={communityId,...activeMember,user:{...activeMember.user,displayName:name}};
        const rows=await db.communityMember.findMany({...opts,where,select:{user:{select:{id:true,displayName:true}}}});
        return result(rows.map(r=>({id:r.user.id,name:r.user.displayName})),await db.communityMember.count({where}));
      }
    }
  }
  private async block(view:DecorationView,blockId:string,user:AuthUser,page=1,sectionId?:number):Promise<DecorationData>{
    const {communityId}=view;
    const b=view.page.blocks[blockId];
    if(!Object.hasOwn(view.page.blocks,blockId)||!b)throw new NotFoundException('组件不可用');
    const pageSize=b.props&&'limit' in b.props&&b.props.limit||20;
    const skip=(page-1)*pageSize;
    const output=(items:Record<string,unknown>[],total=items.length)=>({items,total,page,pageSize,hidden:!!b.hideWhenEmpty&&!total});
    switch(b.type){
      case 'post':case 'post-list':case 'gallery':case 'videos':{
        const f=b.type==='post'?{}:b.props??{};
        if(b.type==='post'&&!b.props?.postId)return output([]);
        if(sectionId!==undefined){
          const bound=Object.values(view.page.blocks).some(n=>n.type==='sections'&&n.props?.targetBlockId===b.id);
          if(!bound||!await this.db.section.count({where:{communityId,id:sectionId,status:'NORMAL'}}))throw new BadRequestException('分区筛选不可用');
        }
        if(page>1&&f.paginate===false)return output([]);
        const media=b.type==='videos'?'video':f.media??(b.type==='gallery'?'mixed':'all');
        const where:Prisma.PostWhereInput={communityId,...activePost,id:b.type==='post'?b.props?.postId:undefined,
          sectionId:sectionId??f.sectionId,tags:f.tagIds?.length?{some:{tagId:{in:f.tagIds}}}:undefined,
          OR:f.query?[{title:{contains:f.query}},{body:{contains:f.query}}]:undefined,
          attachments:media==='all'?undefined:{some:{file:{kind:media==='mixed'?{in:['IMAGE','VIDEO']}:media==='image'?'IMAGE':'VIDEO',status:'READY',reviewStatus:'PUBLISHED'}}},
        };
        const result=await this.posts.findMany({page,pageSize},where,[f.sort==='comments'?{comments:{_count:'desc'}}:{createdAt:f.sort==='oldest'?'asc':'desc'},{id:'desc'}]);
        return output(result.items,result.total);
      }
      case 'members':{
        const where={communityId,...activeMember};
        const members=await this.db.communityMember.findMany({where,orderBy:{id:'asc'},select:{user:{select:{id:true,displayName:true,avatarUrl:true}}},skip,take:pageSize});
        return output(members.map(m=>m.user),await this.db.communityMember.count({where}));
      }
      case 'fields':{
        const userId=b.props?.subject==='member'?b.props.userId:user.sub;
        if(!userId||!await this.db.communityMember.count({where:{communityId,userId,...activeMember}}))return output([]);
        const ids=b.props?.fieldIds??[];
        const fields=await this.db.customField.findMany({where:{id:{in:ids},communityId,public:true,active:true},select:{id:true,name:true,key:true,defaultValue:true,values:{where:{userId},select:{value:true}}}});
        return output(fields.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id)).map(({id,name,key,defaultValue,values})=>({id,name,key,value:values[0]?.value??defaultValue})));
      }
      case 'leaderboard':{
        if(!b.props?.leaderboardId)return output([]);
        const board=await this.custom.leaderboard(communityId,b.props.leaderboardId,user);
        return output(board.items.slice(skip,skip+pageSize),board.items.length);
      }
      case 'announcements':{
        const where={communityId};
        return output(await this.db.communityAnnouncement.findMany({where,orderBy:{id:'desc'},skip,take:pageSize}),await this.db.communityAnnouncement.count({where}));
      }
      case 'stats':{
        const [members,posts,sections]=await Promise.all([this.db.communityMember.count({where:{communityId,...activeMember}}),this.db.post.count({where:{communityId,...activePost}}),this.db.section.count({where:{communityId,status:'NORMAL'}})]);
        return output([{members,posts,sections}]);
      }
      default:return output([]);
    }
  }
  async data(id:number,user:AuthUser,key:string,block:string,q:DataDto){
    const view=await this.view(id,user,key);
    if(view.damaged||String(view.versionId??'default')!==q.versionId)throw new ConflictException('页面已更新，请刷新');
    return this.block(view,block,user,q.page,q.sectionId);
  }
  async action(id:number,user:AuthUser,key:string,block:string,input:ActionDto){
    const view=await this.view(id,user,key);
    if(view.damaged||view.versionId!==input.versionId)throw new ConflictException('页面已更新，请刷新后重新操作');
    const b=view.page.blocks[block];
    if(!Object.hasOwn(view.page.blocks,block))throw new NotFoundException('组件不可用');
    if (b.type==='drive') return {type:'drive'};
    if (b.type==='channel') return b.props?.channelId ? {type:'channel',id:b.props.channelId} : {type:'channels'};
    const menu=b.type==='shortcuts'||b.type==='links';
    const links=menu && b.props?.source==='custom'?b.props.links:view.navigation;
    const target=b.type==='button'?b.props?.target:menu||(b.type==='cover'&&b.props?.navigation)?links?.find(n=>n.id===input.itemId)?.target:undefined;
    if(!target)throw new NotFoundException('入口不可用');
    if(target.type==='publish')await this.permissions.assertCanPost(user,await this.db.community.findUniqueOrThrow({where:{id}}));
    return target;
  }
  async preview(id:number,user:AuthUser,input:PreviewDto):Promise<DecorationPreview>{
    const community=await this.decorations.manager(id,user);
    const doc=input.document;
    const issues=checkDocument(doc);
    if(input.perspective==='guest')return {community,issues,view:null};
    issues.push(...await inspectReferences(this.db,id,doc,true));
    const view=project(doc,id,null,0,false,input.pageKey);
    const response:DecorationPreview={community,issues,view};
    if(input.blockId)response.data=await this.block(view,input.blockId,user,input.page,input.sectionId);
    if(input.postId){
      await this.permissions.assertCanReadCommunity(user,id);
      if(await this.db.eventHook.count({where:{communityId:id,enabled:true,deletedAt:null,event:'BEFORE_POST_VIEW'}}))throw new ForbiddenException('该帖需要执行阅读规则，预览仅显示摘要');
      const result=await this.posts.findMany({page:1,pageSize:1},{communityId:id,id:input.postId,...activePost});
      if(!result.total)throw new NotFoundException('帖子不可用');
      response.post=result.items[0];
    }
    return response;
  }
}
