# 社区装修验收记录

<a id="current-decoration"></a>
## 当前版本

- 装修编辑器的「自定义」支持直接上传图片和视频，手机素材可单独选择。隔离实库通过`decoration-asset-upload.cjs`，覆盖上传编号复用、视频转码、普通成员拒绝上传、草稿隔离、发布读回和视频分段读取。三份真实素材对应的云盘目录条目与审核记录均为0。真实H5使用Chromium 159.0.8154.6，在1440px完成上传发布，在375px检查成员读回。
- 实体、透明和玻璃按组件设置。模拟H5检查了透明背景、组件玻璃模糊和恢复主题设置。隔离实库拒绝越界值，并验证底色不透明度35%与模糊半径28px可保存、发布并由成员读回。
- 顶部栏与社区导航共用纯色底和1px分隔线，0%为平台底色，100%为主题主色。Chromium 159.0.8154.6在375、768、1440px检查配色、分隔线及延迟资源切换，并在桌面检查未选中社区说明的展开过渡。页面背景与平台导航色分开计算。

模拟H5复测命令为`pnpm --filter @perfectly/web test:e2e decoration-assets.spec.ts decoration-appearance.spec.ts decoration-material.spec.ts decoration-glass.spec.ts`。独立上传的真实API专项使用`node apps/server/tests/decoration-asset-upload.cjs`，先部署迁移并配置带演示数据的隔离API，再将`PERFECTLY_LIVE_BASE`指向该API的本机地址。下文保留各轮历史验收，其中`#glass-complete`对应早期的导航玻璃方案。

## 原版验收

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
| A17 | 本机协议夹具生成整套、配色、指定组件和排序，要求改变平台栏宽时返回不支持项，原稿不变。非法结果400、超时503、未配置503。模拟浏览器验证再次生成、放弃、预览和应用，生成中改标题会丢弃迟到结果。原版五次均在8秒后超时。正式改为60秒并补充封面说明后，真实模型复测通过，见下文。 | `server-final-live.log`中的`eee67750-b49a-4757-83e2-075abbfa93a7`等7次请求、`s07-live.log`、`card-generation.spec.ts`、`editor-extra.log`、L08 |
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

## A17真实模型复测

2026年12月25日，主树`236ae41`，`gpt-6.2-sol`。原版API调用`/chat/completions`时使用8秒超时。下表的五次调用在收到上游响应头之前中止，H5均收到503并保留输入。每次重新读取草稿，修订号仍为2，当前版本仍为1，草稿内容不变。

| 需求 | 原版H5耗时及请求编号 | 诊断进程H5耗时及请求编号 | 延长等待后的结果 |
| --- | --- | --- | --- |
| 整套装修 | 8098毫秒，`4b92da63-636f-41c8-9dcb-5766bdaa99e5` | 12873毫秒，`144c6493-328d-4399-9716-277daf4abb20` | 城市主题和长文详情已生成，地图封面被误报为不支持 |
| 主色 | 8066毫秒，`df74e09a-d6f7-47b3-a3a4-8fd51fd32498` | 9626毫秒，`3fb02eea-1308-494c-bd94-14ca1a3c2669` | 主色改为`#136D63` |
| 调整顺序 | 8061毫秒，`52617469-751c-4f37-94d5-ed78c4e481fd` | 12691毫秒，`178354ed-f6f3-4067-98f2-954660cb3c0a` | 公告移到快捷入口后 |
| 指定组件 | 8084毫秒，`dab68886-81af-45ab-80db-0a63d5d009f5` | 9677毫秒，`a62cd6ed-15e3-453f-8898-a9979f2743d1` | 公告数量由3变为5 |
| 平台栏高度 | 8065毫秒，`9bcda94b-f7ad-4f29-910d-65aace6f3c35` | 8934毫秒，`6221f555-3f06-45d4-8ed8-fc5ea04917cd` | 列为不支持，候选无变更 |

