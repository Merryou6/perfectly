import { Type } from "class-transformer";
import {
  IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString,
  Matches, MaxLength, Min, MinLength, ValidateNested,
} from "class-validator";
import { PaginationQueryDto } from "../../../common/dto/pagination-query.dto";

export class UpdateCommunityDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @IsOptional()
  @IsBoolean()
  joinApprovalRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  memberPostingOnly?: boolean;

  @IsOptional()
  @IsIn(["NORMAL", "FROZEN", "ARCHIVED"])
  status?: "NORMAL" | "FROZEN" | "ARCHIVED";
}

export class CreateCommunityDto extends UpdateCommunityDto {
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9-]{0,63}$/)
  slug: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  ownerId?: number;
}

export class PostingRulesDto {
  @IsOptional()
  @IsArray()
  @IsIn(["NORMAL", "POLL", "RATING", "LOTTERY", "QNA", "PREDICTION"], { each: true })
  allowedTypes?: string[];

  @IsOptional()
  @IsArray()
  @IsIn(["title", "body", "attachments", "tags"], { each: true })
  requiredFields?: string[];

  @IsOptional()
  @IsISO8601({ strict: true })
  effectiveAt?: string;
}

export class SectionDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsOptional()
  @IsIn(["NORMAL", "DISABLED"])
  status?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => PostingRulesDto)
  postingRules?: PostingRulesDto | null;
}

export class JoinRequestsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(["PENDING", "APPROVED", "REJECTED", "CANCELLED"])
  status?: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
}

export class ReviewJoinDto {
  @IsIn(["APPROVED", "REJECTED"])
  status: "APPROVED" | "REJECTED";

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}

export class MemberDto {
  @IsOptional()
  @IsBoolean()
  postingRestricted?: boolean;

  @IsOptional()
  @IsBoolean()
  muted?: boolean;

  @IsOptional()
  @IsIn(["ADMIN", "MEMBER"])
  role?: "ADMIN" | "MEMBER";

  @IsOptional()
  @IsIn(["APPROVED", "LEFT"])
  status?: "APPROVED" | "LEFT";

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}
