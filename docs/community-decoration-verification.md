# 社区装修验收记录

2026年12月25日按[装修方案第十节](Perfectly社区装修与全局视觉系统重构实施方案.md#acceptance)复核。主树业务代码为`38e2d07`，合并专项至`756c7c7`，空列表与长标题用例见`40686b7`。使用Chromium 159.0.8154.6，视口宽度为375、768、1440个CSS像素。`momo`为社区管理员，`demo`为成员，`admin`为平台管理员，`newbie`和未登录窗口用于验证受限访问。不同专项另外创建社区和独立账号。

下表的`.log`、图片路径相对于主工作树的`.local/`，另标工作树的除外。`.spec.ts`是[模拟浏览器用例](../apps/web/tests/e2e)，最终日志为`init-stable.log`。真实开发H5用10086端口，正式H5用10187端口，API用3000端口。联调环境、数据库和回归命令见[联合验收记录](community-joint-verification.md)。

| 编号 | 检查及实际结果 | 证据 |
| --- | --- | --- |
| A01 | 从23项迁移的样本升级，清理后旧页和版本均为0。有效背景图98468字节不变，主色保留`#ba4521`，失效背景回退。空库重复部署和种子后仍无旧页。日常库先备份并恢复到副本，再按清单清理2页5版，其他业务及4份共享文件核对一致。 | `db-upgrade.log`、`repeat_upgrade.log`、`db-fresh.log`、`snapshot-files.json` |
| A02 | 社区11无配置时读经典模板，首发后默认组件读和动作均返回409。故意损坏版本后显示系统讨论，原记录未被重写。访客可申请，成员按权限发帖。旧编辑器及`cards`、`theme`进入装修，`card`进入成员资料卡。旧页成员读取为空，已退役写操作返回410。独立主题仅改三字段，存在草稿时返回409。 | `atomic.log`、`server-final-live.log`、`mock-flow.spec.ts`、`card-generation.spec.ts`、`editor-extra.log` |
| A03 | 同一成员及样本对照顶部栏、侧栏、输入框、按钮和内容区位置与宽度，控件顺序、字体、圆角、阴影和透明度一致。延迟切换期间136帧最大位移为0。连续切换时较早失败没有覆盖新社区，搜索内容保留，当前请求失败可重试。 | `navigation/before*.json`、`after*.json`、`frames*.json`及同目录截图，`nav-stable.log` |
| A04 | 彩色图片得到`#0090ac`，近灰及透明图使用回退色，每张均有两组方案。修改主色后链接仍为手动值`#223344`，还原后自动计算。系统及强制明暗切换正常。读取实际计算样式，文字、链接及按钮前景对比度至少4.5，焦点至少3。 | `decoration-appearance.spec.ts`、`server-final-live.log` |
| A05 | 在编辑器切换底色、线性和径向渐变、图片裁剪及平铺。视频静音循环，播放受限和减少动效时用海报。手机可换用独立素材，发布文档没有预览地址。真实视频预览过期后重取，地址失效后显示海报。 | `decoration-appearance.spec.ts`、`decoration-assets.spec.ts`、[真实素材](joint-drive-assets.md) |
| A06 | 左右立绘、纹理、边角、悬浮及封面共六层，装饰层不接收指针事件。分别检查视差、飘雪、樱花、粒子及渐变，减少动效后画布与视差停止。回车选中组件，发布对话框可用`Escape`关闭。 | `decoration-appearance.spec.ts`、`templates/*-scroll.png` |
| A07 | 使用真实会话从社区进入频道、云盘、详情，回到原社区后再切到另一社区。旧字段及广播消失，账号切换使旧文件地址失效。发帖、编辑、评论、榜单、资料卡和两级管理入口另由正式及模拟回归覆盖。 | `stable-live.log`前半段、`stable-release2.log`、`init-stable.log` |
| A08 | 复制、改名、排序、改首页及删除页面后检查自指链接和分区绑定。保留键冲突会提示。验证分区优先、旧公告、帖子、频道、外链窗口、登录返回与受限页。修复手机隐藏快捷入口后全部讨论不可达的问题，复测通过。 | `decoration-pages.spec.ts`、`pf-decor/.local/pages6.log`，修复随`2ebdb96`合入 |
| A09 | 管理员依次添加、配置、移动、复制、隐藏及删除16类组件，保存后核对默认和手机顺序、图文、简介、展厅、快捷入口及字段权限。两组列表独立分页、筛选、重试。未登录访问社区25没有发出装修、文件或上线请求。 | `decoration-pages.spec.ts`、`card-data.spec.ts`、`content.log`、`server-final-live.log` |
| A10 | 社区25的帖子108改名后首页、展厅和全部讨论同步更新，删除后均不再显示。六套模板分别实测无帖及长图文。另在同一分区切换大图信息流和图片网格，紧凑与图文列表随模板发布。分页、视频与特殊帖另由分项回归覆盖。 | `content.log`、`editor-extra.log`、`card-data.spec.ts`、`stable-release2.log` |
| A11 | 同一分区先使用经典详情，取消覆盖并发布后继承长文模板。另在四种详情逐一执行等级拦截、奖励及重试。评论回复、投票、评分、问答、抽奖、竞猜及权限变化由业务专项分别执行。 | `editor-extra.log`、`decoration-preview.spec.ts`、[回调A06、A09、A13及A14](joint-hook-verification.md) |
| A12 | 键盘用`Alt+方向键`重排，城市漫游用拖动把榜单放在公告下方，375px下触摸选中、收起属性、下移再撤销。640px应用手机素材，641px恢复默认。手机隐藏、单独排序及新增删除后两套顺序均读回。 | `decoration-pages.spec.ts`、`decoration-assets.spec.ts`、`editor-extra.log`、`pf-decor/.local/city2.log` |
| A13 | 依次发布经典、战术竞技、城市漫游、胶片摄影、樱花物语、极简阅读，版本号24至29。各做仅外观、撤销、整套、撤销及重做，另测恢复默认后撤销。重复应用结果一致。零帖子、无榜单和长标题各18张图，横向溢出均为0。 | `stable-live.log`开头、`editor-extra.log`、`templates/`、`content/` |
| A14 | 社区28的版本ID为91、92、93。成员在发布前看到经典版，发布后桌面和平板各有两条公告和榜单前五名（60、53、46、39、32），手机只有一条公告且隐藏榜单。保存中输入、失败重试、取消离开、放弃与清稿分别复测。无准入权管理员可以独立管理预览，仍不能读成员内容。 | `pf-decor/.local/city2.log`、`pf-decor/apps/web/.local/joint-city-route/af8a8539/proof.jpg`、`decoration-preview.spec.ts`、联动L01及L07 |
| A15 | 修订7开始，两位管理员同时保存得到200和409，修订只增加1。存在草稿时回滚返回409，发布后回滚到修订10。审计故障使发布返回500，版本和指针均未变。恢复后重放同一操作只生成一版和一条审计，改参数重放返回409，过期动作返回409。 | `s02-live.log`、`atomic.log`。故障请求`d618e4e7-40a8-4ecb-a4ff-8717f1888556` |
| A16 | 历史摘要和预览可读，回滚生成新版本并保留来源，逐字段比对与原快照一致。分区35、榜单11的6条分值及帖子112仍在。跨社区读取原版本返回404。删除已引用素材后回滚被拒绝并指出引用位置。 | `server-final-live.log`、`pf-decor/.local/city2.log`、[联动L06](joint-drive-assets.md) |
| A17 | 本机协议夹具生成整套、配色、指定组件和排序，要求改变平台栏宽时返回不支持项，原稿不变。非法结果400、超时503、未配置503。模拟浏览器验证再次生成、放弃、预览和应用，生成中改标题会丢弃迟到结果。真实模型尚未配置。 | `server-final-live.log`中的`eee67750-b49a-4757-83e2-075abbfa93a7`等7次请求、`s07-live.log`、`card-generation.spec.ts`、`editor-extra.log`、L08 |
| A18 | 实传图片和视频，待审不能绑定，审核后管理与成员入口分别取址。检查重取、失权、换号、删除和频道语音播放。取消共享在隔离库临时更改测试文件的`shared`并恢复，成员读取不再投影该文件，历史快照不变。产品没有独立的取消共享按钮。 | [真实素材与账号切换](joint-drive-assets.md)、`quota-edge2.log`、`identity.log` |
| A19 | 真实与模拟分别检查编辑、发布、成员读取及回滚。越界字段返回路径，配置恰好256KiB可保存，多1字节返回413。模拟请求、媒体和频道检查无业务穿透。真实失败、账号切换和权限撤回后未显示模拟内容。 | `server-final-live.log`、`init-stable.log`、`stable-release2.log`、`intercepted-stable.log` |
| A20 | 仓库回归、正式实库回归、传输拦截及服务端专项结果见联合记录。三档完成首屏、滚动、切换、键盘、视频和返回操作。早期暗色投票白底及紧凑列表间距已修正，按相同视口重看正文和投票区。 | `nav-stable.log`、`content.log`、`tactical-bottom.png`、`templates/sheet-*.jpg` |

## 截图与测量

成员首屏命名为`templates/{classic,tactical,city,film,sakura,reading}-{375,768,1440}.png`，共18张。相同文件名后加`-scroll`为滚动后的正文，`模板名-preview-手机、平板或桌面.png`为编辑器预览。经典版保留讨论列表，战术竞技使用暗色紧凑行，城市漫游突出路线图与分区，胶片摄影用网格展示图片，樱花物语保留边角装饰，极简阅读把较长的正文摘要放在首屏。另存`content/{empty,long}-模板名-宽度.png`检查空状态和长标题折行。

模拟导航三档分别记录46、45、45帧，注入650毫秒延迟后切换耗时733、736、736毫秒。主内容区高度随正文变化，比较其起点和宽度，平台控件同时比较高宽。每个宽度做10轮往返，1440px强制回收后JS堆从22026824字节变为22855272字节。该数值只覆盖这10轮。另测十轮素材切换，对象地址从1个降为0个。真实社区25记录37次本机装修请求，中位耗时24.652毫秒，第95百分位39.762毫秒。

## 复测入口

真实用例在[隔离库环境](community-joint-verification.md#复测入口)中从仓库根目录运行。先给`DATABASE_URL`和API指定同一测试库。`decoration-atomic.cjs`在测试库短暂建立写入故障，退出时清理。`decoration-generation.cjs`分别在未配置模型和启用协议夹具时运行，不能用夹具断言检查真实模型。

```powershell
node apps/server/tests/decoration-live.cjs
node apps/server/tests/decoration-access.cjs
node apps/server/tests/decoration-generation.cjs
node apps/server/tests/decoration-legacy.cjs
node apps/server/tests/decoration-atomic.cjs
node apps/web/tests/deployment/decoration-templates.cjs
node apps/web/tests/deployment/decoration-content.cjs
node apps/web/tests/deployment/joint-city-route.cjs
```

模拟专项在单独终端以`pnpm dev:web:mock`启动，测试终端设置`PERFECTLY_E2E_URL`为对应的本机地址。导航脚本读取改造前保存的三档基准，不要在改造后的页面覆盖基准。

```powershell
node apps/web/tests/deployment/decoration-editor-mock.cjs
node apps/web/tests/deployment/decoration-navigation.cjs after
```

最初分区专项只修改了当前页面的地址片段，命中了已缓存的首页，等待分区列表超时。改为按书签重新打开完整页面，在同一分区发布两版并分别核对列表和详情后通过。移动端先选中组件、收起属性面板，再点下移。补验脚本见`43f154a`。各帖型和各详情样式分组验证，未穷举所有帖型与四种样式的组合。
