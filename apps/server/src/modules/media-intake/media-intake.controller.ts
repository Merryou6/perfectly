import { Body, Controller, Post, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsOptional, Min } from "class-validator";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { MAX_UPLOAD_BYTES } from "../file/file.service";
import { MediaIntakeService } from "./media-intake.service";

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
  constructor(private readonly media: MediaIntakeService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } }))
  upload(
    @CurrentUser() user: AuthUser, @Body() dto: UploadDto,
    @UploadedFile() upload: Parameters<MediaIntakeService["upload"]>[3],
  ) {
    return this.media.upload(user, dto.communityId, dto.shared ?? dto.purpose === "CLOUD", upload, {
      doodle: dto.doodle ?? false,
      reusable: dto.reusable ?? false,
      reviewType: dto.purpose === "COMMENT" ? "COMMENT_ATTACHMENT" : "FILE",
    });
  }
}
