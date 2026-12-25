import type { ThemeDto } from '../customization/customization.dto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { DecorationDocument, DecorationDraftState, DecorationVersion, DecorationRelease, DecorationRevision } from '@perfectly/contracts';
import { classicDecoration, decorationChanges } from '@perfectly/contracts/decoration-policy';
import { Prisma, type CommunityDecorationVersion as Version } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionService } from '../../common/permissions/permission.service';
import { pagination } from '../../common/query';
import { lockCommunity } from '../community/community-management.service';
import type { AuthUser } from '../auth/current-user.decorator';
import type { DraftDto, PageDto, ReleaseDto, RollbackDto } from './decoration.dto';
import { checkDocument, inspectReferences, rejectIssues, validDocument } from './references';

type Tx=Prisma.TransactionClient;
type RecordState=Prisma.CommunityDecorationGetPayload<{include:{currentVersion:true}}>;
const json=(value:unknown)=>JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
function summary(communityId:number,v:Version):DecorationVersion {
  return {communityId,versionId:v.id,versionNo:v.versionNo,createdById:v.createdById,createdAt:v.createdAt.toISOString(),
    sourceVersionId:v.sourceVersionId,changeSummary:v.changeSummary,changes:v.changes as string[],model:v.model};
}
function conflict():never{throw new ConflictException('装修版本已变化，请保留本地修改并读取最新草稿')}

@Injectable()
export class DecorationService {
  constructor(private readonly db:PrismaService,private readonly permissions:PermissionService){}

