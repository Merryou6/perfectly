import { Transform, Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from "class-validator";
import { DateQueryDto, SearchQueryDto } from "../../common/dto/search-query.dto";

export class UserQueryDto extends SearchQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  username?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  displayName?: string;

  @IsOptional()
  @IsIn(["ACTIVE", "DISABLED", "DELETED"])
  status?: "ACTIVE" | "DISABLED" | "DELETED";
}

export class AccountStatusDto {
  @IsIn(["ACTIVE", "DISABLED", "DELETED"])
  status: "ACTIVE" | "DISABLED" | "DELETED";

  @Transform(({ value }) => typeof value === "string" ? value.trim() : value)
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  reason: string;
}

export class StatisticsQueryDto extends DateQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  communityId?: number;
}
