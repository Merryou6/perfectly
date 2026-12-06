import { Allow, ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from "class-validator";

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
