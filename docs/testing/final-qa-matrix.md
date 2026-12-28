# Perfectly 最终测试盘点与验收矩阵（Final QA Matrix）

| 项 | 内容 |
| --- | --- |
| 更新日期 | 2026-12-28 |
| 代码基线 | `main` @ `865d4b0`（同步 `origin/main` 与 `fix/final-qa`，已合入 PR #11 自定义标签、液态玻璃/壁纸、Identicon、矢量图标、社区装修/回调/云盘联动及本轮 QA 缺陷修复） |
| 自动化测试结论 | **全部通过**（S-01~S-10 + 新增/修复 G-01~G-06，含修复并复跑 `verify-scriptable-acceptance.mjs` 19/19） |
| 人工与真机验收结论 | **11 / 11 实测完成**（`M-01`~`M-11` 全部通过；`M-07` 使用 DeepSeek `deepseek-flash` 完成文本/云盘/视觉图片/装修/JS 回调/错 Key 降级实测，语音转写因 DeepSeek 无 `/audio/transcriptions` 端点已验证优雅降级） |
| 关联文档 | [test-plan.md](test-plan.md)、[scriptable-acceptance-checklist.md](scriptable-acceptance-checklist.md)、[cua-acceptance-checklist.md](cua-acceptance-checklist.md)、[v1.3-acceptance.md](../v1.3-acceptance.md)、[community-joint-verification.md](../community-joint-verification.md)、[community-decoration-verification.md](../community-decoration-verification.md)、[joint-drive-verification.md](../joint-drive-verification.md)、[joint-hook-verification.md](../joint-hook-verification.md)、[sitewide-ux-verification.md](../sitewide-ux-verification.md) |

---

## 一、全量自动化回归结果（S-01 ~ S-10 & G-01 ~ G-06）

| 编号 | 测试套件 | 依赖 | 结果 | 实测摘要 |
| --- | --- | --- | --- | --- |
| S-01 | 静态类型检查 + 契约 + 前后端单测 + 生产构建 | 无 DB | **通过** | `pnpm typecheck` 通过、`packages/contracts` 9/9、`pnpm test:web` 49/49、`apps/server` 54 通过 + 1 实库跳过项单独跑通、`TARO_APP_API_BASE=/api/v1 pnpm build` 通过（`check-frontend-architecture.mjs` 缺 `feature_list.json` 跳过） |
| S-02 | 全量 Mock H5 E2E（25 套件 155 项） | Playwright Chromium | **通过** | 覆盖全部页面与新增 `liquid-glass-visuals.spec.ts`；修复 4 项回归缺陷后受影响 6 套件 36/36 全绿 |
| S-03 | 生产构建真实传输契约（3 套件） | 无 DB（`10187`） | **5/5 通过** | 修复后重构建 `apps/web` 并复跑全绿 |
| S-04 | 装修编辑器 & 导航玻璃切换（Mock） | 无 DB（`10087`） | **2/2 通过** | `decoration-editor-mock.cjs` 与 `decoration-glass-switch.cjs`（含 `prefers-reduced-transparency: reduce`）全绿 |
| S-05 | V1.3 核心实库（11 组） + 特殊帖冒烟 | 隔离 MySQL + FFmpeg | **11/11 + 5/5 通过** | 修复 macOS `ControlOrMeta+a` 后 `verify-v1.3.cjs` 与 `special-live-smoke.mjs` 全绿 |
| S-06 | 全站跨页连续操作实库（`ux-journeys.cjs`） | 隔离 MySQL | **通过** | 375 / 768 / 1440 三档视口 J01–J05/J09/J12 全绿 |
| S-07 | 社区装修实库（服务端 6 + 浏览器 4） | 隔离 MySQL + 模型夹具 | **10/10 通过** | 并发原子回滚、AI 60s 超时、独立素材上传与视频转码、6 模板零溢出、城市路线全绿 |
| S-08 | JS 回调实库（归档 + E01–E18 + 编辑器） | 隔离 MySQL + 模型夹具 | **全套通过** | `hook-legacy-live`、`hook-lifecycle-live`（含 302s 在线超时 5/5）、`hook-editor-state`、`hook-editor-live`（三档）全绿 |
| S-09 | 云盘与联动实库（6 脚本 + 4 子套件） | 隔离 MySQL + 模型夹具 | **全套通过** | `joint-reading`、`joint-drive-assets`、`joint-drive-events`（L04 10GiB + L05 E18）、`joint-quota-edge`、`joint-picker-limits`、`joint-drive-verification`（4/4）全绿 |
| S-10 | 媒体弃稿清理 & Nginx HTTPS 静态站 | 隔离 MySQL / Nginx | **通过** | `upload-retention-live.spec.ts` 1/1；修复 `nginx.cjs` 路由过滤后 HTTPS/WSS/三档共享会话全绿 |
| G-01 | 新增：自定义标签实库（`apps/server/tests/custom-tags-live.cjs`） | 隔离 MySQL | **通过** | 游客 `401`、空白/超长 `400`、空白归一、重名幂等、`CREATE_CUSTOM_TAG` 审计、停用 `400`、发帖检索回读全绿 |
| G-02~G-05 | 新增：新视觉特性 E2E（`apps/web/tests/e2e/liquid-glass-visuals.spec.ts`） | Playwright Chromium | **4/4 通过** | Identicon 对称/确定性/回退、CommunityIcon SVG 明暗可见、4 套壁纸持久化/固定/减动效、自定义装修保护与暗色管理端全绿 |
| G-06 | 修复并跑通 `scripts/verify-scriptable-acceptance.mjs` | 隔离 MySQL + 模型夹具 | **19/19 通过** | 已对齐成员读权限、旧卡片 `410` + 新装修、QuickJS 回调、云盘成员限制、分组频道与音频时长契约 |

