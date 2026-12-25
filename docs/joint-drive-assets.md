# 装修素材与云盘联动实测

2026-12-25在集成基线`a6f16dd`运行。后端和生产H5使用Node.js 22.22.0及pnpm 11.5.1构建，后端连本机隔离库`perfectly_test_drive`。Chromium 159.0.8154.6实测375、768、1440px，后端用FFmpeg 9.0.1处理仓库中的WebM夹具。独立工作树使用社区11和装修版本12、13。 [联动实施流程L06、L07](Perfectly社区装修、JS回调与云盘联动实施流程.md#五联动验收) · [装修验收A18](Perfectly社区装修与全局视觉系统重构实施方案.md#acceptance)

## 观察结果

| 验收 | 实测 |
| --- | --- |
| L06 云盘素材全链路 | 同一张图片用于装修封面、海报、帖子、评论和频道。视频随帖、评论和频道引用，同时作为装修背景。两个文件改名后移入归档目录，旧成员地址仍能读取原字节，云盘用量不变。通过H5二次确认删除非空目录后，用量只减一次，封面回到底色，帖子与评论返回`available=false、url=null`，已连接的文字频道收到`message.updated`并将两个附件显示为不可用。历史版本保留原配置，回滚返回400和失效字段路径，线上版及草稿修订号保持原值。 |
| L07 成员准入和独立管理预览 | 未加入用户及未加入的平台管理员读取帖子、目录和成员装修均收到403，直接取文件字节收到404。未登录直达帖子和云盘显示加入提示。平台管理员在装修编辑器使用`manage=1`读取获批素材，成员地址与管理地址分别签发。两条合法地址读得同一份字节，管理地址加显式下载参数返回403。成员准入拒绝、非成员帖子预览拒绝和管理预览阶段无阅读回调日志。已加入成员正常读一次后增加5枚金币。 |
| A18 审核、播放、切换账号及失权 | 云盘图片和视频处于待审时，服务端拒绝绑定。人工通过后，管理预览及线上页面读到素材。视频转码为MP4，`Range`返回206及对应字节。审核隐藏视频后使用仍公开的海报，恢复后重新出现视频。用同一标签页退出成员会话，再登录未加入账号，页面清除旧素材，旧地址返回404。管理员移除成员后，旧成员地址返回404，仍可用管理预览地址读取未删除的对照文件。文字频道的视频播放与语音采集可并行，关闭预览移除播放器，退出语音结束采集。语音使用浏览器虚拟设备。 |
| A18 地址过期后的重取 | 首测只申请一次。修复后将视频内容请求模拟为404，首次和重试共两次取址，仍不可用时显示海报。恢复后重新加载可继续播放。 |

主树在`38e2d07`上用`perfectly_test_joint_fresh`的社区15、版本ID 59和60复测。未加入的平台管理员使用`manage=1`取得素材，公告预览使用独立只读接口，实际读到新建的「预览公告可读」。退会后旧地址失效。取消共享由`joint-quota-edge.cjs`在专用测试社区临时更改共享标志，读回成员投影与历史后恢复。产品界面另测了审核隐藏、删除及撤销成员资格。日志见主树`.local/stable-live.log`和`.local/quota-edge2.log`，截图在`.local/joint-drive-assets/`。

## 复测

按[本地实库回归入口](../README.md#v13-实库回归)启动API与同源H5，给隔离库应用迁移、写入演示账号并配置FFmpeg。脚本先检查环回地址和隔离库标记，每次建立独立测试社区。准备服务时可分别使用如下命令。

~~~powershell
pnpm --filter @perfectly/server db:deploy
pnpm db:generate
pnpm db:seed
pnpm build
~~~

同源H5就绪后，从仓库根目录运行。

~~~powershell
$env:PERFECTLY_LIVE_BASE = 'http://127.0.0.1:10193'
$env:PERFECTLY_LIVE_DISPOSABLE = 'yes'
$env:JOINT_DRIVE_ASSET_EVIDENCE = '.local/joint-drive-assets/validated'
node apps/web/tests/deployment/joint-drive-assets.cjs
~~~

截图位于云盘工作树`.local/joint-drive-assets/validated`，请求状态和`requestId`记录在`.local/asset-run-final.log`。

- `published-cover-{375,768,1440}.png`和`published-cover-fallback-1440.png`记录发布时及删除后的封面和底色。三档页面均未横向溢出，封面和导航文字可读。
- `nonmember-management-preview-1440.png`、`guest-post-gate-375.png`、`guest-drive-gate-375.png`、`switched-account-no-assets-1440.png`和`departed-member-drive-gate-1440.png`记录身份切换及访问结果。
- `channel-video-while-voice-1440.png`、`recursive-folder-confirmation-1440.png`、`channel-assets-removed-1440.png`及帖子评论截图记录操作前后状态。
- `expired-video-poster-1440.png`记录视频地址模拟失效后显示海报。彩条视频用于区分视频播放和海报状态。
