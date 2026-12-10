import {
  HttpException, HttpStatus, Injectable, Logger, ServiceUnavailableException,
  type CallHandler, type ExecutionContext, type NestInterceptor,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { defer, finalize } from "rxjs";
import type { AuthUser } from "../auth/current-user.decorator";
import { discardReceivedUpload, type ReceivedUpload } from "./receive-upload";

const PER_PROCESS = 4;

@Injectable()
export class UploadAdmissionInterceptor implements NestInterceptor {
  private readonly accounts = new Set<number>();
  private readonly logger = new Logger(UploadAdmissionInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { user: AuthUser; file?: ReceivedUpload }>();
    return defer(() => {
      const accountId = request.user.sub; // JWT guard runs before the multipart interceptors.
      if (this.accounts.has(accountId) || this.accounts.size >= PER_PROCESS) {
        http.getResponse<Response>().setHeader("Retry-After", "3");
        if (this.accounts.has(accountId)) {
          throw new HttpException("已有上传正在处理，请稍后重试", HttpStatus.TOO_MANY_REQUESTS);
        }
        throw new ServiceUnavailableException("上传服务暂时繁忙，请稍后重试");
      }
      this.accounts.add(accountId);
      return defer(() => next.handle()).pipe(finalize(() => {
        void discardReceivedUpload(request.file).catch(() => {
          this.logger.warn("未能清理上传接收临时文件");
        }).finally(() => this.accounts.delete(accountId));
      }));
    });
  }
}
