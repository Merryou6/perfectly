import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { SearchQueryDto } from "../../common/dto/search-query.dto";
import { pagination } from "../../common/query";
import { PrismaService } from "../../prisma/prisma.service";
import { UpdateProfileDto } from "./dto/update-profile.dto";
import type { Prisma } from "../../generated/prisma/client";

const publicSelect = { id: true, username: true, displayName: true, avatarUrl: true } as const;

const profileSelect = {
  ...publicSelect,
  role: true,
  status: true,
  createdAt: true,
} as const;

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async publicProfile(id: number) {
    const user = await this.prisma.user.findFirst({ where: { id, status: "ACTIVE" }, select: publicSelect });
    if (!user) throw new NotFoundException("用户不存在或不可用");
    return user;
  }

  async search(query: SearchQueryDto, driveCommunityId?: number) {
    const keyword = query.keyword?.trim();
    const { page, pageSize, skip } = pagination(query);
    if (!keyword) return { items: [], total: 0, page, pageSize };
    const where: Prisma.UserWhereInput = { status: "ACTIVE", OR: [{ username: { contains: keyword } }, { displayName: { contains: keyword } }],
      ...(driveCommunityId === undefined ? {} : { role: "USER", ownedCommunities: { none: { id: driveCommunityId } },
        memberships: { none: { communityId: driveCommunityId, status: "APPROVED", role: "ADMIN" } } }) };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({ where, skip, take: pageSize, orderBy: { id: "asc" }, select: publicSelect }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async updateProfile(userId: number, dto: UpdateProfileDto) {
    if (dto.displayName === undefined && dto.avatarUrl === undefined) {
      throw new BadRequestException("没有需要更新的资料");
    }

    const displayName = dto.displayName?.trim();
    if (dto.displayName !== undefined && !displayName) {
      throw new BadRequestException("昵称不能为空");
    }

    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(displayName ? { displayName } : {}),
        ...(dto.avatarUrl !== undefined
          ? { avatarUrl: dto.avatarUrl?.trim() || null }
          : {}),
      },
      select: profileSelect,
    });
  }
}
