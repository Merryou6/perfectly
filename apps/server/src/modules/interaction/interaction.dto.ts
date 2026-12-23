import { Type } from "class-transformer";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { Allow, ArrayMaxSize, IsArray, IsBoolean, IsInt, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf, ValidateNested } from "class-validator";

class CommentScoreDto {
  @IsInt()
  @Min(1)
  targetId: number;

  @IsInt()
  @Min(0)
  @Max(100)
  score: number;
}

export class CommentDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  parentId?: number | null;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(4000)
  body?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID("4", { each: true })
  fileIds?: string[];
}

export class CreateCommentDto extends CommentDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => CommentScoreDto)
  score?: CommentScoreDto;

  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  predictionOptionId?: number;
}

export class PostRatingDto {
  @IsInt()
  @Min(1)
  @Max(5)
  score: number;
}

export class ParticipationDto {
  @Allow()
  value?: unknown;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;

  @IsOptional()
  @IsBoolean()
  includeComment?: boolean;
}

export class ResolveSpecialDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  optionId?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  commentId?: number;
}

export class DiscussionQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  parentId?: number;
}
