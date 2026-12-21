import { NotFoundException } from "@nestjs/common";
import type { Response } from "express";
import { basename, dirname } from "node:path";

function isMissingFileError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, status, statusCode } = error as {
    code?: unknown;
    status?: unknown;
    statusCode?: unknown;
  };
  return code === "ENOENT" || code === "ENOTDIR" || status === 404 || statusCode === 404;
}

export async function sendStoredFile(
  res: Response,
  path: string,
  downloadName?: string,
): Promise<void> {
  const options = { root: dirname(path), dotfiles: "allow" as const };
  const file = basename(path);
  await new Promise<void>((resolve, reject) => {
    const callback = (error?: Error | null) => {
      if (!error) {
        resolve();
        return;
      }
      if (!res.headersSent && isMissingFileError(error)) {
        res.removeHeader("Content-Type");
        res.removeHeader("Content-Disposition");
        reject(new NotFoundException("文件不存在"));
        return;
      }
      reject(error);
    };
    if (downloadName !== undefined) {
      res.download(file, downloadName, options, callback);
    } else {
      res.sendFile(file, options, callback);
    }
  });
}
