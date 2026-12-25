import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Min } from "class-validator";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import uploadPolicy from "@perfectly/contracts/upload-policy.json";
import { MediaIntakeService } from "./media-intake.service";
import { diskUploadStorage } from "./receive-upload";
import { UploadAdmissionInterceptor } from "./upload-admission.interceptor";

const { maxUploadBytes: MAX_UPLOAD_BYTES } = uploadPolicy;
const uploadOptions = {
  storage: diskUploadStorage,
  limits: { fileSize: MAX_UPLOAD_BYTES + 1, files: 1, fields: 8, parts: 10, fieldSize: 256, fieldNameSize: 32 },
};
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
  @IsUUID()
  originalId?: string;

  @IsOptional()
  @IsUUID()
  folderId?: string;

  @IsOptional()
  @IsUUID("4")
  uploadId?: string;

  @IsOptional()
  @IsIn(["POST", "COMMENT", "CLOUD", "CHANNEL"])
  purpose?: "POST" | "COMMENT" | "CLOUD" | "CHANNEL";
}

class DecorationUploadDto {
  @IsOptional()
  @IsUUID("4")
  uploadId?: string;
}

@Controller()
@UseGuards(JwtAuthGuard)
export class MediaIntakeController {
  constructor(private readonly media: MediaIntakeService) {}

  @Post("files")
  @UseInterceptors(UploadAdmissionInterceptor, FileInterceptor("file", uploadOptions))
  upload(
    @CurrentUser() user: AuthUser, @Body() dto: UploadDto,
    @UploadedFile() upload: Parameters<MediaIntakeService["upload"]>[3],
  ) {
    return this.media.upload(user, dto.communityId, dto.shared ?? dto.purpose === "CLOUD", upload, {
      doodle: dto.doodle ?? false,
      reusable: dto.reusable ?? false,
      originalId: dto.originalId,
      folderId: dto.folderId,
      uploadId: dto.uploadId,
      reviewType: dto.purpose === "COMMENT" ? "COMMENT_ATTACHMENT" : "FILE",
    });
  }

  @Post("communities/:communityId/decoration/assets")
  @UseInterceptors(UploadAdmissionInterceptor, FileInterceptor("file", uploadOptions))
  uploadDecoration(
    @CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number,
    @Body() dto: DecorationUploadDto, @UploadedFile() upload: Parameters<MediaIntakeService["uploadDecoration"]>[2],
  ) {
    return this.media.uploadDecoration(user, communityId, upload, dto.uploadId);
  }

  @Get("communities/:communityId/decoration/assets/:assetId")
  decorationStatus(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number,
    @Param("assetId", new ParseUUIDPipe()) assetId: string) {
    return this.media.decorationStatus(user, communityId, assetId);
  }
}
