import { ConfigService } from '@nestjs/config';
import { classicDecoration } from '@perfectly/contracts/decoration-policy';
import { PrismaService } from '../src/prisma/prisma.service';
import { Prisma } from '../src/generated/prisma/client';
import { validateCommunityPageSchema } from '../src/modules/community-page/page-schema.validator';
import { lockCommunity } from '../src/modules/community/community-management.service';

const url=new URL(process.env.DATABASE_URL!);
if(!['localhost','127.0.0.1'].includes(url.hostname)||!/^\/perfectly(?:_test_[a-z0-9_]+)?$/.test(url.pathname))throw Error('仅允许指定的本机数据库');
const db=new PrismaService(new ConfigService());
const apply=process.argv.includes('--apply');
const retire=process.argv.includes('--retire');
function isCard(value:unknown){
  try{
    validateCommunityPageSchema(value);
    return Object.keys(value as object).every(k=>['version','theme','cards','layout'].includes(k));
  }catch{return false}
}
async function run(){
  const communities=await db.community.findMany({select:{id:true}});
  for(const {id} of communities){
    await db.$transaction(async tx=>{
      await lockCommunity(tx,id);
      const c=await tx.community.findUniqueOrThrow({where:{id},select:{ownerId:true,theme:true,decoration:true,pages:{include:{versions:true}}}});
      const theme=c.theme as {accentColor?:string;mode?:string;backgroundFileId?:string}|null;
      const report={communityId:id,imported:false,missingBackground:false,retired:[] as string[],skipped:[] as string[]};
      if(theme&&!c.decoration?.currentVersionId&&!c.decoration?.draft){
        const doc=classicDecoration();
        if(typeof theme.accentColor==='string'&&/^#[0-9a-f]{6}$/i.test(theme.accentColor))doc.theme.primary=theme.accentColor;
        if(theme.mode==='LIGHT'||theme.mode==='DARK'||theme.mode==='SYSTEM')doc.theme.mode=theme.mode;
        if(theme.backgroundFileId){
          const file=await tx.driveFile.findFirst({where:{id:theme.backgroundFileId,communityId:id,kind:'IMAGE',status:'READY',shared:true,reviewStatus:'PUBLISHED'}});
          if(file)doc.background.media={fileId:file.id,kind:'IMAGE'};else report.missingBackground=true;
        }
        if(apply){
          const row=await tx.communityDecoration.upsert({where:{communityId:id},create:{communityId:id},update:{}});
          const v=await tx.communityDecorationVersion.create({data:{decorationId:row.id,versionNo:1,revision:row.revision+1,
            operationId:'legacy-theme',requestHash:'legacy-theme',document:JSON.parse(JSON.stringify(doc)),createdById:c.ownerId,
            changeSummary:'导入原社区主题',changes:report.missingBackground?['外观','旧背景不可用']:['外观']}});
          await tx.communityDecoration.update({where:{id:row.id},data:{revision:v.revision,baseVersionId:v.id,currentVersionId:v.id,updatedById:c.ownerId}});
          await tx.auditLog.create({data:{actorId:c.ownerId,communityId:id,action:'DECORATION_THEME_IMPORT',targetId:v.id,details:{missingBackground:report.missingBackground}}});
          report.imported=true;
        }
      }
      for(const p of c.pages){
        const configs=[p.draftSchema,...p.versions.map(v=>v.schemaJson)].filter(x=>x!==null);
        const known=configs.length>0&&configs.every(isCard)&&(!p.currentVersionId||p.versions.some(v=>v.id===p.currentVersionId));
        console.log(id,p.pageKey,p.currentVersionId,p.versions.map(v=>[v.versionNo,v.status,!!v.modelName]),!!p.draftSchema,known);
        if(!known){report.skipped.push(p.pageKey);continue}
        if(apply&&retire){
          await tx.communityPage.update({where:{id:p.id},data:{currentVersionId:null,draftSchema:Prisma.DbNull}});
          await tx.communityPageVersion.deleteMany({where:{pageId:p.id}});
          await tx.communityPage.delete({where:{id:p.id}});
          report.retired.push(p.pageKey);
        }
      }
      console.log(report);
    });
  }
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect());
