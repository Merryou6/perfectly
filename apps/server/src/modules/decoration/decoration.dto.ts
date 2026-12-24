import { Type } from 'class-transformer';
import { IsIn, IsInt, IsObject, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import type { DecorationDocument, DecorationResourceKind, GenerateDecoration } from '@perfectly/contracts';

export class RevisionDto {
  @IsInt() @Min(0) expectedRevision: number;
  @ValidateIf((_,v)=>v!==null) @IsInt() @Min(1) baseVersionId: number|null;
}
export class DraftDto extends RevisionDto {
  @IsObject() document: DecorationDocument;
  @IsOptional() @IsInt() @Min(1) sourceVersionId?: number|null;
  @IsOptional() @IsString() @MaxLength(80) generationId?: string;
}
export class ReleaseDto extends RevisionDto {
  @Matches(/^[\w-]{1,80}$/) operationId: string;
  @IsString() @Length(1,255) @Matches(/\S/) changeSummary: string;
}
export class RollbackDto extends ReleaseDto { @IsInt() @Min(1) targetVersionId: number }
export class GenerateDto extends RevisionDto {
  @IsObject() document: DecorationDocument;
  @IsString() @Length(1,500) @Matches(/\S/) prompt: string;
  @IsIn(['all','theme','order','block']) scope: GenerateDecoration['scope'];
  @IsOptional() @IsString() @MaxLength(32) pageKey?: string;
  @IsOptional() @IsString() @MaxLength(64) blockId?: string;
}
export class PageDto {
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(1000000) page?: number;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(50) pageSize?: number;
}
export class ResourcesDto extends PageDto {
  @IsIn(['sections','posts','channels','tags','assets','leaderboards','members','fields']) kind: DecorationResourceKind;
  @IsOptional() @IsString() @MaxLength(100) query?: string;
}
export class ViewDto { @IsOptional() @IsString() @MaxLength(32) pageKey?: string }
export class AppearanceDto { @IsOptional() @Type(()=>Number) @IsInt() @Min(1) sectionId?: number }
export class DataDto extends AppearanceDto {
  @Matches(/^(default|[1-9]\d{0,9})$/) versionId: string;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(1000000) page?: number;
}
export class ActionDto {
  @ValidateIf((_,v)=>v!==null) @IsInt() @Min(1) versionId: number|null;
  @IsOptional() @IsString() @MaxLength(64) itemId?: string;
}
export class PreviewDto extends ViewDto {
  @IsObject() document: DecorationDocument;
  @IsIn(['guest','member']) perspective: 'guest'|'member';
  @IsOptional() @IsString() @MaxLength(64) blockId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(1000000) page?: number;
  @IsOptional() @IsInt() @Min(1) sectionId?: number;
  @IsOptional() @IsInt() @Min(1) postId?: number;
}
