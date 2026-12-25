# 装修、回调和云盘联合验收

2026年12月25日在`nxxxa23-branch`核对[联动实施流程](Perfectly社区装修、JS回调与云盘联动实施流程.md)。基线为`cd50ea5`，三个分支的最终合并分别为装修`756c7c7`、回调`f4a01d5`和云盘`ccac295`。主树业务代码到`38e2d07`，之后的提交补充测试和文档。运行时使用Node.js 22.22.0、pnpm 11.5.1、MySQL 8.4.13、FFmpeg 9.0.1和Chromium 159.0.8154.6。日志及截图保留在本机各工作树的`.local/`。

## 53组模块验收

| 模块 | 编号与结果 | 证据 |
| --- | --- | --- |
| 社区装修 | A01至A20。已核对迁移、草稿和版本、权限、16类组件、六套模板、响应式布局及四种详情。A17改为60秒并补全封面说明后通过，排序首次503、重试通过。 | [逐项记录与三档截图索引](community-decoration-verification.md) |
| JS回调 | A01至A18。已核对旧规则归档、隔离执行、授权字段、广播、日志、编辑器和E01至E18。A12真实模型生成、放弃、人工启用和阅读奖励通过，首次请求曾超时。 | [逐项记录与事件入口](joint-hook-verification.md) |
| 社区云盘 | A01至A15。已核对迁移、目录授权、并发审批、容量、下载、预览与引用。A09真实模型低风险放行和转人工复核均已验证。 | [逐项记录](joint-drive-verification.md)、[三处选择器上限](joint-picker-limits.md) |

## 8组联动验收

主树正式H5使用`perfectly_test_joint_fresh`。社区管理员`momo`、成员`demo`、平台管理员`admin`分别登录独立窗口，未加入账号及访客另测。L04及L05使用`pf-hooks`工作树的独立账号和隔离库。操作和断言见表中脚本，复测时社区和版本编号会重新分配。

| 编号 | 操作和实测结果 | 证据 |
| --- | --- | --- |
| L01 | 社区14保存含金币和榜单的首页草稿。管理员切换模板、预览首页和帖子42，订阅票据请求、访问编号请求、上线日志和金币增量均为0。成员在发布前读到默认版，发布后读到版本ID 53。 | [阅读联动脚本](../apps/web/tests/deployment/joint-reading.cjs)、`stable-live.log`、`joint-reading/preview.png` |
| L02 | 现代、经典、长文和媒体四个模板分别从等级4、金币0开始。拒绝时无正文且不计奖励。升到5级后独立阅读两次，金币先5后10，同编号重试不多计，首页和榜单均显示10，四轮共8条奖励记录。 | `stable-live.log`前半段、`joint-reading/rewards.png`及四份详情截图 |
| L03 | 成员从首页进频道、云盘和详情，再去胶片社区。原社区上线仅一次，金币组件消失，原社区的新广播未送达。私有文件及迟到响应另用社区67、68切换及同标签换号验证。 | `stable-live.log`、[云盘A15](joint-drive-verification.md)、[回调A08](joint-hook-verification.md) |
| L04 | 在社区4实传文件至仅余100MiB。先批80MiB后余额20MiB，70MiB被驳回并通知，15MiB仍待审，E17一次。复核恢复、重试及并发后清理56份测试文件，用量为0。另测两名管理员同时审批和转码后超额。 | [审批实测](joint-drive-events.md)、`pf-hooks/.local/L04-result.txt`、`quota-edge2.log` |
| L05 | 社区6的3名成员分别在三档视口批量下载，依次为200、403、200，首尾两份逐字节一致，第二份显示拒绝原因。图片预览、视频播放及206分段读取未增加E18，退会后旧地址不可读。 | [下载实测](joint-drive-events.md)、`pf-hooks/.local/L05-result.txt` |
| L06 | 社区15的封面、帖子、评论、频道共用一张图。改名和移动不变更UUID与用量。二次确认删除所在非空目录后只扣一次，封面回退，历史附件失效，频道收到`message.updated`。回滚含失效资源的版本返回400和待修复路径。 | [素材联动](joint-drive-assets.md)、`stable-live.log`、`joint-drive-assets/` |
| L07 | 访客、非成员直达受限页，不能读正文、目录和文件，无阅读奖励。未加入的平台管理员可用独立管理地址检查素材和只读公告，成员接口仍拒绝。另对待审及已退出账号从三个引用入口复测。 | [素材联动脚本](../apps/web/tests/deployment/joint-drive-assets.cjs)、`identity.log`、`stable-live.log` |
| L08 | 管理员分别生成城市路线装修和阅读加5脚本。放弃后版本及规则数不变。再次生成并确认发布、手工保存并启用规则，成员窗口显示城市模板且奖励生效。上下游为真实H5、API和数据库，模型端是本机协议夹具。 | `stable-live.log`中的`L08 fixture PASS`。正式修复后真实模型复测通过，见下文 |

