import { BadRequestException } from "@nestjs/common";
import type { EditMemberProfileInput, MemberGender, ProfilePinInput } from "@perfectly/contracts";
import { plainToInstance } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, validateSync } from "class-validator";

class MemberProfileDto implements EditMemberProfileInput {
  @IsString()
  @MaxLength(32)
  displayName: string;

  @IsString()
  @MaxLength(160)
  bio: string;

  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(16, { each: true })
  interests: string[];

  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d{3}-\d{2}-\d{2}$/)
  birthDate?: string | null;

  @IsOptional()
  @IsIn(["FEMALE", "MALE", "OTHER"])
  gender?: MemberGender | null;

  @IsOptional()
  @IsBoolean()
  removeAvatar?: boolean;

  @IsOptional()
  @IsBoolean()
  removeCover?: boolean;
}

export class ProfilePinDto implements ProfilePinInput {
  @IsOptional()
  @IsInt()
  @Min(1)
  postId: number | null;
}

export function memberProfileInput(raw: unknown): EditMemberProfileInput {
  let parsed: unknown;
  try {
    parsed = typeof raw === "string" ? JSON.parse(raw) : null;
  } catch {
    throw new BadRequestException("个人资料格式无效");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new BadRequestException("个人资料格式无效");
  const dto = plainToInstance(MemberProfileDto, parsed);
  if (validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }).length) throw new BadRequestException("请检查个人资料的字段和长度");
  const displayName = dto.displayName.trim();
  if (!displayName) throw new BadRequestException("昵称不能为空");
  if (dto.birthDate) {
    const date = new Date(dto.birthDate + "T00:00:00Z");
    const today = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dto.birthDate || dto.birthDate > today) {
      throw new BadRequestException("请输入有效的生日，日期不能晚于今天");
    }
  }
  return { ...dto, displayName, bio: dto.bio.trim(), interests: [...new Set(dto.interests.map((item) => item.trim()).filter(Boolean))] };
}