  private readonly generations=new Map<string,string>();
  rememberGeneration(id:number,actor:number,key:string,model:string){
    if(this.generations.size>=1000)this.generations.delete(this.generations.keys().next().value!);
    this.generations.set([id,actor,key].join('/'),model);
  }
  async manager(communityId:number,user:AuthUser,tx:Tx=this.db){
    await this.permissions.assertCanManageCommunity(user,communityId,tx);
    const community=await tx.community.findUnique({where:{id:communityId},select:{id:true,name:true,description:true}});
    if(!community)throw new NotFoundException('社区不存在');
    return community;
  }
  private async locked<T>(communityId:number,user:AuthUser,work:(tx:Tx,row:RecordState)=>Promise<T>){
    await this.manager(communityId,user);
    return this.db.$transaction(async tx=>{
      await lockCommunity(tx,communityId);
      await this.manager(communityId,user,tx);
      const row=await tx.communityDecoration.upsert({where:{communityId},create:{communityId},update:{},include:{currentVersion:true}});
      return work(tx,row);
    },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:10000});
  }
  checkRevision(row:{revision:number;currentVersionId:number|null}|null,input:DecorationRevision){
    if(input.expectedRevision!==(row?.revision??0)||input.baseVersionId!==(row?.currentVersionId??null))conflict();
  }
  async online(communityId:number){
    const row=await this.db.communityDecoration.findUnique({where:{communityId},select:{id:true,currentVersionId:true,currentVersion:true}});
    const current=row?.currentVersion;
    const doc=current?.decorationId===row?.id?current?.document:null;
    if(validDocument(doc))return {document:doc,versionId:current!.id,versionNo:current!.versionNo,damaged:false};
    return {document:classicDecoration(),versionId:row?.currentVersionId??null,versionNo:current?.versionNo??0,damaged:!!row?.currentVersionId};
  }
  private async detail(tx:Tx,communityId:number,v:Version):Promise<DecorationRelease>{
    if(!validDocument(v.document))throw new BadRequestException('该版本配置损坏，请选择其他版本');
    return {...summary(communityId,v),document:v.document,issues:await inspectReferences(tx,communityId,v.document)};
  }
  private async state(tx:Tx,communityId:number,row:RecordState|null):Promise<DecorationDraftState>{
    const v=row?.currentVersion;
    const current=v&&v.decorationId===row?.id&&validDocument(v.document)?await this.detail(tx,communityId,v):null;
    const draft=validDocument(row?.draft)?row!.draft as unknown as DecorationDocument:null;
    const damaged=!!((row?.currentVersionId&&!current)||(row?.draft&&!draft));
    const issues=draft?[...checkDocument(draft),...await inspectReferences(tx,communityId,draft)]:current?.issues??[];
    if(damaged)issues.push({path:'document',code:'DAMAGED',message:'配置损坏，请从可用历史版本恢复或重新编辑'});
    return {communityId,current,draft,revision:row?.revision??0,baseVersionId:row?.baseVersionId??null,currentVersionId:row?.currentVersionId??null,
      updatedAt:row?.updatedAt.toISOString()??null,updatedById:row?.updatedById??null,sourceVersionId:row?.draftSourceId??null,
      issues,damaged,changes:draft?decorationChanges(current?.document??classicDecoration(),draft):[]};
  }
  async draft(id:number,user:AuthUser){
    await this.manager(id,user);
    return this.state(this.db,id,await this.db.communityDecoration.findUnique({where:{communityId:id},include:{currentVersion:true}}));
  }
  async save(id:number,user:AuthUser,input:DraftDto|DecorationRevision){
    return this.locked(id,user,async(tx,row)=>{
      this.checkRevision(row,input);
      const draft='document' in input?input:null;
      if(draft){
        checkDocument(draft.document);
        rejectIssues(await inspectReferences(tx,id,draft.document));
        if(draft.sourceVersionId)await this.findVersion(tx,id,draft.sourceVersionId);
      }
      const updated=await tx.communityDecoration.update({where:{id:row.id},include:{currentVersion:true},data:{
        draft:draft?json(draft.document):Prisma.DbNull,revision:{increment:1},updatedById:user.sub,baseVersionId:row.currentVersionId,
        draftSourceId:draft?.sourceVersionId??null,draftModel:draft?.generationId?this.generations.get([id,user.sub,draft.generationId].join('/'))??null:null,
      }});
      return this.state(tx,id,updated);
    });
  }
  private legacy(d:DecorationDocument){
    const media=d.background.media;
    const backgroundFileId=media?.fileId&&media.kind==='IMAGE'?media.fileId:null;
    return {accentColor:d.theme.primary,mode:d.theme.mode,backgroundFileId,
      backgroundUrl:backgroundFileId?'/api/v1/files/'+backgroundFileId+'/content':null};
  }
  async theme(id:number,user?:AuthUser){
    if(user)await this.manager(id,user);
    const {document}=await this.online(id);
    await inspectReferences(this.db,id,document,true);
    return this.legacy(document);
  }
  private changeTheme(document:DecorationDocument,dto:ThemeDto|null){
    if(!dto)dto={accentColor:'#31704A',mode:'SYSTEM',backgroundFileId:null};
    if(dto.accentColor)document.theme.primary=dto.accentColor;
    if(dto.mode)document.theme.mode=dto.mode as DecorationDocument['theme']['mode'];
    if(dto.backgroundFileId!==undefined)document.background.media=dto.backgroundFileId?{fileId:dto.backgroundFileId,kind:'IMAGE'}:null;
  }
  async setTheme(user:AuthUser,id:number,dto:ThemeDto|null,preview=false){
    if(preview){
      await this.manager(id,user);
      const {document}=await this.online(id);
      this.changeTheme(document,dto);
      rejectIssues([...checkDocument(document),...await inspectReferences(this.db,id,document)]);
      return this.legacy(document);
    }
    return this.locked(id,user,async(tx,row)=>{
      if(row.draft)throw new ConflictException('存在未发布装修，请先处理装修草稿');
      const existing=row.currentVersion?.document;
      if(row.currentVersionId&&!validDocument(existing))throw new ConflictException('请先恢复损坏的装修版本');
      const document=validDocument(existing)?structuredClone(existing):classicDecoration();
      this.changeTheme(document,dto);
      const op=randomUUID();
      await this.publish(tx,row,user.sub,document,null,op,createHash('sha256').update(op).digest('hex'),dto?'修改社区主题':'重置社区主题');
      return this.legacy(document);
    });
  }
  private async findVersion(tx:Tx,communityId:number,id:number){
    const found=await tx.communityDecorationVersion.findFirst({where:{id,decoration:{communityId}}});
    if(!found)throw new NotFoundException('装修版本不存在');
    return found;
  }
  async version(id:number,user:AuthUser,versionId:number){
    await this.manager(id,user);
    return this.detail(this.db,id,await this.findVersion(this.db,id,versionId));
  }
  async versions(id:number,user:AuthUser,q:PageDto){
    await this.manager(id,user);
    const {page,pageSize,skip}=pagination(q);const where={decoration:{communityId:id}};
    const [rows,total]=await this.db.$transaction([
      this.db.communityDecorationVersion.findMany({where,orderBy:{versionNo:'desc'},skip,take:pageSize,omit:{document:true}}),
      this.db.communityDecorationVersion.count({where}),
    ]);
    return {items:rows.map(v=>summary(id,v as Version)),total,page,pageSize};
  }
  private async publish(tx:Tx,row:RecordState,actor:number,document:DecorationDocument,sourceVersionId:number|null,
    operationId:string,requestHash:string,changeSummary:string){
    const {communityId}=row;
    rejectIssues([...checkDocument(document),...await inspectReferences(tx,communityId,document)]);
    const prev=row.currentVersion?.document;
    const changes=decorationChanges(validDocument(prev)?prev:classicDecoration(),document);
    const last=await tx.communityDecorationVersion.aggregate({where:{decorationId:row.id},_max:{versionNo:true}});
    const version=await tx.communityDecorationVersion.create({data:{decorationId:row.id,versionNo:(last._max.versionNo??0)+1,
      revision:row.revision+1,document:json(document),sourceVersionId,operationId,requestHash,changeSummary,changes,createdById:actor,model:row.draftModel}});
    const next=await tx.communityDecoration.update({where:{id:row.id},include:{currentVersion:true},data:{
      revision:version.revision,baseVersionId:version.id,currentVersionId:version.id,draft:Prisma.DbNull,draftModel:null,draftSourceId:null,updatedById:actor,
    }});
    await tx.auditLog.create({data:{actorId:actor,communityId,action:'DECORATION_RELEASE',targetId:version.id,details:{changeSummary,sourceVersionId,operationId}}});
    return this.state(tx,communityId,next);
  }
  release(id:number,user:AuthUser,input:ReleaseDto|RollbackDto){
    return this.locked(id,user,async(tx,row)=>{
      const {expectedRevision,baseVersionId,changeSummary,operationId}=input;
      const target='targetVersionId' in input?input.targetVersionId:null;
      const hash=createHash('sha256').update(JSON.stringify([expectedRevision,baseVersionId,changeSummary,target,operationId])).digest('hex');
      const existing=await tx.communityDecorationVersion.findFirst({where:{decorationId:row.id,operationId,createdById:user.sub}});
      if(existing){
        if(existing.requestHash!==hash)throw new ConflictException('操作编号已用于其他请求');
        return this.state(tx,id,{...row,revision:existing.revision,baseVersionId:existing.id,currentVersionId:existing.id,
          currentVersion:existing,draft:null,draftSourceId:null,updatedById:user.sub,updatedAt:existing.createdAt});
      }
      this.checkRevision(row,input);
      if(target&&row.draft)throw new ConflictException('请先发布或放弃已保存的草稿');
      const document=target?(await this.findVersion(tx,id,target)).document:row.draft;
      if(!document)throw new ConflictException('请先保存草稿');
      return this.publish(tx,row,user.sub,document as unknown as DecorationDocument,target??row.draftSourceId,operationId,hash,changeSummary);
    });
  }
}