## 部署、保留数据与恢复

1. 旧样本库`perfectly_test_joint_upgrade`已有23项迁移。备份`upgrade-before.sql`并独立恢复至`perfectly_test_joint_restore`，对照9类数据。原样本包含3页4版、手工和生成记录、有效和失效背景。升级、两次切换及重复种子后旧页和版本均为0。原图UUID为`8a2f13fe-4d3e-433b-94a2-eeb626dd5138`，通过API核对98468字节，失效背景回退。空库`perfectly_test_joint_fresh`从零部署25项迁移并重复部署，种子执行两遍后保留2个根目录。见`db-upgrade.log`、`cutover_upgrade.log`、`repeat_upgrade.log`和`db-fresh.log`。
2. 日常库`perfectly`先做单事务备份`.local/perfectly-before-20261225.sql`（402419字节），恢复到`perfectly_test_joint_snapshot`并演练升级。日常库只部署`20261224123100_cloud_drive_entries`和`20261225090000_community_decoration`。先运行`pnpm --filter @perfectly/server exec tsx prisma/decoration-cutover.ts`核对清单，再带`--apply --retire`执行。社区1仅清理`announcements`、`home`两页和5版。第二次清单为空。日常库未执行种子。见`snapshot.log`、`daily-deploy.log`、`daily-cutover.log`。
3. 核对用户4、社区2、成员4、帖子18、文件25、字段1、榜单1、公告4、帖子附件7的编号和业务字段。21份直传没有进入云盘，4份共享文件生成4个条目，两份重名追加后缀并写入两条`MIGRATE_DRIVE_NAME`。从升级副本用独立上传目录读取，四份文件逐字节相同，帖子39继续使用原UUID。见`snapshot-files.json`。
4. 整库恢复时先停止写入，将备份导入空库，接入匹配的上传副本和升级前程序。复核社区、文件字节、引用和旧版本后切换连接。本轮只在隔离副本演练恢复。装修版本回滚仅生成新快照，不能恢复已删除文件。

## 回归结果

| 入口 | 结果 | 主树日志 |
| --- | --- | --- |
| `./init.ps1` | 架构检查、Prisma生成、全仓类型检查和构建通过。Web单测46/46，模拟浏览器114/114。Webpack有资源及入口体积两类提示，最大分块535KiB，入口304KiB。 | `init-stable.log` |
| 服务端专项 | 默认45项通过，1项按开关跳过。另启用真实媒体过期清理，1/1通过，只删除过期且未引用的测试草稿。 | `api-spec-stable.log`、`ttl.log` |
| 共享契约 | 装修校验3/3通过。 | `node --test packages/contracts/decoration-policy.test.cjs` |
| 生产构建传输拦截 | 5/5通过，检查请求、响应映射及失权状态，后端业务另由实库回归验证。 | `intercepted-stable.log` |
| 正式构建实库回归 | 11/11组通过，含两级管理、录音转码、涂鸦、WebSocket、双向WebRTC、静音和轨道释放。使用浏览器虚拟媒体设备，未测实体麦克风和跨网TURN。 | `stable-release2.log` |

初轮合并日志`stable-live.log`保留了专项成功和后续正式回归10/11的原始结果。阅读模板没有公告模块，媒体回调用例等待公告超时。现由用例临时发布经典版，结束后回滚并逐字段比较原装修，版本号68到70。以重跑的`stable-release2.log`为正式回归结果。模拟开发服务热编译期间有两轮超时，固定代码后重新完整执行通过。服务端两个涂鸦用例在改造前也因权限替身不完整而失败，改用实际权限校验后复测通过。

## 复测入口

