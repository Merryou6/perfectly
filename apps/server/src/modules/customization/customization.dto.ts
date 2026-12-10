import { Type } from "class-transformer";
import { Allow, ArrayMaxSize, IsArray, IsObject, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested, IsDefined } from "class-validator";

export class FieldDto {
  @Allow()
  defaultValue?: unknown;

  @IsOptional()
  @IsObject()
  constraints?: Record<string, unknown>;

  @IsOptional()
  @Matches(/^[a-z][a-z0-9_]{0,39}$/)
  key?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  name?: string;

  @IsOptional()
  @IsIn(["NUMBER", "TEXT", "BOOLEAN", "DATE"])
  kind?: string;

  @IsOptional()
  @IsBoolean()
  public?: boolean;

  @IsOptional()
  @IsBoolean()
  memberEditable?: boolean;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class ProfileCardDto {
  @IsArray()
  @ArrayMaxSize(20)
  @IsInt({ each: true })
  @Min(1, { each: true })
  fieldIds: number[];
}

export class FieldValueDto {
  @ValidateIf((_, value) => value !== null)
  @IsDefined()
  value: unknown;
}

export class BatchFieldValueItemDto extends FieldValueDto {
  @IsInt()
  @Min(1)
  fieldId: number;
}
export class BatchFieldValueDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => BatchFieldValueItemDto)
  values: BatchFieldValueItemDto[];
}

export class LeaderboardDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  fieldId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @IsOptional()
  @IsIn(["ASC", "DESC"])
  direction?: "ASC" | "DESC";

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsBoolean()
  public?: boolean;
}

export class ThemeDto {
  @IsOptional()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  accentColor?: string;

  @IsOptional()
  @IsIn(["LIGHT", "DARK", "SYSTEM"])
  mode?: string;

  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsUUID("4")
  backgroundFileId?: string | null;
}
