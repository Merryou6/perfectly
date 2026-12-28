import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { IsBoolean, IsOptional, IsString, MaxLength } from "class-validator";
import { SearchQueryDto } from "../../common/dto/search-query.dto";
import { PermissionService } from "../../common/permissions/permission.service";
import { pagination } from "../../common/query";
import { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";

class TagDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  name?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

@Controller()
export class TagsController {
  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService) {}

  @Get("tags")
  list(@Query() query: SearchQueryDto) {
    return this.query(query, true);
  }

  @Post("tags")
  @UseGuards(JwtAuthGuard)
  async createCustom(@CurrentUser() user: AuthUser, @Body() dto: TagDto) {
    const name = dto.name?.replace(/[\r\n\t]+/g, " ").trim();
    if (!name) throw new BadRequestException("标签名称不能为空");
    if (name.length > 40) throw new BadRequestException("标签名称不能超过 40 个字符");
    const existing = await this.prisma.tag.findUnique({ where: { name } });
    if (existing) {
      if (!existing.active) throw new BadRequestException("该标签已被停用，无法使用");
      return existing;
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const tag = await tx.tag.create({ data: { name, active: true } });
        await tx.auditLog.create({ data: { actorId: user.sub, action: "CREATE_CUSTOM_TAG", targetId: tag.id } });
        return tag;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const concurrent = await this.prisma.tag.findUnique({ where: { name } });
        if (concurrent?.active) return concurrent;
        throw new BadRequestException("该标签已被停用，无法使用");
      }
      throw error;
    }
  }

  @Get("admin/tags")
  @UseGuards(JwtAuthGuard)
  all(@CurrentUser() user: AuthUser, @Query() query: SearchQueryDto) {
    this.permissions.assertPlatformAdmin(user);
    return this.query(query);
  }

  @Post("admin/tags")
  @UseGuards(JwtAuthGuard)
  create(@CurrentUser() user: AuthUser, @Body() dto: TagDto) {
    return this.save(user, dto);
  }

  @Patch("admin/tags/:id")
  @UseGuards(JwtAuthGuard)
  update(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: TagDto) {
    return this.save(user, dto, id);
  }

  private async query(query: SearchQueryDto, active?: boolean) {
    const { page, pageSize, skip } = pagination(query);
    const name = query.keyword?.trim();
    const where = { active, name: name ? { contains: name } : undefined };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.tag.findMany({ where, skip, take: pageSize, orderBy: { id: "asc" } }),
      this.prisma.tag.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  private async save(user: AuthUser, dto: TagDto, id?: number) {
    this.permissions.assertPlatformAdmin(user);
    const name = dto.name?.trim();
    if ((id === undefined || dto.name !== undefined) && !name) throw new BadRequestException("标签名称不能为空");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const data = { name, active: dto.active ?? undefined };
        const tag = id === undefined
          ? await tx.tag.create({ data: { ...data, name: name! } })
          : await tx.tag.update({ where: { id }, data });
        await tx.auditLog.create({ data: { actorId: user.sub, action: "SAVE_TAG", targetId: tag.id } });
        return tag;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") throw new ConflictException("同名标签已存在");
        if (error.code === "P2025") throw new NotFoundException("标签不存在");
      }
      throw error;
    }
  }
}
