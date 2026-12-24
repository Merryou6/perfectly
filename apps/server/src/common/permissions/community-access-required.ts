import { ForbiddenException } from "@nestjs/common";

export class CommunityAccessRequired extends ForbiddenException {
  constructor(readonly communityId: number) {
    super("加入社区后才能查看社区内容");
  }
}
