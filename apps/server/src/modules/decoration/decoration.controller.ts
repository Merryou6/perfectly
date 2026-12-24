import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DecorationService } from './decoration.service';
import { DraftDto, PageDto, ReleaseDto, RevisionDto, RollbackDto } from './decoration.dto';

const CommunityId=()=>Param('communityId',ParseIntPipe);
@Controller('communities/:communityId/decoration')
@UseGuards(JwtAuthGuard)
export class DecorationController {
  constructor(private readonly service:DecorationService){}
  @Get('draft') draft(@CommunityId() id:number,@CurrentUser() user:AuthUser){return this.service.draft(id,user)}
  @Put('draft') save(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Body() dto:DraftDto){return this.service.save(id,user,dto)}
  @Delete('draft') discard(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Body() dto:RevisionDto){return this.service.save(id,user,dto)}
  @Post('publish') publish(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Body() dto:ReleaseDto){return this.service.release(id,user,dto)}
  @Post('rollback') rollback(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Body() dto:RollbackDto){return this.service.release(id,user,dto)}
  @Get('versions') versions(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Query() q:PageDto){return this.service.versions(id,user,q)}
  @Get('versions/:versionId') version(@CommunityId() id:number,@CurrentUser() user:AuthUser,@Param('versionId',ParseIntPipe) v:number){return this.service.version(id,user,v)}
}
