# 社区JS回调验收记录

2026年12月25日按[回调方案第十节](Perfectly社区JS回调系统重构实施方案.md#checks)核对。独立测试基于分支提交`d6bd64d`，复用`d289104`构建的API与生产H5。这两个提交间仅新增或修订测试和文档。使用`Node.js 22.22.0`、`pnpm 11.5.1`、`Chromium 159.0.8154.6`、`FFmpeg 9.0.1`和本机MySQL隔离库`perfectly_test_hooks`。首轮模型请求使用本机协议夹具。另在主树用真实模型复测了A12。

## 验收证据

表中日志文件名相对于各工作树的`.local/`。独立测试日志由下文三个脚本产生。集成测试引用主工作树的`stable-release2.log`（正式构建11个脚本全部通过，含`hook-visibility-live.cjs`，表中简称“正式回归”）、`stable-live.log`前半段（L01至L03及L06至L08）、`hooks-editor-combined.log`（生产H5）和`init-stable.log`（开发H5）。L04及L05的独立实测见[云盘联动记录](joint-drive-events.md)。日志和截图保存在本机。

| 编号 | 实测结果 | 证据 |
| --- | --- | --- |
| A01 | 本社区管理员可管理规则。普通成员和另一社区管理员读列表、保存、启停、生成与查日志均被拒绝。非成员直达帖子返回403，查看前回调次数不变。 | 正式回归、L07 |
| A02 | 在启动前写入已启用的旧版`when/actions`规则及旧格式日志。服务打印“已归档旧版回调 1 条”。编号38从版本7变为8，已停用且有归档时间，原JSON和一条历史日志保留。登录及建立社区连接后没有新公告。编辑有效版本时第2行语法错误未覆盖原脚本，正常修改即时生效，过期版本和同事件第9条启用均返回409。 | `A02-prepare2.log`、`A02-startup2.log`、`A02-verify2.log`，运行编号`e9c48689a2`。另见`A09-rewards2.log`、正式回归 |
| A03 | 修改身份、写未知字段、撤销编辑权限后写入、超过100次动作和无限循环均被阻止。报错后余额、通知、广播均无残留，后续合法阅读正常。 | `A09-rewards2.log`、正式回归 |
| A04 | 返回`false`保留尝试次数并记录`DENIED`。异常记作`ERROR`，前置第二条未执行。后置第一条写入非法日期时撤销整条修改，第二条仍加2。发生异常的脚本保持启用。 | `A09-rewards2.log`、正式回归 |
| A05 | 数值0、空文本、布尔假、闰日均按原值读回。`null`恢复默认值，非法日期和超过上限的数值回滚，文本字段建数值榜返回400。切换成员、管理员和回调权限分别生效。 | 正式回归、`A09-rewards2.log` |
| A06 | 两名成员同时阅读，第一人两次独立访问和一次同编号重试，第二人使用相同编号。936毫秒内读到榜单10和5，提示、通知分别2条和1条。新编号再读后余额15。四种详情模板均验证等级限制和奖励。 | `A09-rewards2.log`、L01和L02 |
| A07 | 社区10的成员25直接加入、重复加入、退出、撤回申请、重复申请、批准、重复批准、移出和重新获批。加入日志依次为`USER:4`、`ADMIN:4`、`ADMIN:4`，退出日志为`USER:15`和`ADMIN:29`。重新加入恢复默认值4，同社区其他成员和同成员另一社区仍为77和88。 | `A07-membership.log`，运行编号`91e21259d6` |
| A08 | 社区9成员22的两个会话、多个连接和短时重连只触发一次欢迎。最后一个连接关闭后实际等待302020毫秒，再连收到一次新欢迎，离线广播未补发。退会后不能取票，旧连接关闭且未收到新广播。搜索结果和站内通知分别打开帖子33和34，详情收到欢迎，刷新未增加次数。首页切换频道、云盘、详情与跨社区另验。 | `A08-presence.log`、`A11-live.log`、L03 |
| A09 | 10枚金币被拦截，15枚可提交，发帖受限时仍被拒。待审和驳回不加金币，首次通过后作者25、审核人5，隐藏恢复不重复奖励。直接公开评论触发一次，驳回不触发。回复在父帖与父评论都公开后首次通过只通知一次。 | `A09-rewards2.log`、正式回归 |
| A10 | 只向发起会话投递提示。作者收到一条奖励通知，标记已读后可读回时间，其他人访问该通知返回404。公告可由两个账号读回。欢迎语中的`<b>`按文本显示。普通成员无权读日志，离线期间无广播补发。 | `A09-rewards2.log`、`A11-live.log`、`A08-presence.log`、正式回归 |
| A11 | 开发和生产H5逐项比对18个事件的补全参数和方法。两份停用脚本来回切换四次，每次撤销后内容仍属于当前脚本。顶层返回、错误行号、保存、启停、刷新、日志和归档另由三档视口检查。 | `A11-mock.log`、`A11-live.log`、`hooks-editor-combined.log`、`event-hooks.spec.ts` |
| A12 | 本机夹具生成阅读加5的候选，生成阶段不保存。语法无效及上游不可用均返回503，生产H5保留手写内容。另用成员会话验证人工启用后的奖励。真实模型生成与手动启用见下文。 | `A11-live.log`、正式回归、L08 |
| A13 | 投票改选、多对象补打分、抽奖重复报名、重复采纳和竞猜改选均仅按首次参与或新采纳触发。随投票和打分附带的评论各单独记录一次，日志仅含手写评论。 | 正式回归中的`hook-visibility-live.cjs`和`alignment-live.cjs` |
| A14 | 禁言和退会在文字回调前拒绝。被拦截文字既未入库也未发给另一人。仅放行内容进入历史和对方连接。语音加入退出未触发文字回调，编辑与同编号重试不重复触发。 | `A14-channels.log`、正式回归 |
| A15 | 免审、人工审核和协议夹具低风险首次公开均只给上传者触发一次。待审、容量驳回、重复通过、恢复、直传附件和帖子引用不重复计数。单份下载字节一致，三份批量下载依次为200、403、200。预览、视频分段和失权访问不触发。 | `A15-upload.log`（`fixture-moderation`返回`LOW`）、正式回归、`L04-result.txt`、`L05-result.txt` |
| A16 | 在375、768、1440像素分别检查开发模拟H5和生产真实H5。编辑器可输入，能看到拦截、广播和运行日志，页面宽度与视口一致，模拟未向业务接口发请求。 | `init-stable.log`中`event-hooks.spec.ts`三个视口、`hooks-editor-combined.log` |
| A17 | 正式回归11/11，覆盖装修、云盘、通知、排行榜、频道和审核。旧规则保存请求被拒。仓库验证已执行，Web单测46/46，模拟浏览器114/114，服务端专项45项通过、1项按开关跳过，另启用实库清理专项1/1通过。 | `stable-release2.log`、`api-spec-stable.log`、`init-stable.log` |
| A18 | 真实`GET /hooks/events`与共享目录逐项一致，18种事件都能对应业务入口和实测记录。两次启动的API、同源代理、开发H5与协议夹具已退出，端口3083、10284、10285、13431已释放。 | `A11-live.log`、`A11-mock.log`及下表 |

## 事件与入口

[共享目录](../packages/contracts/hook-catalog.cjs)同时提供事件顺序、参数和方法。下表路径省略`/api/v1`前缀。

| 事件 | 实际入口 | 验收 |
| --- | --- | --- |
| E01 | 社区`presence-ticket`与WebSocket订阅 | A08、A10 |
| E02、E03 | 社区`join`、`join-requests/:id/review`、`leave`、`members/:userId` | A07 |
| E04、E05 | `POST /posts`及首次公开审核 | A09 |
| E06、E07 | `GET /posts/:id?visitId=…` | A01至A06 |
| E08、E09 | `POST /posts/:id/comments`及首次公开审核 | A09、A13 |
| E10、E11、E12、E14 | 帖子`special/participate`，依次为投票、打分、抽奖、竞猜 | A13 |
| E13 | 问答帖`special/resolve` | A13 |
| E15、E16 | 社区频道`channels/:id/messages` | A14 |
| E17、E18 | `POST /files`、人工审核首次公开及`GET /files/:id/download` | A15 |

## 复跑命令

按[独立库运行条件](joint-drive-events.md#运行条件)部署种子、生成Prisma客户端并构建服务端和Web。三个测试均在仓库根目录用Node.js 22执行。测试保留独立社区、账号、审核记录和上传样本，便于从日志查回原值。

先在PowerShell配置测试环境，准备旧版规则。此时API尚未启动。保存`Prepared`后面的十位编号供启动后核对。示例沿用本次本机隔离库地址。

```powershell
$env:DATABASE_URL = 'mysql://root@127.0.0.1:3307/perfectly_test_hooks'
$env:NODE_ENV = 'test'
$env:PERFECTLY_DISPOSABLE_DB = 'yes'
$env:PERFECTLY_LIVE_DISPOSABLE = 'yes'
$env:PERFECTLY_LIVE_BASE = 'http://127.0.0.1:3083'
$env:PERFECTLY_MODEL_FIXTURE = '1'
node apps/server/tests/hook-legacy-live.mjs prepare
```

在继承以上环境的独立终端分别启动本机夹具和API，保留原终端运行测试。API需在写入旧规则后启动。

```powershell
$env:PERFECTLY_FIXTURE_PORT = '13431'
node apps/server/tests/model-fixture.mjs
```

```powershell
$env:PORT = '3083'
$env:BIND_HOST = '127.0.0.1'
$env:WEB_ORIGIN = 'http://127.0.0.1:10284'
$env:JWT_SECRET = [guid]::NewGuid().ToString('N')
$env:AI_BASE_URL = 'http://127.0.0.1:13431/v1'
$env:AI_API_KEY = ''
$env:AI_MODERATION_MODEL = 'fixture-moderation'
$env:AI_HOOKS_MODEL = 'fixture-hooks'
pnpm --filter @perfectly/server start
```

运行[旧规则归档测试](../apps/server/tests/hook-legacy-live.mjs)和[业务事件测试](../apps/server/tests/hook-lifecycle-live.cjs)。把示例的`e9c48689a2`换成本次打印的编号。最后一项实际等待302秒，期间保持API运行。

```powershell
node apps/server/tests/hook-legacy-live.mjs verify e9c48689a2
node apps/server/tests/hook-lifecycle-live.cjs membership
node apps/server/tests/hook-lifecycle-live.cjs rewards
node apps/server/tests/hook-lifecycle-live.cjs channels
node apps/server/tests/hook-lifecycle-live.cjs upload
node apps/server/tests/hook-lifecycle-live.cjs presence
```

在两个独立终端分别启动同源代理和模拟开发服务。

```powershell
$env:PERFECTLY_API_PORT = '3083'
$env:PERFECTLY_RELEASE_PORT = '10284'
node scripts/serve-local-release.cjs
```

```powershell
$env:PERFECTLY_WEB_HOST = '127.0.0.1'
$env:PERFECTLY_WEB_PORT = '10285'
pnpm dev:web:mock
```

回到测试终端运行[编辑器与详情入口测试](../apps/web/tests/deployment/hook-editor-state.cjs)。生产测试需要本机协议夹具，模拟测试不读取API。完成后用`Ctrl+C`关闭以上服务。

```powershell
$env:PERFECTLY_LIVE_BASE = 'http://127.0.0.1:10284'
$env:PERFECTLY_E2E_URL = 'http://127.0.0.1:10285'
node apps/web/tests/deployment/hook-editor-state.cjs live
node apps/web/tests/deployment/hook-editor-state.cjs mock
```

主工作树另用`node apps/web/tests/deployment/hook-editor-live.cjs`复验三档生产视口。正式回归使用独立初始化的测试库和协议夹具，设置`PERFECTLY_HOOK_DRIVE=yes`、`PERFECTLY_HOOK_FIXTURE=yes`和`PERFECTLY_MODEL_FIXTURE=1`后运行`node scripts/verify-v1.3.cjs`。仓库验证入口为`./init.ps1`。

## A12真实模型复测

主树`236ae41`使用`openai-compatible`接入`gpt-6.2-sol`。首次生成在8秒后超时，返回503（`be2ded2d-145a-4b8f-99b4-ceab7c04991f`），规则列表没有改变。改用自然语言描述“每次阅读成功后给当前成员的金币字段coins增加5，除此之外不做任何操作”，两次均返回`user.fields.coins += 5;`，耗时分别为2129和2075毫秒。两次都使用原版API，未调整超时。样本不足以判断首次超时与输入文案有关。

- 放弃候选（`79ab71a9-cc8b-4858-9646-e7d00fcb496f`）后，社区3仍只有原来的上传回调。再次生成（`6e3eb987-ee2b-4ce8-a21c-f448eb3c7d10`）并填入编辑器，接口读回仍无新规则。手工保存的回调2为停用的第1版，确认启用后变为第2版。
- 成员在375px窗口两次打开帖子4，金币从0变为5、10，成功日志从0变为1、2。每次用相同`visitId`重试，金币和日志数都没增加。隔离库读回余额10和两条成功记录。
- 本机证据在`.local/ai-live-1225/`，见`hook.log`、`natural.log`、`hook-enabled.png`、`read.log`和`db-initial.json`。装修与脚本的联合验证见[模型复验](community-joint-verification.md#真实模型复验)。
