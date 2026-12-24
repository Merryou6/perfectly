import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from "class-validator";
import type { DriveCategory, DriveEntriesQuery, DriveFolderMode, DriveSort, DriveView } from "@perfectly/contracts";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";

export class DriveListDto extends PaginationQueryDto implements DriveEntriesQuery {
  @IsOptional()
  @IsUUID()
  folderId?: string;

  @IsOptional()
  @IsUUID()
  fileId?: string;

  @IsOptional()
  @IsIn(["FOLDER", "RECENT", "MINE", "CATEGORY", "SEARCH"])
  view?: DriveView;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  keyword?: string;

  @IsOptional()
  @IsIn(["IMAGE", "VIDEO", "AUDIO", "DOCUMENT", "ARCHIVE", "OTHER"])
  category?: DriveCategory;

  @IsOptional()
  @IsIn(["PENDING", "PUBLISHED", "HIDDEN"])
  reviewStatus?: DriveEntriesQuery["reviewStatus"];

  @IsOptional()
  @IsIn(["NAME", "SIZE", "UPLOADED", "UPDATED"])
  sortBy?: DriveSort;

  @IsOptional()
  @IsIn(["asc", "desc"])
  order?: "asc" | "desc";
}

export class FolderQueryDto {
  @IsOptional()
  @IsUUID()
  parentId?: string;
}

export class CreateDriveFolderDto extends FolderQueryDto {
  @IsString()
  @MaxLength(255)
  name: string;
}

export class ChangeDriveEntryDto extends FolderQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsIn(["AUTO_RENAME", "SKIP"])
  onConflict?: "AUTO_RENAME" | "SKIP";
}

export class DrivePolicyDto {
  @IsIn(["ADMIN_ONLY", "SELECTED_USERS", "ALL_MEMBERS"])
  mode: DriveFolderMode;

  @IsArray()
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  userIds: number[];
}

export class RemoveDriveFolderDto {
  @IsString()
  @MaxLength(64)
  revision: string;
}
