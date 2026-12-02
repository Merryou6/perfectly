/**
 * 全模块唯一的「配置开关」文件
 * -------------------------------------------------------------
 * 拿到本模块后，只要这个文件里的值对得上主工程，代码就能跑；
 * 其余文件都不需要手动改路径、改 storage key、改接口地址。
 */

declare const __API_BASE__: string | undefined;

export const ENV = {
  /** 后端基地址：优先读构建注入的 __API_BASE__ 或 TARO_APP_API_BASE */
  get API_BASE(): string {
    if (typeof __API_BASE__ !== 'undefined' && __API_BASE__) {
      return __API_BASE__;
    }
    const fromEnv =
      typeof process !== 'undefined' && process.env ? (process.env as any).TARO_APP_API_BASE : '';
    return fromEnv || 'http://127.0.0.1:3000/api/v1';
  },

  /**
   * 是否使用 mock 数据。
   * true  = 不请求后端，8 条内置队列数据，所有交互都能点（答辩演示最稳）
   * false = 走真实接口，需要后端已实现审核相关接口
   * 也支持 .env 里写 TARO_APP_USE_MOCK=false 临时切换，不用改代码。
   */
  get USE_MOCK(): boolean {
    const fromEnv =
      typeof process !== 'undefined' && process.env ? (process.env as any).TARO_APP_USE_MOCK : '';
    if (fromEnv === 'false') return false;
    if (fromEnv === 'true') return true;
    return true;
  },

  /** 主工程登录态存储 key（对齐 services/request.ts 与 store/auth.ts） */
  TOKEN_STORAGE_KEY: 'perfectly_token',
  USER_STORAGE_KEY: 'perfectly_user',

  /** 兼容独立演示时的旧 storage key */
  AUTH_STORAGE_KEY: 'auth_session',

  /** 登录页路径：401 时跳这里 */
  LOGIN_PAGE: '/pages/login/index',

  /** 首页路径：无权访问且无上级页面时兜底跳回 */
  HOME_PAGE: '/pages/feed/index',

  /** 审核队列页路径（app.config.ts 里注册的路径要与此一致） */
  MODERATION_LIST_PAGE: '/pages/admin/moderation/index',

  /** 审核详情页路径（app.config.ts 里注册的路径要与此一致） */
  MODERATION_DETAIL_PAGE: '/pages/admin/moderation/detail',

  /** 列表分页大小 */
  PAGE_SIZE: 10,

  /** 处置成功后返回列表的延迟（毫秒），留给 Toast 展示 */
  BACK_DELAY: 900,
};

export default ENV;