诊断进程只在内存中把生成等待上限改为90秒。上述五次均核对了变更摘要并放弃候选，修订号、当前版本及草稿不变。再次要求生成整套装修时，模型仍未使用地图（`c532ecb2-d810-4e32-82bf-403d3e09f875`），该候选也已放弃。随后要求把平台左栏改成280像素（`bd15b211-e9bc-421a-9388-282351c5753d`），返回不支持，应用按钮不可用。点击“再次生成”，改为只要求城市模板、深青主色和长文详情，9449毫秒后收到候选并手动发布。成员读回见[联合记录](community-joint-verification.md#真实模型复验)。

[生成说明](../apps/server/src/modules/decoration/decoration-generator.service.ts)只列了`cover{height,description}`。[校验规则](../packages/contracts/decoration-policy.cjs)和[封面编辑器](../apps/web/src/decoration/BlockSettings.tsx)均支持`props.asset`。第二个诊断进程保留90秒上限，并在内存中补充封面素材字段和内置素材取值。管理员把第1版复制为本地草稿，使用与首次相同的整套需求。9611毫秒后收到包含`asset.builtin=map`的城市主题（`99a01776-c6fb-42fc-8602-a3f90a8f5e28`），无不支持项。手工发布第3版（`a973f595-aa59-4741-b4d1-5dbdeee00403`），375px成员窗口显示地图封面。

原版A17未通过。两种诊断均未改动仓库实现。证据在`.local/ai-live-1225/`，原版见`api.log`、`a17.log`、`theme.log`和`other.log`，诊断见`long.log`、`retry.log`、`map.log`、`map-member.png`和`db-final.json`。`long.log`因两次地图要求未满足而记为失败。

## A17正式修复复测

2026年12月25日，在隔离库新建社区4。重新构建服务端，直接运行`node apps/server/dist/src/main.js`，未加载诊断脚本或模型夹具。管理窗口1440px，成员窗口375px。原版与诊断结果保留在上节。本次正式代码使用`gpt-6.2-sol`，所有模型请求分别计时60秒，提示词明确了封面素材、模板取值、局部修改范围和不支持项的处理。

| 需求 | H5耗时 | 实际结果 | 请求编号 |
| --- | --- | --- | --- |
| 整套装修 | 10947毫秒 | 城市漫游、深青主色、地图封面和长文详情，放弃后修订号2、版本ID 4不变 | `0b508d45-2ead-4e4a-b407-89d73138d55d` |
| 主色 | 12187毫秒 | 改为`#136D63`，放弃后草稿不变 | `63dd6113-8b1e-4aad-b8f1-0930c922e077` |
| 组件顺序 | 19139毫秒后503，复测15882毫秒 | 首次提示“模型服务不可用”，未改草稿。把相同的第1版复制为本地草稿，按原需求重试，公告移到快捷入口后。放弃后修订号4、版本ID 5不变 | `81c15ae1-31c4-418d-928b-12bc5dd1f30f`、`03cf617c-9c17-47db-9984-a4166542f740` |
| 选中公告组件 | 9604毫秒 | 显示数量由3变为5 | `696b5617-d197-4fe1-9f1f-fac35b7feeff` |
| 平台顶部高度及左栏宽度 | 10879、11259毫秒 | 两次都明确提示不支持，变更摘要为空，未改草稿 | `246a50e9-cc03-41d9-abcc-03b7c57a21c6`、`97ae3a34-66e7-49f1-ac89-bfda6e0a058e` |
| 再次生成整套并应用 | 13435毫秒 | 预览含地图封面，人工确认发布第2版。成员页面和数据库均读到新版本 | `f9c7576b-a7e0-4b4d-aa73-45bf1fe7a742`、发布`72413c14-dab4-493c-8eed-6bb06e2b26ee` |

证据在`.local/ai-live-1225/`。`minute-decor.log`因首次排序503记录失败，`minute-order.log`为独立复测。`minute/`保存候选、管理端截图、`city-member.png`及`db-final.json`。阅读奖励见[联合复测](community-joint-verification.md#正式修复复测)。

交接时用本机协议夹具重跑`node apps/server/tests/decoration-generation.cjs`。整套、主题、指定组件和排序均返回候选，越界要求列为不支持，非法输出返回400。超时样本在60026毫秒返回503，前后草稿修订号仍为8，发布版本ID仍为4。

<a id="glass-complete"></a>
## 完整方案补测与导航玻璃

2026年12月25日，在`nxxxa23-branch`上以`236ae41`为起点补测。上一节及原A01至A20表保留各自的版本和日期。本次沿用已退役卡片的迁移结果，未再次清理日常库。版本1快照无需改表。隔离库`perfectly_test_glass_1225`执行迁移、生成客户端和种子，使用Node.js 22.22.0、pnpm 11.5.1、Chromium 159.0.8154.6。本节文件路径相对于`.local/glass-1225/`。

[完整方案](Perfectly社区装修与全局视觉系统重构实施方案.md#glass-checks)要求顶部和目录按相邻背景取色，主色用于选中、焦点和交互控件。编辑入口为「社区装修 → 主题 → 阅读与材质 → 导航染色比例」。单项重置和恢复模板主题回到42%，恢复背景、三种模板操作和AI候选都保留原比例。

### A01至A20复核

模拟H5使用独立标签页，实库用分开的管理与成员会话。下表列出本轮结果，旧库升级、账号和业务前置条件见文首。S01契约见`472c812`，S02、S03服务端及模拟数据见`e3972d3`，S04导航见`ba3b8f5`，S05页面见`22a37f8`，S06编辑器见`4cd7e0c`，S07模型候选见`d9240b2`。S08复用原有退役和迁移，S09序列化修复与回归脚本见`473fdcb`、`93a699f`。

| 验收 | 环境和实际结果 | 证据 |
| --- | --- | --- |
| A01 | 旧库升级和备份恢复沿用文首记录。隔离空库部署、种子通过 | `deploy.log`、`seed.log` |
| A02 | 实库社区7的默认模板、首发后旧请求409、损坏版本只读回退通过。模拟旧入口跳转通过 | `decoration-atomic.log`、`more-mock.log` |
| A03 | 模拟与正式H5分别检查布局、取色、读回与权限，见下表G01至G07 | `nav-final.log`、`glass-final.log`、`switch.log` |
| A04 | 模拟管理端彩色、近灰、透明图片与双模式手动覆盖通过 | `appearance-final.log` |
| A05 | 模拟管理端渐变、裁剪、手机替图、海报回退与快照排除临时地址通过 | `affected.log`第10至13项 |
| A06 | 模拟画布图层、视差、减少动效和组件选择通过 | `appearance-final.log`、`templates-final/` |
| A07 | 成员切换、退会与换号清除旧色及取址，管理界面保持原配色 | `switch.log`、`assets.log`、`final-init.log` |
| A08 | 模拟管理员复制与删除页面，修复引用后成员可直达，手机保留讨论入口 | `affected.log`第17项 |
| A09 | 模拟管理员编辑22种组件，成员独立翻页、重试。实库检查新增组件的读取和动作 | `affected.log`第1至3、16项、`access-extra.log` |
| A10 | 实库社区10三处同步改名和下架，模拟分区覆盖与默认列表分别生效 | `content-final.log`、`more-mock.log` |
| A11 | 模拟成员四种详情及阅读拦截、实库业务回调通过 | `affected.log`第18项、`verify.log` |
| A12 | 模拟管理员键盘排序、触摸撤销、手机素材和双端顺序读回通过 | `more-mock.log`、`affected.log`、`city.log` |
| A13 | 实库六套模板三种操作与重复应用通过，三档横向溢出均为0 | `templates-final.log`、`content/` |
| A14 | 实库管理员编辑、成员读回、访客隔离，模拟管理员保存失败后重试通过 | `city.log`、`affected.log`第19项 |
| A15 | 实库双管理员从修订37至40复测并发、重放与回滚，审计故障没有留下部分发布 | `decoration-live.log`、`decoration-atomic.log` |
| A16 | 实库管理员比较及回滚，成员读回历史比例，失效素材阻止回滚 | `history.png`、`glass-final.log`、`assets.log` |
| A17 | 真实模型六种请求与协议夹具异常分开执行，模拟迟到响应未改写本地稿 | `ai-real.log`、`ai-action.log`、`fixture-final.log`、`more-mock.log` |
| A18 | 实库管理预览和成员取址分离，素材审核、换号和失权通过 | `assets.log` |
| A19 | 模拟及实库发布、读取、回滚，体积临界值及传输检查通过 | `final-init.log`、`decoration-live.log`、`transport.log` |
| A20 | 完整回归及后补专项通过。三档滚动和过渡截图、内存及耗时见下文 | `final-init.log`、`affected.log`、`nav-final.log` |

### A03导航专项

| 专项 | 操作与结果 | 可复查证据 |
| --- | --- | --- |
| G01 | 方向键从42%到43%，重置后连续拖动到100%，一次撤销回到42%。0%五点均为`#f8fafc`。只调比例时画布底色、取样次数不变。正式H5依次输入0%、42%、100%、42%、70%，取图与预览新增请求均为0。 | `decoration-glass.spec.ts`、`appearance-final.log`、`glass-final.log`、`slider-70.png` |
| G02 | 云盘上传1200×756左绿右橙PNG，42%时左上和左下均为`#99b8b4`，右上为`#fbd1ad`。只换主色，五个点不变。实库渐变右端取另一种橙色`#fa9940`，70%时左侧为`#63938b`，右上为`#f9b678`。滚动截图未见可辨认的正文穿过导航。 | `decoration-appearance.spec.ts`、`live-70.png`、`templates-final/*-scroll.png` |
| G03 | 375、640、641、768、900、901、1440px逐个对照基线。三档46、44、45帧最大位移均为0。901px起侧栏宽240px，375px顶部高56px，横排目录实滚214px，底板279×56px。手机发布按钮切换社区前后维持平台蓝色。搜索内容、失败重试和节点尺寸通过原断言。 | [基线脚本](../apps/web/tests/deployment/decoration-navigation.cjs)、`before*`、`after*`、`faces*`、`mid*.png`、`nav-final.log` |
| G04 | 纯色、两种渐变、透明手机替图、顶部渐隐、遮罩100%、图片存在感0%、403、取样异常、明暗切换、视频有无海报、播放受限、减少动效、减少透明及强制颜色均走过。三档各往返10次，静止后动画、媒体、背景文件请求均为0，窗口尺寸监听3个、可见性监听4个、背景加载及错误监听各1个，切换前后相同。回收后堆用量分别从22.55、22.57、22.57MB到23.42、23.41、23.42MB。 | `appearance-final.log`、`nav-final.log`、`switch.log`。无滤镜路径通过减少透明模拟，未在旧版浏览器实测。 |
| G05 | `momo`和`demo`分别登录。版本ID 40缺省42%，修改至70%经撤销、重做、保存及刷新，成员仍为42%。发布后读回70%，再发布0%仍为0%。回滚后为42%，原快照逐字段相等。 | [实库双会话脚本](../apps/web/tests/deployment/decoration-glass-live.cjs)、`live-42.png`、`live-0.png`、`history.png` |
| G06 | 三种模板操作、单项及主题重置、AI保留0%均通过。成员写入403，空值、字符串、小数、负值、101均返回400且修订不变。访客中性，编辑器外层无染色变量，模拟导航没有可聚焦控件。 | `glass-final.log`、`ai-real.log`、`templates-final.log` |
| G07 | 三档从城市漫游切换到胶片俱乐部，再切街角书架。第二站地图延迟900毫秒，在旧节点脱离后分别触发成功和失败，第三站颜色保持`#fbedc3`，选中项和正文正确。切换中退出登录和主动退会均恢复中性色。六次共442帧，黑底合成时文字最低4.55∶1，焦点色最低3.10∶1，按钮文字及选中标记最低4.63∶1。单测另测白底、最高比例及渐变中段。 | [切换脚本](../apps/web/tests/deployment/decoration-glass-switch.cjs)、`switch-*.json`、`switch.log` |

### 配置、权限与发布

- A01、A02、A15、A16沿用原退役和恢复记录，另在新库重跑`decoration-live.cjs`、`decoration-atomic.cjs`和`decoration-access.cjs`。256KiB边界、跨社区拒绝、并发一次成功一次冲突、发布中断整笔回滚、重复提交、失效动作、损坏快照及版本比较均通过。详见同名日志与`access-extra.log`。
- A04至A12覆盖五类22种组件和手机覆盖、页面配色、列表独立分页与筛选、四种详情、只读预览和键盘操作。新增图文、社区简介、视频展示、链接导航、频道入口、云盘入口在真实发布版读回，越权链接返回404。列表接口单次用时40毫秒。社区10的帖子40在展厅、讨论和首页同步改名及撤下，37次装修请求中位数50.57毫秒，第95百分位93.50毫秒。见`content-final.log`、`more-mock.log`。
- A13、A14实库分别发布六套模板第24至29版，逐套验证仅外观、仅内容编排、整套、重复应用、默认恢复及撤销。三档成员首屏、滚动和预览各18张，见`templates-final/`。空社区及长标题另36张，见`content/`。社区8实际完成城市漫游流程，版本ID 30、31、32。桌面榜单显示60、53、46、39、32，手机隐藏，回滚后六项分数及分区、帖子仍在。见`city.log`与`city/70877b38/`。
- A17协议夹具验证非法响应400、超时503（60040毫秒）及候选不写入草稿，见`fixture-final.log`。真实模型`gpt-6.2-sol`在独立API执行，六次均保留显式0%。主题、排序、公告、平台栏宽拒绝、城市整套分别为`167a58f0-4408-4f21-96d0-52e1516ab6e5`、`34049ed5-ac9e-486f-adb3-4d87585329e3`、`975d7000-ba38-45d4-b15a-67eab6efa608`、`376b231f-8dd9-49e8-8531-d0435d345d3b`、`882dcd16-abe3-4d3c-9069-2c6509ce5366`。城市版经H5确认后发布第6版，成员读回。动作建议`4fcf990c-908a-437a-a2b4-9eab5d6af0d8`将云盘入口改名为“路线资料”，预览列出目标和字段差异，放弃后修订42不变。见`ai-real.log`、`ai-action.log`、`real-member.png`、`real-action.png`。真实模型和60秒超时复测使用工作区已有的模型适配与夹具改动。
- A18、A19重跑`joint-drive-assets.cjs`。社区11验证待审核资源拒绝、获批后预览及发布、临时地址过期、同标签换号、语音与视频同时运行、撤销成员资格及删除资源后回滚拒绝。管理地址与成员地址隔离，见`assets.log`。模拟未知请求拒绝，实库`node scripts/verify-v1.3.cjs`启用模型夹具，11组通过。正式H5传输拦截测试5项通过，见`verify.log`与`transport.log`。

### A20与复测命令

首次全量运行在装修预览中发现两个同名返回按钮，`event-hooks.spec.ts`无法唯一定位。移除重复按钮后重新执行`./init.ps1`，架构检查、Prisma生成、全仓类型检查、构建、Web单测49项和浏览器139项全部通过，退出码0。见`init.log`与`final-init.log`。全量收集用例后新增AI动作说明断言，模板序列化也补了修复。随后复跑受影响的23项全部通过，含新增用例，与全量有重叠。`pnpm typecheck`、`pnpm build`和最终Web包独立类型检查、构建及49项单测均返回0。H5构建仍有单资源和入口超过244KiB建议值的两类警告。

`contracts.log`中契约6项通过。`server-tests.log`中服务端48项通过、1项按环境跳过。该项为上传草稿清理，在隔离测试库设置`NODE_ENV=test`、`PERFECTLY_MEDIA_RETENTION_LIVE=yes`和`UPLOAD_DRAFT_RETENTION_DAYS=7`后单独执行通过，见`retention.log`。下列复测分组执行，成功的测试命令退出码均为0。

```powershell
node --test packages/contracts/decoration-policy.test.cjs
pnpm --filter @perfectly/server exec tsx --test --test-concurrency=2 'src/**/*.spec.ts' 'tests/*.spec.ts'
./init.ps1
pnpm --filter @perfectly/web test:e2e:live-contract

# 另开终端运行 pnpm dev:web:mock。先复制同一浏览器和视口下保留的改造前基线。
$env:DECORATION_EVIDENCE = ".local/glass-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Path $env:DECORATION_EVIDENCE
Copy-Item .local/glass-1225/before*.json -Destination $env:DECORATION_EVIDENCE
$env:PERFECTLY_E2E_URL = 'http://127.0.0.1:10087'
pnpm test:web:e2e card-data.spec.ts card-generation.spec.ts decoration-appearance.spec.ts decoration-assets.spec.ts decoration-glass.spec.ts decoration-pages.spec.ts decoration-preview.spec.ts event-hooks.spec.ts
node apps/web/tests/deployment/decoration-navigation.cjs after
node apps/web/tests/deployment/decoration-glass-switch.cjs
```

新环境没有本地基线时，先在`236ae41`的独立工作树启动模拟H5，回到当前工作树，用本轮支持七档宽度的脚本执行`node apps/web/tests/deployment/decoration-navigation.cjs before`替代复制步骤。再换回本轮模拟H5，沿用证据目录和浏览器执行后续命令。实库按[隔离环境步骤](Perfectly社区装修与全局视觉系统重构实施方案.md#glass-test-commands)启动正式H5、API和模型夹具，在下列终端使用同一个隔离库。社区1需处于无草稿状态。模型夹具与真实模型使用独立进程，真实模型验证按A17的六种请求分别生成、核对候选及草稿，再从H5确认城市模板并以成员身份刷新。

```powershell
$env:PERFECTLY_LIVE_DISPOSABLE = 'yes'
$env:PERFECTLY_LIVE_BASE = 'http://127.0.0.1:10187'
$env:PERFECTLY_MODEL_FIXTURE = '1'
node scripts/verify-v1.3.cjs
node apps/server/tests/decoration-live.cjs
node apps/server/tests/decoration-atomic.cjs
node apps/server/tests/decoration-access.cjs
node apps/server/tests/decoration-generation.cjs
$root = $env:DECORATION_EVIDENCE
$env:JOINT_EVIDENCE = "$root/city"
$env:JOINT_DRIVE_ASSET_EVIDENCE = "$root/assets"
node apps/web/tests/deployment/decoration-glass-live.cjs
$env:DECORATION_EVIDENCE = "$root/templates-final"
node apps/web/tests/deployment/decoration-templates.cjs
$env:DECORATION_EVIDENCE = "$root/content"
node apps/web/tests/deployment/decoration-content.cjs
$env:DECORATION_EVIDENCE = $root
node apps/web/tests/deployment/joint-city-route.cjs
node apps/web/tests/deployment/joint-drive-assets.cjs
```

本轮启动的模拟H5（10087、10186）、正式H5代理（10187、10188）、API（10321、10322）和模型夹具（13430）均已停止。原有10086、3000和3307保持运行。隔离库、本地截图和日志保留，未改日常库和环境文件。
