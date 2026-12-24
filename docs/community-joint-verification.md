# 装修、回调和云盘联合验收

2026年12月25日在`nxxxa23-branch`核对[联动实施流程](Perfectly社区装修、JS回调与云盘联动实施流程.md)。基线为`cd50ea5`，三个分支的最终合并分别为装修`756c7c7`、回调`f4a01d5`和云盘`ccac295`。主树业务代码到`38e2d07`，之后的提交补充测试和文档。运行时使用Node.js 22.22.0、pnpm 11.5.1、MySQL 8.4.13、FFmpeg 9.0.1和Chromium 159.0.8154.6。日志及截图保留在本机各工作树的`.local/`。

## 53组模块验收

| 模块 | 编号与结果 | 证据 |
| --- | --- | --- |
| 社区装修 | A01至A20。已核对迁移、草稿和版本、权限、16类组件、六套模板、响应式布局及四种详情。A17已验证协议，待真实模型。 | [逐项记录与三档截图索引](community-decoration-verification.md) |
| JS回调 | A01至A18。已核对旧规则归档、隔离执行、授权字段、广播、日志、编辑器和E01至E18。A12待真实模型生成阅读奖励。 | [逐项记录与事件入口](joint-hook-verification.md) |
| 社区云盘 | A01至A15。已核对迁移、目录授权、并发审批、容量、下载、预览与引用。A09低风险审核使用模型协议夹具，实际模型判定待测。 | [逐项记录](joint-drive-verification.md)、[三处选择器上限](joint-picker-limits.md) |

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
| L08 | 管理员分别生成城市路线装修和阅读加5脚本。放弃后版本及规则数不变。再次生成并确认发布、手工保存并启用规则，成员窗口显示城市模板且奖励生效。上下游为真实H5、API和数据库，模型端是本机协议夹具。 | `stable-live.log`中的`L08 fixture PASS`，真实模型待测 |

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

## 未完成的真实模型复验

项目环境没有`AI_BASE_URL`和可用的模型配置，本机也没有可调用的推理服务。另起不继承夹具配置的隔离API，在真实H5先跑装修A17的整套、配色、排序、选中组件及越界请求，再跑回调A12、云盘A09的模型审核及L08。记录服务类型、模型名、请求编号、候选放弃前后的快照、人工启用后的奖励和首次公开事件。当前仅确认协议分支、异常提示和手工操作，未把真实模型列为通过。
