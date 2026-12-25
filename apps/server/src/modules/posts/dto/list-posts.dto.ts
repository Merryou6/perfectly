import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsInt, IsOptional, Min } from "class-validator";
import { SearchQueryDto } from "../../../common/dto/search-query.dto";

export class ListPostsDto extends SearchQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  authorId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  communityId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sectionId?: number;

  @Transform(({ value }) => (Array.isArray(value) ? value : [value])
    .flatMap((entry) => typeof entry === "string" ? entry.split(",") : [entry])
    .map((entry) => typeof entry === "string" && /^\d+$/.test(entry) ? Number(entry) : entry))
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsInt({ each: true })
  @Min(1, { each: true })
  tags?: number[];
}