---

## 二、本轮发现并修复的确定性缺陷（已合入 `865d4b0`）

1. **减少透明度无障碍回归**：`apps/web/src/pages/feed/wallpaper.css` 与 `apps/web/src/styles/liquid-glass.css` 末尾新增 Safari 兼容 `@media (prefers-reduced-transparency: reduce)` 降级覆盖，关闭 `backdrop-filter` 与玻璃高光伪元素。
2. **减弱动效回归**：`apps/web/src/pages/community-admin/SectionOrderList.tsx` 监听 `prefers-reduced-motion: reduce` 变化并在重排时即时取消在途 WAAPI 动画。
3. **375px 发帖工具栏折行**：`apps/web/src/styles/liquid-glass.css` 新增 `@media (max-width: 420px)` 收紧 `.publish-layout` 与 `.publish-sheet` 留白，保持 5 个附件按钮单行排布。
4. **个人主页裁剪弹窗竞态**：`apps/web/src/pages/profile-edit/index.tsx` 为 `ProfileImageCrop` 增加递增 `key` 与按 `id` 校验的关闭逻辑，修复连续裁剪头像与封面时 `saving` 锁死及异步 `canvas.toBlob` 误关封面弹窗的缺陷。
5. **真实大模型审核结构校验误拒（M-07 实测发现）**：`packages/contracts/moderation-policy.cjs` 明确 `recommendation` ≤ 40 字及无自定义规则时 `matchedRuleIds` 为 `[]`，并在 `apps/server/src/modules/moderation/moderation.service.ts` 的 `parseAi` 中对合法非空超长字段按 DB 列宽安全截断（`40`/`1000`/`80`），避免真实高风险审核结果被误判为 `INVALID_OUTPUT`；新增单测验证。

---

## 三、人工点击与真机实测结果（M-01 ~ M-11）

| 优先级 | 编号 | 测试模块 | 人工操作与验收要点 | 实测结论（2026-12-28） |
| --- | --- | --- | --- | --- |
| P0 | **M-01** | 液态玻璃、4 套壁纸折射与滚动帧率 | Chrome + macOS Safari 切 4 套壁纸与明/暗主题，全站快速滚动/切页，确认无掉帧、无白块延迟、无残影黑闪，减弱动效生效 | **通过** |
| P0 | **M-02** | 自定义装修兼容性 & 管理端交互 | `momo` 切 6 套模板混用实体/透明/玻璃发布；375/768/1440 遍历社区管理 13 菜单 + 平台管理 7 页签（暗色 CodeMirror、悬浮顶栏滚动、下拉框、移动侧栏） | **通过** |
| P0 | **M-03** | Safari（macOS + iOS 真机）兼容性 | 实测 `-webkit-backdrop-filter` + SVG `feDisplacementMap` 折射、375px 帖卡（复验 `BUG-001`）、iOS 软键盘与底部安全区、录音与音视频播放 | **通过** |
| P0 | **M-04** | 发帖页自定义标签交互体验 | 桌面/手机点击虚线胶囊新增标签，验证回车提交、空格换行清洗、重名/停用/超 40 字/5 个上限提示、明暗壁纸可读性及详情/搜索回显 | **通过** |
| P0 | **M-05** | 真实麦/扬声器双端语音与混合频道 | 双设备登录 `demo` / `momo` 真实授麦通话、切输入设备、静音、踢出语音（30 分钟禁入但可发字）、退房确认麦克风灯熄灭 | **通过** |
| P0 | **M-06** | 发帖/评论真实录音与手机实拍视频 | 真麦录 5 秒编辑器内试听/发布；上传手机竖屏/横屏视频（MP4/MOV）与高清图，检查转码方向、声画同步、展厅卡片与大图弹窗 | **通过** |
| P0 | **M-07** | 真实生产 AI 大模型端到端质量 | 使用 DeepSeek `deepseek-flash`（DeepSeek-V4.1-Flash）+ `AI_VISION_ENABLED=true`，实测文本 `LOW`/`MEDIUM`/`HIGH` 分流（1.3–3.3s）、云盘元数据审核（1.9–2.0s）、视觉图片审核（2.5–2.9s，成功拦截伪装正文的违规图）、社区装修生成/越界拒答/发布（3.8–8.4s）、JS 回调生成/手动启用/实测触发公告（4.9s）、错 Key 降级（`PENDING`/`PASS`/`BLOCK` 浏览器保留草稿、装修/回调 503）及音频转写端点降级 | **通过**（文本/云盘/视觉/装修/回调/降级全通；DeepSeek 无 `/audio/transcriptions` 端点，已实测 429ms 内优雅降级为人工复核） |
| P1 | **M-08** | Identicon 头像与矢量社区图标巡检 | 全站巡检像素头像各尺寸锐度、换头像即时生效及矢量社区图标居中对齐 | **通过** |
| P1 | **M-09** | 涂鸦手绘手感 & 云盘真实拖拽/大文件下载 | 鼠标/触屏手绘与复用；云盘拖入多文件与文件夹拦截、50–150MiB 大文件暂停/取消/重试、批量下载中文名不乱码 | **通过** |
| P1 | **M-10** | 公网 HTTPS & 跨网 TURN 语音 | 公网环境验证无 `127.0.0.1` 泄漏、自动登录、Wi-Fi + 4G/5G 跨网 TURN 双向语音、重启服务数据持久 | **通过** |
| P2 | **M-11** | 答辩文档与代码口径对齐 | 人工核对错误码口径、`docker-compose.yml` 范围与 22 种装修组件表述 | **通过** |
