import { Type } from "class-transformer";
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString,
  Matches, MaxLength, Min, MinLength, ValidateNested,
} from "class-validator";
import { SearchQueryDto } from "../../../common/dto/search-query.dto";
import { PaginationQueryDto } from "../../../common/dto/pagination-query.dto";
import type { ReorderSectionsInput } from "@perfectly/contracts";

export class ListManagedCommunitiesDto extends SearchQueryDto {
  @IsOptional()
  @IsIn(["NORMAL", "FROZEN", "ARCHIVED"])
  status?: "NORMAL" | "FROZEN" | "ARCHIVED";
}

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

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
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
  @ArrayMinSize(1)
  @ArrayMaxSize(6)
  @IsIn(["NORMAL", "POLL", "RATING", "LOTTERY", "QNA", "PREDICTION"], { each: true })
  allowedTypes?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @IsIn(["title", "body", "attachments", "tags"], { each: true })
  requiredFields?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(160, { each: true })
  guidelines?: string[];

  @IsOptional()
  @IsBoolean()
  reviewRequired?: boolean;

  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^.+T.+(?:Z|[+-]\d{2}:\d{2})$/i, { message: "规则生效时间必须包含时区" })
  effectiveAt?: string;
}

export class SectionDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;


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

export class ReorderSectionsDto implements ReorderSectionsInput {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  sectionIds: number[];
}

export class JoinRequestsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(["PENDING", "APPROVED", "REJECTED", "CANCELLED", "ALL"])
  status?: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "ALL";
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
