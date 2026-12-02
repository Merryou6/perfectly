/**
 * 审核模块独立请求适配层（隔离自原 request.ts，避免覆盖主工程 services/request.ts）
 * -------------------------------------------------------------
 * 约定：后端统一响应体形如 { code, message, data, requestId }，
 * code === 0 视为成功；若后端直接返回 data，本层也能兼容。
 */

import Taro from '@tarojs/taro';
import { ENV } from '../config/env';

const BASE_URL = ENV.API_BASE;

/** 业务异常：页面只处理这一种，避免每处都判断 code */
export class ApiError extends Error {
  code: number;
  requestId?: string;

  constructor(code: number, message: string, requestId?: string) {
    super(message);
    this.code = code;
    this.requestId = requestId;
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOptions {
  url: string;
  method?: Method;
  data?: Record<string, any>;
  /** 是否自动带 token，默认 true */
  withAuth?: boolean;
}

/** 读取登录态里的 token：优先读取主工程 perfectly_token，兼容 auth_session */
function getToken(): string {
  try {
    const primaryToken = Taro.getStorageSync(ENV.TOKEN_STORAGE_KEY);
    if (primaryToken && typeof primaryToken === 'string') return primaryToken;

    const session = Taro.getStorageSync(ENV.AUTH_STORAGE_KEY);
    if (!session) return '';
    return typeof session === 'string' ? session : session.token || '';
  } catch (e) {
    return '';
  }
}

/** 拼接请求 URL：兼容 BASE_URL 带 /api/v1 前缀与裸域名的两种配置 */
function buildUrl(url: string): string {
  const base = BASE_URL.replace(/\/+$/, '');
  if ((base.endsWith('/api/v1') || base.endsWith('/api')) && url.startsWith('/api/')) {
    return `${base}${url.slice(4)}`;
  }
  return `${base}${url}`;
}

/** 把对象里的 undefined / 'ALL' 过滤掉，避免拼出空参数 */
function cleanParams(data?: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  if (!data) return out;
  Object.keys(data).forEach((key) => {
    const value = data[key];
    if (value === undefined || value === null || value === '' || value === 'ALL') return;
    out[key] = value;
  });
  return out;
}

export async function request<T>(options: RequestOptions): Promise<T> {
  const { url, method = 'GET', data, withAuth = true } = options;

  const header: Record<string, string> = { 'Content-Type': 'application/json' };
  if (withAuth) {
    const token = getToken();
    if (token) header.Authorization = `Bearer ${token}`;
  }

  const res = await Taro.request({
    url: buildUrl(url),
    method,
    header,
    data: cleanParams(data),
    timeout: 15000,
  });

  const statusCode = res.statusCode;
  if (statusCode === 401) {
    Taro.showToast({ title: '登录已失效，请重新登录', icon: 'none' });
    Taro.navigateTo({ url: ENV.LOGIN_PAGE });
    throw new ApiError(401, '未登录或登录已失效');
  }

  if (statusCode >= 400) {
    throw new ApiError(statusCode, `请求失败（HTTP ${statusCode}）`);
  }

  const body: any = res.data;

  // 兼容两种返回：{ code, message, data } 与裸 data
  if (body && typeof body === 'object' && 'code' in body) {
    if (body.code === 0 || body.code === 200) return body.data as T;
    throw new ApiError(body.code, body.message || '业务处理失败', body.requestId);
  }
  return body as T;
}
