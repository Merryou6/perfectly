import { Type } from "class-transformer";
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from "class-validator";

export class SavePageSchemaDto {
  @IsObject()
  schema: Record<string, unknown>;
}

export class PublishPageSchemaDto extends SavePageSchemaDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  changeSummary?: string;
}

export class RollbackPageDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  versionId: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  changeSummary?: string;
}

export class GeneratePageDto {
  @IsString()
  @MaxLength(500)
  prompt: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  baseVersionId?: number;
}

export class SuggestCardActionDto {
  @IsString()
  @MaxLength(500)
  prompt: string;

  @IsObject()
  card: Record<string, unknown>;
}

export class PreviewPageDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  versionId?: number;

  @IsOptional()
  @IsObject()
  schema?: Record<string, unknown>;
}

export class PublishVersionDto extends PreviewPageDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  changeSummary?: string;
}
