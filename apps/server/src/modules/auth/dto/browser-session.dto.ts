import { IsUUID, ValidateIf } from "class-validator";

export class BrowserSessionDto {
  @IsUUID("4")
  sessionId: string;
}

export class LogoutDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID("4")
  sessionId?: string;
}
