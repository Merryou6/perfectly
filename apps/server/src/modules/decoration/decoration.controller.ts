import { DecorationGenerator } from './decoration-generator.service';
import { GenerateDto } from './decoration.dto';
import { RequireCommunityContent } from '../../common/permissions/community-content.guard';
import { DecorationReader } from './decoration-reader.service';
import { ViewDto, PreviewDto, ResourcesDto, ActionDto, DataDto, AppearanceDto } from './decoration.dto';
import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DecorationService } from './decoration.service';
import { DraftDto, PageDto, ReleaseDto, RevisionDto, RollbackDto } from './decoration.dto';

const CommunityId=()=>Param('communityId',ParseIntPipe);
@Controller('communities/:communityId/decoration')
@UseGuards(JwtAuthGuard)
export class DecorationController {
  constructor(private readonly service:DecorationService,private readonly reader:DecorationReader,private readonly generator:DecorationGenerator){}
  @Post('generate') generate(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Body() input:GenerateDto){return this.generator.generate(id,user,input)}
  @Get() @RequireCommunityContent() view(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Query() q:ViewDto){return this.reader.view(id,user,q.pageKey)}
  @Get('appearance') @RequireCommunityContent() appearance(@CommunityId() id:number,@Query() q:AppearanceDto){return this.reader.appearance(id,q.sectionId)}
  @Get('resources') resources(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Query() q:ResourcesDto){return this.reader.resources(id,user,q)}
  @Post('preview') preview(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Body() dto:PreviewDto){return this.reader.preview(id,user,dto)}
  @Get('pages/:key/blocks/:block/data') @RequireCommunityContent()
  data(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Param('key') key:string,@Param('block') block:string,@Query() q:DataDto){return this.reader.data(id,user,key,block,q)}
  @Post('pages/:key/blocks/:block/action') @RequireCommunityContent()
  action(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Param('key') key:string,@Param('block') block:string,@Body() dto:ActionDto){return this.reader.action(id,user,key,block,dto)}
  @Get('draft') draft(@CommunityId() id:number,@CurrentUser() user:AuthUser){return this.service.draft(id,user)}
  @Put('draft') save(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Body() dto:DraftDto){return this.service.save(id,user,dto)}
  @Delete('draft') discard(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Body() dto:RevisionDto){return this.service.save(id,user,dto)}
  @Post('publish') publish(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Body() dto:ReleaseDto){return this.service.release(id,user,dto)}
  @Post('rollback') rollback(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Body() dto:RollbackDto){return this.service.release(id,user,dto)}
  @Get('versions') versions(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Query() q:PageDto){return this.service.versions(id,user,q)}
  @Get('versions/:versionId') version(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Param('versionId',ParseIntPipe) v:number){return this.service.version(id,user,v)}
}
