import { IsBoolean, IsString, MaxLength, ValidateIf } from "class-validator";

export class LoginDto {
  @IsString()
  @MaxLength(32)
  username: string;

  @IsString()
  @MaxLength(72)
  password: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  autoLogin?: boolean;
}