在仓库根目录使用Node.js 22。实库用例先按[隔离库与服务启动步骤](joint-drive-events.md#运行条件)准备`perfectly_test_*`、FFmpeg及API。模型夹具的独立进程和API环境参见[回调复跑命令](joint-hook-verification.md#复跑命令)。主树使用API端口3000、同源代理10187、夹具13430。给API分别设置`AI_CARDS_MODEL=fixture-cards`、`AI_HOOKS_MODEL=fixture-hooks`、`AI_MODERATION_MODEL=fixture-moderation`，地址指向本机夹具的`/v1`。先检查健康接口返回`disposableAcceptanceDatabase=true`。传输拦截会自行使用10187端口，须在代理退出后单独运行。

```powershell
./init.ps1
node --test packages/contracts/decoration-policy.test.cjs
pnpm --filter @perfectly/server exec tsx --test --test-concurrency=2 'src/**/*.spec.ts' 'tests/*.spec.ts'
$env:NODE_ENV = 'test'
$env:PERFECTLY_DISPOSABLE_DB = 'yes'
$env:PERFECTLY_MEDIA_RETENTION_LIVE = 'yes'
$env:UPLOAD_DRAFT_RETENTION_DAYS = '7'
pnpm --filter @perfectly/server exec tsx --test tests/upload-retention-live.spec.ts
```

在测试终端中将`DATABASE_URL`设为与API相同的隔离库。阅读、素材、容量等专项会创建各自的测试社区。L04、L05的大文件准备和清理步骤见[下载及审批脚本](joint-drive-events.md#复跑步骤)。

```powershell
$env:PERFECTLY_LIVE_BASE = 'http://127.0.0.1:10187'
$env:PERFECTLY_LIVE_DISPOSABLE = 'yes'
$env:PERFECTLY_HOOK_DRIVE = 'yes'
$env:PERFECTLY_HOOK_FIXTURE = 'yes'
$env:PERFECTLY_MODEL_FIXTURE = '1'
$env:DRIVE_TEST_DATABASE_URL = $env:DATABASE_URL
node apps/web/tests/deployment/joint-reading.cjs
node apps/web/tests/deployment/joint-drive-assets.cjs
node apps/web/tests/deployment/joint-quota-edge.cjs
$env:DRIVE_VERIFY_CASE = 'extra'
$env:DRIVE_EXTRA_CASE = 'identity'
node apps/web/tests/deployment/joint-drive-verification.cjs
node scripts/verify-v1.3.cjs
```

关闭API、代理和夹具后运行`pnpm --filter @perfectly/web test:e2e:live-contract --output=.local/live-results`。检查所有本轮端口，原有MySQL端口3307继续运行。

## 真实模型复验

2026年12月25日，主树`236ae41`。Node.js 22.22.0、Chromium 159.0.8154.6，正式H5通过10187端口连接独立API 3038。新建`perfectly_test_ai_live_1225`并核对健康接口，使用测试社区3。未启用协议夹具。`openai-compatible`服务使用`gpt-6.2-sol`，轻量JSON请求2085毫秒返回HTTP 200，模型名一致且结果可解析。

- [装修A17](community-decoration-verification.md#a17真实模型复测)在原版8秒限制下五次均返回503，原版L08未通过。延长等待后首轮五个候选耗时8934至12873毫秒，地图封面还需补全模型收到的组件说明。
- [回调A12](joint-hook-verification.md#a12真实模型复测)在原版中有一次超时，两次正常生成。放弃不新增规则，手工启用后两次独立阅读各加5，同编号重试不重复计奖。[云盘A09](joint-drive-verification.md#a09真实模型复测)原版审核返回一次中风险和一次低风险，只有首次公开的709字节图片计入容量并触发一次E17。未启用图像识别和语音转写。
- L08诊断使用原版生成并启用的回调2。在放宽生成等待时间的独立API中，管理员确认应用城市主题（`a43b43ac-1ddd-4bdf-844c-067c58468cb9`），发布第2版（`e6644bb1-dd48-4fe8-9ff9-8bf3bd6a95cf`）。成员375px窗口显示城市模板，打开帖子4两次，金币由10增至15、20，同编号重试未增加金币。隔离库核对第2版模型名及4次成功阅读记录。随后另测地图封面并发布第3版。

本机`.local/ai-live-1225/`保留`mini.log`、`city-member.png`、`city-read.log`、`db-city.json`及各模块日志与截图。临时API和H5代理已关闭，原有MySQL 3307仍在运行。

## 正式修复复测

2026年12月25日，隔离库社区4，正式构建与`gpt-6.2-sol`。下列浏览器流程均直接调用实际模型，未加载临时诊断脚本。本次[装修A17](community-decoration-verification.md#a17正式修复复测)与L08通过。首次排序返回503后，使用相同输入重试通过。

- 管理员放弃整套装修与阅读奖励脚本，线上版本和规则数未变。第二次生成的脚本仍为`user.fields.coins += 5;`，手工保存后默认停用，确认启用得到回调3第2版。生成请求为`cebe1cc1-5e1b-4396-85b5-faafbad84d23`、`3c9d9048-dc93-4795-8957-21b3f4b64fbd`。
- 发布城市主题后，375px成员窗口显示地图封面。两次打开帖子5，余额由0变为5、10。相同访问编号重试不重复执行，隔离库查询确认2次成功记录，版本ID 5的模型名与配置一致。
- 云盘上传709字节PNG（`a1fc4326-9fff-4041-a51a-2e46c78137ea`），元数据审核3552毫秒，结果`SUCCESS/LOW`。文件首次公开后用量增加709字节，E17成功一次。未启用真实图片识别或语音转写。
- 单独使用本机协议夹具检查服务端转写协议和超时。实测`AiService`等待60004毫秒后中止并返回`TIMEOUT`。服务端类型检查、构建、48项测试和`nginx -t`通过，1项独立实库清理测试按开关跳过。Nginx示例允许API等待130秒，覆盖常见的先转写再审核流程。

日志在`.local/ai-live-1225/`，见`minute-hook.log`、`minute-read.log`、`minute-drive.log`、`minute-db.log`、`minute-timeout.log`、`minute-unit.log`和`minute-nginx.log`。已关闭API、代理和协议夹具，端口核对见`minute-closed.log`。
