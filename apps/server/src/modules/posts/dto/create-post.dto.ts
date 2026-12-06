import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, Min } from "class-validator";
import { UpdatePostDto } from "./update-post.dto";

export const postTypes = ["NORMAL", "POLL", "RATING", "LOTTERY", "QNA", "PREDICTION"] as const;

export class CreatePostDto extends UpdatePostDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  communityId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  sectionId: number;

  @IsOptional()
  @IsIn(postTypes)
  postType?: typeof postTypes[number];
}
