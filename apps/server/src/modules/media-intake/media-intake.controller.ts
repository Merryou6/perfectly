import { Body, Controller, Post, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsOptional, Min } from "class-validator";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { FileService, MAX_UPLOAD_BYTES } from "../file/file.service";
import { ModerationService } from "../moderation/moderation.service";

const booleanField = ({ value }: { value: unknown }) => value === "true" ? true : value === "false" ? false : value;

class UploadDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  communityId: number;

  @IsOptional()
  @Transform(booleanField)
  @IsBoolean()
  shared?: boolean;

  @IsOptional()
  @Transform(booleanField)
  @IsBoolean()
  doodle?: boolean;

  @IsOptional()
  @Transform(booleanField)
  @IsBoolean()
  reusable?: boolean;

  @IsOptional()
  @IsIn(["POST", "COMMENT", "CLOUD"])
  purpose?: "POST" | "COMMENT" | "CLOUD";
}

@Controller("files")
export class MediaIntakeController {
  constructor(private readonly files: FileService, private readonly moderation: ModerationService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } }))
  upload(
    @CurrentUser() user: AuthUser, @Body() dto: UploadDto,
    @UploadedFile() upload: Parameters<FileService["upload"]>[3],
  ) {
    const review = async (file: { moderationId: number; name: string; mimeType: string }, imageDataUrl?: string) => {
      const targetType = dto.purpose === "COMMENT" ? "COMMENT_ATTACHMENT" as const : "FILE" as const;
      const ref = { targetType, targetId: file.moderationId, communityId: dto.communityId, sectionId: null, authorId: user.sub };
      const decision = await this.moderation.evaluate(ref, { title: file.name, body: file.mimeType, imageDataUrl });
      return {
        status: this.moderation.contentStatus(decision),
        record: (tx: Parameters<ModerationService["record"]>[0]) => this.moderation.record(tx, ref, decision),
      };
    };
    return this.files.upload(user, dto.communityId, dto.shared ?? dto.purpose === "CLOUD", upload, {
      doodle: dto.doodle ?? false, reusable: dto.reusable ?? false, review,
    });
  }
}
