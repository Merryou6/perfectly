# 云盘审批、下载与社区回调联动验收

[验收脚本](../apps/web/tests/deployment/joint-drive-events.cjs)覆盖[联动流程](Perfectly社区装修、JS回调与云盘联动实施流程.md)中的L04和L05。L04从上传接口写入实际文件，再从云盘、审核记录、通知和回调日志分别读回结果。L05使用真实H5多选下载，校验浏览器保存的两份文件，并检查成员退会前后的文件链接。

## 运行条件

使用Node.js 22、`pnpm@11.5.1`、Playwright Chromium和本机MySQL独立验收库。按照[README](../README.md)安装依赖和浏览器，确保API进程能调用`ffmpeg`与`ffprobe`。示例假定已创建空库`perfectly_test_hooks`，连接地址按本机测试库调整。脚本会核对本机来源、测试标志及健康接口中的`disposableAcceptanceDatabase`。

L04会上传约10.2GiB文件，建议上传目录所在磁盘预留至少12GiB，系统临时目录至少留出一个200MiB文件的空间。每次运行单独建社区和账号。L04收尾时通过删除预览和目录删除接口清理本次目录，核对已用字节数归零。强制终止进程时可依据输出的社区编号和目录编号手工确认清理范围。L05在测试库保留5个小文件和审核记录，便于复查。

## 复跑步骤

在仓库根目录使用PowerShell。第一个终端按顺序部署空库、构建并启动API。已经完成初始化的同一版本可复用构建产物和种子数据。

```powershell
$env:DATABASE_URL = 'mysql://root@127.0.0.1:3307/perfectly_test_hooks'
pnpm install --frozen-lockfile
pnpm db:generate
pnpm --filter @perfectly/server db:deploy
pnpm --filter @perfectly/server db:seed
pnpm --filter @perfectly/server build
pnpm --filter @perfectly/web build
$env:PORT = '3083'
$env:BIND_HOST = '127.0.0.1'
$env:WEB_ORIGIN = 'http://127.0.0.1:10284'
$env:NODE_ENV = 'test'
$env:PERFECTLY_DISPOSABLE_DB = 'yes'
$env:JWT_SECRET = [guid]::NewGuid().ToString('N')
pnpm --filter @perfectly/server start
```

第二个终端启动同源代理，转发API和WebSocket请求。

```powershell
$env:PERFECTLY_API_PORT = '3083'
$env:PERFECTLY_RELEASE_PORT = '10284'
node scripts/serve-local-release.cjs
```

第三个终端执行测试。默认按L04、L05的顺序运行。只复查其中一项时，把`all`改成`L04`或`L05`。

```powershell
$env:PERFECTLY_LIVE_BASE = 'http://127.0.0.1:10284'
$env:PERFECTLY_LIVE_DISPOSABLE = 'yes'
$env:PERFECTLY_JOINT_CASE = 'all'
node apps/web/tests/deployment/joint-drive-events.cjs
```

截图默认保存在`.local/joint-drive-events/<运行编号>/`，可用`PERFECTLY_JOINT_EVIDENCE`指定上级目录。结束后在前两个终端按`Ctrl+C`关闭服务。

## L04 审批与首次公开

在新社区先免审上传50份200MiB和1份140MiB的文件，共10140MiB。社区上限为10240MiB，余量恰好为100MiB。此时才启用`AFTER_FILE_UPLOAD`（E17）并切到人工审核，回调通过`console.log(file.id)`记录文件编号。每次核对日志都会同时检查成员是否为上传者、文件编号是否匹配以及执行是否成功。

| 操作 | 预期与实测 | E17累计次数 |
| --- | --- | --- |
| A、B、C依次上传80、70、15MiB | 三份均待审，余量100MiB | 0 |
| 通过A | 余量20MiB。B自动驳回，审核记录和上传者通知中均有“社区云盘剩余空间不足”。C仍待审 | 1 |
| 复用A的上传编号、重复审批、隐藏并恢复A | 隐藏后余额100MiB，B不自行恢复。恢复A后余量20MiB，C仍待审 | 1 |
| 两个请求同时通过C | 只消耗15MiB，余量5MiB | 2 |
| 再次隐藏A，同时审批D和E | 余额85MiB，D为60MiB，E为55MiB。只能通过一份，另一份因容量不足驳回。实测D通过，余量25MiB。若E先通过，余量应为30MiB | 3 |

最初连续发起两次大文件上传时，第二次收到`HTTP 429`。上传准入会等前一份接收临时文件清理结束后才释放。脚本在两次请求间留150毫秒，仍收到`429`时按`Retry-After`复用同一上传编号，最多重试两次。

## L05 下载、预览与退会

管理员上传3份区分文件名和内容的文本文件、一张PNG和一段WebM视频。服务端把视频转为MP4。启用`BEFORE_FILE_DOWNLOAD`（E18），仅在第二份文件上发送“第二份文件暂不开放”并返回`false`。

| 检查 | 预期与实测 |
| --- | --- |
| H5按顺序多选三份文件并点击下载 | 依次收到`200/403/200`，首尾两个下载文件与输入逐字节一致。页面显示第二份的拒绝原因，只有它保留选中状态。E18按文件编号依次记录`SUCCESS/DENIED/SUCCESS` |
| 成员预览及播放 | 图片成功解码，视频有实际画面和播放进度。`Range: bytes=0-32`返回`206`与33字节。复制分享链接并重新打开，可读到原图。E18次数不变 |
| 退会后重新加载同一链接 | 只显示加入社区入口。旧图片、旧视频地址、原下载接口、获取视频地址及目录查询均返回`403`或`404`。E18次数不变 |

## 实测记录

2026-12-25，在集成版`d289104`使用`Node.js 22.22.0`、`pnpm 11.5.1`、`FFmpeg 9.0.1`和隔离库`perfectly_test_hooks`分项执行。API使用端口`3083`，H5同源代理使用`10284`，上传目录为工作树下的`.local/uploads`。Prisma生成、空库迁移、种子、Nest构建与Web构建通过，Web构建有两条体积提示。

- L04运行编号`86211a5db5`，社区4，管理员7，上传者8。首轮审批只触发一次E17，最终累计三次。清理56份文件，已用量为0。记录保存在`.local/L04-result.txt`。
- L05运行编号`5799a188e5`，社区6，管理员13。Chromium 159.0.8154.6分别在375、768、1440像素宽度用成员14、15、16验证，E18累计3、6、9次。记录保存在`.local/L05-result.txt`。每档的下载反馈、图片预览、视频播放和退会入口共12张截图保存在`.local/joint-drive-events/5799a188e5/`。
- 验收结束后，API进程`43356`和代理进程`29032`已退出，两个端口均已释放。
