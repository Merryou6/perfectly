import { Controller, Get, GoneException, Param, ParseIntPipe, Post, Put, Delete, Patch, UseGuards } from '@nestjs/common';
import { PermissionService } from '../../common/permissions/permission.service';
import { RequireCommunityContent } from '../../common/permissions/community-content.guard';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

function retired(): never { throw new GoneException('旧社区卡片已停用，请进入社区管理的社区装修') }

@Controller('communities/:communityId/hooks')
@UseGuards(JwtAuthGuard)
export class RetiredCardAssistController {
  constructor(private readonly permissions: PermissionService) {}
  @Post('assist')
  async assist(@CurrentUser() user:AuthUser,@Param('communityId',ParseIntPipe) id:number){
    await this.permissions.assertCanManageCommunity(user,id);
    return retired();
  }
}

@Controller('communities/:communityId/pages/:pageKey')
export class CommunityPageController {
  constructor(private readonly permissions: PermissionService) {}

  @Get() @RequireCommunityContent() published(){ return null }
  @Get('cards/:cardId/data') @RequireCommunityContent() data(){ return retired() }
  @Post('cards/:cardId/action') @RequireCommunityContent() action(){ return retired() }

  @Get(['draft','resources']) @UseGuards(JwtAuthGuard)
  async read(@CurrentUser() user:AuthUser,@Param('communityId',ParseIntPipe) id:number){
    await this.permissions.assertCanManageCommunity(user,id);
    return retired();
  }
  @Put('draft') @UseGuards(JwtAuthGuard)
  save(@CurrentUser() user:AuthUser,@Param('communityId',ParseIntPipe) id:number){return this.read(user,id)}
  @Post(['drafts','preview-data','action-suggestion','publish','rollback']) @UseGuards(JwtAuthGuard)
  write(@CurrentUser() user:AuthUser,@Param('communityId',ParseIntPipe) id:number){return this.read(user,id)}
}

@Controller('community-pages/:pageId')
@UseGuards(JwtAuthGuard)
export class CommunityPageVersionController {
  @Get('versions/:versionId') version(){return retired()}
  @Patch('drafts/:versionId') edit(){return retired()}
  @Delete('drafts/:versionId') discard(){return retired()}
  @Post(['preview','publish','rollback']) change(){return retired()}
}
