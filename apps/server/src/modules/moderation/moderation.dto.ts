import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import type { ModerationPolicyScope } from "@perfectly/contracts";
import { ScopedSearchQueryDto } from "../../common/dto/search-query.dto";
import { ModerationTargetType, ModerationVerdict } from "../../generated/prisma/enums";

export class TargetDto {
  @IsIn(Object.values(ModerationTargetType))
  targetType: ModerationTargetType;
}

export class ReviewDto extends TargetDto {
  @IsIn(["PASS", "HIDE", "DELETE"])
  verdict: "PASS" | "HIDE" | "DELETE";

  @IsString()
  @MinLength(1)
  @MaxLength(255)
  reason: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  revision?: string;
}

export class ModerationQueryDto extends ScopedSearchQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  author?: string;

  @IsOptional()
  @IsIn([...Object.values(ModerationTargetType), "ALL"])
  targetType?: ModerationTargetType | "ALL";

  @IsOptional()
  @IsIn([...Object.values(ModerationVerdict), "ALL"])
  status?: ModerationVerdict | "ALL";
}

export class ModerationPolicyDto {
  @IsOptional()
  @IsBoolean()
  aiEnabled?: boolean;

  @IsOptional()
  @IsIn(["PASS", "PENDING"])
  lowRisk?: "PASS" | "PENDING";

  @IsOptional()
  @IsIn(["PASS", "PENDING"])
  mediumRisk?: "PASS" | "PENDING";

  @IsOptional()
  @IsIn(["PASS", "PENDING", "BLOCK"])
  onFailure?: "PASS" | "PENDING" | "BLOCK";
}

export class ModerationPolicyScopeDto {
  @IsOptional()
  @IsIn(["CONTENT", "CLOUD"])
  scope?: ModerationPolicyScope;
}

export class SensitiveWordDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  word?: string;

  @IsOptional()
  @IsIn(["BLOCK", "REVISE", "PENDING"])
  action?: "BLOCK" | "REVISE" | "PENDING";

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
