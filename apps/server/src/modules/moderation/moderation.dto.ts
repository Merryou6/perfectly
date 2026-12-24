import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, Min, Max, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from "class-validator";
import { moderationModes, moderationRuleLength, moderationRuleLimit, type ModerationMode, type ModerationPolicyScope, type ModerationPreviewInput, type ModerationRule } from "@perfectly/contracts/moderation-policy";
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
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  targetId?: number;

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

class ModerationRuleDto implements ModerationRule {
  @IsString()
  @MinLength(1)
  @MaxLength(moderationRuleLength)
  text: string;

  @IsBoolean()
  enabled: boolean;
}

export class ModerationPolicyDto {
  @IsOptional()
  @IsBoolean()
  aiEnabled?: boolean;

  @IsOptional()
  @IsIn(moderationModes)
  mode?: ModerationMode;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(moderationRuleLimit)
  @ValidateNested({ each: true })
  @Type(() => ModerationRuleDto)
  modelRules?: ModerationRuleDto[];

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

export class ModerationPreviewDto implements ModerationPreviewInput {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  text: string;

  @IsOptional()
  @IsIn(["LOW", "MEDIUM", "HIGH", "FAILURE"])
  modelResult?: ModerationPreviewInput["modelResult"];

  @IsOptional()
  @IsBoolean()
  sectionReview?: boolean;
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
