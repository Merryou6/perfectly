import { Type } from "class-transformer";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { Allow, ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from "class-validator";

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
