/**
 * 审核页面的权限与作用域判断（体验层）
 * -------------------------------------------------------------
 * 重要：架构文档 2.7 / 6.1 明确"前端隐藏按钮不构成权限控制"，
 * 这里只负责把不该出现的人挡在页面外、把该禁用的按钮禁用，
 * 真正的越权拦截必须由后端 PermissionService.checkScope 完成。
 */

import Taro from '@tarojs/taro';
import { ENV } from '../config/env';

export type PlatformRole = 'PLATFORM_ADMIN' | 'COMMUNITY_ADMIN' | 'USER';

export interface AuthUser {
  id: number;
  name: string;
  role: PlatformRole;
  /** 社区管理员可管理的社区 ID 集合；平台管理员为空表示全平台 */
  communityIds: number[];
}

function normalizeRole(rawRole?: string): PlatformRole {
  if (rawRole === 'ADMIN' || rawRole === 'PLATFORM_ADMIN') {
    return 'PLATFORM_ADMIN';
  }
  if (rawRole === 'COMMUNITY_ADMIN') {
    return 'COMMUNITY_ADMIN';
  }
  return 'USER';
}

function parseUserObject(rawInput: any): AuthUser | null {
  if (!rawInput) return null;
  const parsed = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
  const user = parsed?.user || parsed;
  if (!user || !user.id) return null;
  return {
    id: Number(user.id),
    name: user.displayName || user.name || user.nickname || user.username || '管理员',
    role: normalizeRole(user.role || user.platformRole),
    communityIds: Array.isArray(user.communityIds)
      ? user.communityIds.map((one: any) => Number(one))
      : [],
  };
}

/** 从登录态里解析当前用户：优先读取主工程 perfectly_user，兼容 auth_session */
export function getAuthUser(): AuthUser | null {
  try {
    const primaryUser = Taro.getStorageSync(ENV.USER_STORAGE_KEY);
    const parsedPrimary = parseUserObject(primaryUser);
    if (parsedPrimary) return parsedPrimary;

    const legacySession = Taro.getStorageSync(ENV.AUTH_STORAGE_KEY);
    return parseUserObject(legacySession);
  } catch (e) {
    return null;
  }
}

/** 是否平台管理员（全平台可见） */
export function isPlatformAdmin(user: AuthUser | null): boolean {
  return !!user && user.role === 'PLATFORM_ADMIN';
}

/** 是否能进入审核页面：平台管理员、社区管理员可进，普通用户不可进 */
export function canAccessModeration(user: AuthUser | null): boolean {
  if (!user) return false;
  return user.role === 'PLATFORM_ADMIN' || user.role === 'COMMUNITY_ADMIN';
}

/**
 * 能否对某社区的内容执行处置
 * 平台管理员：全部社区
 * 社区管理员：仅自己管理的社区（跨社区操作会被后端拒绝）
 */
export function canReviewCommunity(user: AuthUser | null, communityId: number): boolean {
  if (!user) return false;
  if (user.role === 'PLATFORM_ADMIN') return true;
  if (user.role === 'COMMUNITY_ADMIN') return user.communityIds.includes(communityId);
  return false;
}

/** 页面级守卫：不通过时提示并返回上一页 */
export function guardModerationPage(): AuthUser | null {
  const user = getAuthUser();
  if (!canAccessModeration(user)) {
    Taro.showToast({ title: '无权访问审核页面', icon: 'none' });
    setTimeout(() => {
      Taro.navigateBack({ delta: 1 }).catch(() => {
        Taro.reLaunch({ url: ENV.HOME_PAGE });
      });
    }, 800);
    return null;
  }
  return user;
}
