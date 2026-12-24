import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { BackendCommunityCard as CommunityCard, BackendCommunityPageSchema as CommunityPageSchema } from "@perfectly/contracts";
import { PermissionService } from "../../common/permissions/permission.service";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { CustomizationService } from "../customization/customization.service";

const publicProfile = { id: true, displayName: true, avatarUrl: true } as const;

@Injectable()
export class CardResourcesService {
  constructor(
    private readonly prisma: PrismaService, private readonly permissions: PermissionService,
    private readonly customization: CustomizationService,
  ) {}

  async visibleSchema(communityId: number, schema: CommunityPageSchema, user?: AuthUser) {
    const enabled = schema.cards.filter((card) => card.enabled !== false);
    if (!enabled.some(({ access }) => access === "members") || (user && await this.isMember(user, communityId))) return { ...schema, cards: enabled };
    return { ...schema, cards: enabled.filter(({ access }) => access !== "members") };
  }

  async validate(communityId: number, schema: CommunityPageSchema) {
    const sections = new Set<number>();
    const posts = new Set<number>();
    for (const card of schema.cards) {
      if (card.enabled === false) continue;
      if (card.binding?.sectionId) sections.add(card.binding.sectionId);
      if (card.actionParams?.sectionId) sections.add(card.actionParams.sectionId);
      if (card.actionParams?.postId) posts.add(card.actionParams.postId);
      const binding = card.binding;
      if (binding?.source === "leaderboard") {
        if (!(await this.prisma.leaderboard.count({
          where: { id: binding.resourceId, communityId, active: true, public: card.access === "members" ? undefined : true,
            field: { active: true, public: true } },
        }))) throw new BadRequestException(`卡片 ${card.id} 引用的排行榜不可用或越权`);
      }
      if (binding?.source === "custom-fields") {
        if (!(await this.prisma.customField.count({ where: { id: binding.resourceId, communityId, public: true, active: true } }))) {
          throw new BadRequestException(`卡片 ${card.id} 引用的自定义字段不可用或越权`);
        }
      }
    }
    if (sections.size && await this.prisma.section.count({ where: { id: { in: [...sections] }, communityId, status: "NORMAL" } }) !== sections.size) {
      throw new BadRequestException("卡片引用了不可用或不属于当前社区的分区");
    }
    if (posts.size && await this.prisma.post.count({ where: { id: { in: [...posts] }, communityId, status: "PUBLISHED" } }) !== posts.size) {
      throw new BadRequestException("卡片引用了不可见或不属于当前社区的帖子");
    }
  }

  async data(communityId: number, card: CommunityCard, page: number, user?: AuthUser, preview = false) {
    if (!preview && (card.enabled === false || (card.access === "members" && (!user || !(await this.isMember(user, communityId)))))) throw new NotFoundException("卡片不存在");
    if (!card.binding) return { items: [], page, hidden: false };
    const { source, resourceId, sectionId, query, limit = 10, order, fields, hideWhenEmpty } = card.binding;
    const take = limit;
    const skip = (page - 1) * limit;
    const direction = order === "oldest" ? "asc" as const : "desc" as const;
    let rows: Record<string, unknown>[] = [];
    switch (source) {
      case "community": {
        const result = await this.prisma.community.findUnique({
          where: { id: communityId }, select: { name: true, description: true,
            _count: { select: { posts: { where: { status: "PUBLISHED" } }, members: { where: { status: "APPROVED" } } } } },
        });
        if (!result) throw new NotFoundException("社区不存在");
        rows = [{ name: result.name, description: result.description, memberCount: result._count.members, postCount: result._count.posts }];
        break;
      }
      case "posts":
        rows = await this.prisma.post.findMany({
          where: { communityId, sectionId, status: "PUBLISHED", ...(query ? { OR: [{ title: { contains: query } }, { body: { contains: query } }] } : {}) },
          select: { id: true, title: true, body: true, createdAt: true, author: { select: publicProfile }, section: { select: { id: true, name: true } } },
          orderBy: [{ createdAt: direction }, { id: direction }], skip, take,
        });
        break;
      case "members": {
        const members = await this.prisma.communityMember.findMany({
          where: { communityId, status: "APPROVED", user: { status: "ACTIVE" } },
          select: { user: { select: publicProfile } }, orderBy: { id: direction }, skip, take,
        });
        rows = members.map(({ user }) => user);
        break;
      }
      case "leaderboard": {
        const board = await this.customization.leaderboard(communityId, resourceId!, card.access === "members" ? user : undefined);
        rows = board.items.slice(skip, skip + take);
        break;
      }
      case "custom-fields": {
        const field = await this.prisma.customField.findFirst({ where: { id: resourceId, communityId, active: true, public: true },
          select: { id: true, key: true, name: true, defaultValue: true } });
        if (!field) throw new NotFoundException("卡片字段不可用");
        const users = await this.prisma.user.findMany({
          where: { status: "ACTIVE", memberships: { some: { communityId, status: "APPROVED" } },
            fieldValues: field.defaultValue === null ? { some: { fieldId: field.id } } : undefined },
          select: { ...publicProfile, fieldValues: { where: { fieldId: field.id }, select: { value: true } } },
          orderBy: { id: direction }, skip, take,
        });
        rows = users.map(({ fieldValues, ...user }) => ({
          fieldId: field.id, key: field.key, name: field.name, value: fieldValues[0]?.value ?? field.defaultValue, user,
        }));
      }
    }
    const items = fields?.length ? rows.map((row) => Object.fromEntries(fields.map((key) => [key, row[key]]))) : rows;
    return { source, items, page, pageSize: take, hidden: hideWhenEmpty === true && !items.length };
  }

  async action(communityId: number, card: CommunityCard, user?: AuthUser) {
    if (card.enabled === false || (card.access === "members" && (!user || !(await this.isMember(user, communityId))))) throw new NotFoundException("卡片不存在");
    const community = await this.prisma.community.findUnique({ where: { id: communityId } });
    if (!community || !card.action) throw new NotFoundException("卡片动作不存在");
    const { postId, sectionId } = card.actionParams ?? {};
    switch (card.action) {
      case "publish-post":
        if (!user) throw new ForbiddenException("请登录后发帖");
        await this.permissions.assertCanPost(user, community);
        return { action: card.action, communityId, sectionId };
      case "join-community":
        if (!user || community.status !== "NORMAL") throw new ForbiddenException("当前不能申请加入");
        return { action: card.action, communityId };
      case "view-post":
        if (!(await this.prisma.post.count({ where: { id: postId, communityId, status: "PUBLISHED" } }))) throw new NotFoundException("目标帖子不可用");
        return { action: card.action, postId, communityId };
      case "filter-posts":
        if (!(await this.prisma.section.count({ where: { id: sectionId, communityId, status: "NORMAL" } }))) throw new NotFoundException("目标分区不可用");
        return { action: card.action, sectionId, communityId };
      case "refresh":
        return { action: card.action, data: await this.data(communityId, card, 1, user) };
      default:
        return { action: card.action, communityId };
    }
  }

  private async isMember(user: AuthUser, communityId: number) {
    if (user.role === "ADMIN") return true;
    const community = await this.prisma.community.findFirst({
      where: { id: communityId, OR: [{ ownerId: user.sub }, { members: { some: { userId: user.sub, status: "APPROVED" } } }] },
      select: { id: true },
    });
    return Boolean(community);
  }
}
