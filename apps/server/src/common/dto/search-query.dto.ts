import { Transform, Type } from "class-transformer";
import { IsInt, IsOptional, IsString, MaxLength, Min } from "class-validator";
import { PaginationQueryDto } from "./pagination-query.dto";

export class DateQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  from?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  to?: string;
}

export class SearchQueryDto extends DateQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  keyword?: string;
}

export class ScopedSearchQueryDto extends SearchQueryDto {
  @Transform(({ value }) => value === "ALL" ? undefined : value === "" ? value : Number(value))
  @IsOptional()
  @IsInt()
  @Min(1)
  communityId?: number;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  sectionId?: number;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  authorId?: number;
}
