# 软件架构文档 V0.6（Markdown 原文镜像）

原件为《多媒体贴吧社区系统-软件架构文档.docx》，编号 `ARCH-MEDIA-006`，版本 `V0.6`，编制日期 2026-11-25。镜像收录第 1—7 章及附录 A 的正文、原表和 15 幅架构图，供仓库内按章检索。转换时省去封面人员信息、目录和版式，章节号以原件为准。

原件 SHA-256 为 `e1bf4fe19758d8ba38a82f189e1769b50381c750a21e21d4808c4227931e779a`。架构原件更新时，用新版原件重新生成本镜像，并复核 [前端架构实施与验收](frontend-architecture.md) 中的索引、差异与受影响阶段。原文中的示例接口、待确认项与现有接口的采用口径见该文件及 [API 约定](api.md)。

# 1 简介

## 1.1 目的与读者

> 本文档从软件架构角度描述多媒体贴吧社区系统的总体结构、模块职责、核心领域对象、典型业务流程、部署方式、数据库设计与接口约定。写作目的有三个：一是在编码前把模块边界、类职责和接口形态确定下来，避免各成员并行开发时相互返工；二是为测试人员提供用例设计的依据；三是作为课程验收与答辩时说明设计决策的书面材料。
>
> 文档读者包括：项目组开发人员（据此编码）、测试人员（据此设计白盒与黑盒用例）、课程指导教师与验收人员（据此评估设计合理性）。阅读第 2、3 章可了解系统如何组织与运行；只关心接口的读者可直接阅读第 6 章。

## 1.2 范围与约束

> 本文档的业务范围以《用户故事文档 V1.3》为准，覆盖账号、社区与分区、帖子与多媒体、互动组件、社区云盘、实时频道、社区卡片与界面自定义、事件回调与可编程逻辑、AI 审核与内容安全、排行榜与统计、管理后台共十一组功能。V1.3 共登记 51 条用户故事（ID1000226—ID1000276），本文档第 2.8 节给出逐条追溯。
>
> 系统全部采用 Web 形态交付。用户端和管理端均由 React + TypeScript + Taro 开发，统一构建为 H5 静态资源并通过浏览器访问；不在微信小程序、支付宝小程序或其他小程序容器中运行，也不提交任何小程序平台审核。
>
> 需要明确的边界有三点：其一，本文档描述的是“建议架构”，其中技术选型、文件存储方式、频道实现方案属于待小组确认项，标注为“建议方案”，确认后应在 V1.0 定稿时替换；其二，本文档不展开界面视觉设计与交互细节，那部分归《产品功能设计文档》；其三，本文档不包含测试用例与测试结果，那部分归《白盒黑盒测试文档》。

## 1.3 定义、首字母缩写词和缩略语

> **表 1-1 术语与缩写说明**

|  |  |
|:--:|:--:|
| **术语 / 缩写** | **说明** |
| 社区（Community） | 用户围绕某一主题建立的内容空间。帖子默认可公开浏览，社区成员身份主要影响发帖等参与权限。 |
| 分区（Section） | 社区内部的内容分类区域，帖子发布时归属一个分区。 |
| 成员（Member） | 与社区建立成员关系的用户，关系由 community_member 表承载。 |
| 帖子（Post） | 主要内容对象，可包含文字、图片、视频、语音、涂鸦等附件，以及投票、打分、抽奖、问答、竞猜等特殊互动组件。 |
| 内容组合 | 正文与附件的组合模型。正文可以为空，附件独立存储并按顺序引用；帖子、评论和频道消息均采用该模型。 |
| 社区卡片 | 由平台组件、布局、样式、数据绑定和动作组成的声明式页面单元。 |
| 卡片页面 Schema | 描述卡片页面结构与交互的 JSON 配置，不是任意前端源码。 |
| 社区应用版本 | 卡片页面一次发布后形成的不可变版本，用于预览、审计与回滚。 |
| AI 审核 | 调用审核模型返回风险等级、内容标签、处理建议和理由，并按策略分流。 |
| 平台管理员 | 具有全平台管理权限的角色，可管理所有社区与用户。 |
| 社区管理员 | 管理指定社区全部事务的角色，包括分区内容规则与成员关系。 |
| RBAC | 基于角色的访问控制（Role-Based Access Control）。本系统采用“角色 + 作用域”的二维授权模型。 |
| JWT | JSON Web Token，本系统用于承载登录态的无状态令牌。 |
| ORM | 对象关系映射（Object-Relational Mapping）。 |
| DTO | 数据传输对象（Data Transfer Object），用于接口出入参。 |
| 仓储（Repository） | 封装持久化访问的对象，隔离业务逻辑与 ORM 细节。 |
| 沙箱（Sandbox） | 受限执行环境。事件回调脚本在其中运行，无法访问文件、网络与进程。 |
| 降级 | 外部依赖（如 AI 服务）不可用时，退回不依赖该能力的处理路径。 |

>

## 1.4 参考资料

> **表 1-2 参考资料**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **编号** | **名称** | **版本 / 日期** | **用途** |
| R1 | 《用户故事文档》 | V1.3 / 2026-11-25 | 需求来源与验收依据 |
| R2 | 《产品功能设计文档》 | 编制中 | 界面与交互设计的输入 |
| R3 | 《白盒黑盒测试文档》 | 待编制 | 测试用例设计依据 |
| R4 | 面向对象软件架构设计模板 | 课程下发 | 本文档的章节结构依据 |
| R5 | UML 2.5 规范（OMG） | 2017 | 类图、活动图、序列图记号 |
| R6 | OWASP ASVS 4.0 | 2021 | 安全设计检查项参考 |

>

# 2 系统架构

## 2.1 架构目标与设计原则

> 本系统的功能面很宽——既有多媒体内容管理，又有社区运营、实时通信、可编程回调与大模型能力。功能多不等于架构必须复杂，课程项目的现实约束是：开发周期短、人员少、部署环境简单、需要在课堂上稳定演示。因此架构目标确定为“边界清晰、权限集中、可扩展、可交付、可测试”，五条原则如下。

- 模块清晰：以业务能力而非技术分层切分模块，社区与成员、分区、帖子与媒体、互动组件、云盘与文件、频道、AI 审核、社区应用与自定义能力、通知与统计各自独立组织，模块之间通过应用服务接口交互，不允许跨模块直接访问对方的数据表。

- 权限集中：所有敏感操作必须在服务端完成身份与作用域校验。前端隐藏按钮只改善体验，不构成安全边界。权限判断收敛到统一的 PermissionService，避免每个接口各写一套判断。

- 组合优先：帖子、评论和频道消息都把正文与媒体附件分开建模，正文允许为空，附件通过关联表按顺序挂载，避免“文字或图片二选一”导致扩展受限。

- 可扩展：特殊帖子类型、自定义字段、事件回调、排行榜和社区卡片都采用“统一实体 + 类型配置/Schema”的可扩展模型，新增类型不需要复制主流程。

- 先保证可交付：采用模块化单体，而不是微服务。课程项目阶段引入服务拆分只会增加部署与调试成本，收益为零。模块化单体保留了未来按模块拆分的可能。

- 可测试：业务规则放在应用服务与领域对象中，与 HTTP 控制器、ORM、外部 AI 服务解耦，使认证、权限、发帖规则、成员审核、回调执行都可以用单元测试覆盖。

## 2.2 技术选型

> 技术选型以“团队熟悉、生态成熟、部署简单”为第一优先级。前端成员已经确定使用React 技术栈，因此用户端和管理端统一采用 Taro 的 React 实现，并以 H5 为唯一构建目标。Taro 在这里承担跨页面路由、组件适配、请求封装和构建职责，不用于生成小程序产物。

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **层次** | **建议选型** | **选择理由** | **状态** |
| 前端框架 | React + TypeScript + Taro（H5） | 复用小组已掌握的 React 能力；Taro 统一页面、路由、请求与构建配置；H5 产物直接部署为普通 Web 站点。 | 确定 |
| 前端形态 | 用户端 Web + 管理端 Web | 两端共享类型、请求层和基础组件，通过角色路由与权限守卫区分入口；不在小程序容器中运行。 | 确定 |
| 前端构建 | Taro CLI（H5 构建） | 开发使用 H5 热更新，发布输出静态文件，由 Nginx 托管；不执行小程序编译。 | 确定 |
| 状态与请求 | React Hooks + Zustand + Taro.request | 状态规模适合轻量方案；请求统一封装令牌、错误码和重试策略。 | 建议 |
| UI 组件 | Taro 基础组件 + 自建业务组件 | 避免依赖只适配某一小程序平台的组件库；用户端移动优先，管理端桌面优先。 | 确定 |
| 后端运行时 | Node.js 22 LTS + NestJS 12.x | 模块、依赖注入、守卫（Guard）机制与本文档的模块化单体设计天然对应，权限拦截可统一实现。 | 确定 |
| 数据访问 | Prisma ORM 7.x | Schema 即文档，可自动生成类型与迁移脚本。 | 确定 |
| 数据库 | MySQL 8.4（utf8mb4） | 课程已覆盖，事务与索引能力满足需要；utf8mb4 支持表情符号。 | 确定 |
| 认证 | 用户名 / 密码 + JWT | 需求明确不要求邮箱与手机号；JWT 适合前后端分离。 | 建议 |
| 实时通信 | WebSocket（Socket.IO 或原生） | 文字频道需要双向推送；原生协议依赖更少。 | 待确认 |
| 文件存储 | 本地卷 + 存储适配接口 | 课程演示无需对象存储；接口化后切换到 OSS/S3 只改适配器。 | 建议 |
| 任务执行 | 进程内队列 / 定时任务 | 审核、统计、回调属于异步后置动作，无需独立中间件。 | 建议 |
| 部署 | Docker Compose + Nginx | 一条命令拉起数据库、后端与 H5 静态站点，便于课堂演示复现。 | 建议 |

>
> 前端实现约束如下：所有页面使用 React 函数组件与 Hooks；涉及浏览器能力时只使用Taro H5 已验证 API，禁止直接调用 \`wx.\*\` 等小程序专有接口；请求、登录态、上传、错误提示分别封装在 \`services\`、\`store\`、\`components\` 中，页面组件不直接拼接接口 URL。管理端不另建第二套前端框架工程，复用同一 Taro 技术基线，以降低小组学习和维护成本。

## 2.3 设计模式与架构风格的应用

> 下表说明本文档在各处使用了哪些模式、解决什么问题。选型遵循“一处问题一个模式”，不为用模式而用模式。

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **模式 / 风格** | **应用位置** | **解决的问题** | **对应类或模块** |
| 分层架构 | 整体 | 把 HTTP 接入、业务规则、数据访问分离，使业务规则可在无 Web 环境下测试。 | Controller / Service / Repository |
| 模块化单体 | 后端整体 | 在单一部署单元内保持模块边界，降低运维成本。 | 各业务模块 |
| Repository | 数据访问 | 隔离 ORM 细节，业务层不出现 SQL 或 Prisma 调用。 | UserRepository 等 |
| 策略模式（Strategy） | 审核策略 | 文字、图片、视频的审核方式不同，且可替换为 AI 或规则，避免 if-else 膨胀。 | ModerationStrategy 及其实现 |
| 工厂 / 注册表 | 特殊帖子 | 按 postType 创建对应处理器，新增类型不改主流程。 | PostTypeRegistry |
| 观察者 / 事件驱动 | 回调、通知、统计 | 业务事件发生后触发订阅者，核心流程不与附加动作强耦合。 | EventBus、EventHook |
| 适配器（Adapter） | AI 服务、文件存储 | 隔离外部服务差异，更换提供方或降级时不波及业务代码。 | AiProvider、StorageAdapter |
| 声明式渲染 / 解释器 | 社区卡片页面 | 用受控 Schema 描述布局、样式、数据与动作，避免把自然语言结果直接当作任意前端源码执行。 | CardRenderer、CardSchemaValidator |
| 策略链（Chain） | 内容审核 | 按基础校验、AI 风险审核、敏感词降级和人工复核顺序处理，每层都可独立测试和替换。 | ModerationStrategy |
| 模板方法 | 发帖校验链 | 固定“鉴权→规则→审核→落库”的骨架，各帖子类型只实现差异步骤。 | PostPublishTemplate |
| 门面（Facade） | 权限校验 | 把角色、作用域、资源归属的组合判断收敛为一个入口。 | PermissionService |

## 2.4 总体架构

> 系统采用分层 + 模块化单体结构。表现层包含用户端 Web 与管理端 Web 两个入口，两者均由 React + TypeScript + Taro 构建为 H5 静态资源，实时能力由用户端内的WebSocket 客户端承担；应用层按业务能力切分为十个模块，横切关注点（事务、鉴权、日志、缓存）以拦截方式统一织入；基础设施层提供数据库、文件存储、任务执行与可降级的 AI 服务适配。
>
> ![图 2-1 系统总体架构图](architecture-v0.6-figures/image1.png)
>
> 图 2-1 系统总体架构图
>
> 调用关系说明：用户端与管理端页面通过 HTTPS 调用后端 REST 接口，用户端内的实时频道模块通过 WebSocket 建立长连接；H5 页面和接口在部署上都经由 Nginx 统一入口。后端应用服务是唯一的业务入口，只有它能访问数据库与文件存储；任务执行器由应用服务投递异步任务后驱动，AI 服务适配层用于审核与卡片生成，不可用时必须降级而不能阻塞发布主流程。

## 2.5 模块划分与依赖

> 模块划分遵循“高内聚、低耦合、与用户故事分组一致”的原则。下表给出各模块的职责与核心对象；模块间只允许单向依赖，禁止循环依赖。

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **模块** | **主要职责** | **核心类** | **可依赖模块** |
| 认证与用户 | 注册、登录、令牌签发与校验、个人资料与密码修改 | User、AuthService、TokenService | 无 |
| 社区与成员 | 社区信息与设置、加入申请、成员关系与角色变更 | Community、CommunityMember | 认证与用户 |
| 分区 | 分区创建、排序与分区级发帖规则 | Section | 社区与成员 |
| 帖子与媒体 | 发帖、改帖、删帖、列表与详情、附件关联、标签检索 | Post、PostAttachment、Tag | 社区与成员、分区 |
| 互动组件 | 正文加附件的评论与回复、评分、投票、打分、抽奖、问答、竞猜 | Comment、CommentAttachment、Rating、PostTypeRegistry | 帖子与媒体 |
| 云盘与文件 | 上传、存储、下载鉴权、云盘目录、文件引用 | DriveFile、StorageAdapter | 社区与成员 |
| 频道 | 频道管理、消息收发、在线状态 | Channel、ChannelMessage | 社区与成员 |
| 管理与审核 | 基础检查、AI 风险审核、模型降级、审核队列、违规处置与申诉 | ModerationRecord、AiReviewResult、ModerationStrategy | 全部业务模块 |
| 社区应用与自定义 | 卡片页面、Schema 渲染、应用版本、自定义字段、事件回调、主题、排行榜 | CommunityPage、CommunityPageVersion、CardRenderer、CustomField、EventHook | 社区与成员 |
| 通知与统计 | 站内通知、活跃度聚合、平台与社区统计 | Notification、StatisticsService | 全部业务模块 |

>
> “管理与审核”和“通知与统计”是仅有的两个可以依赖全部业务模块的模块，因为它们本身就是横切性质的。其他模块之间出现反向依赖即视为设计缺陷，应在评审时修正。
>

## 2.6 核心类设计

> 本节对应模板中的“类1、类2……”逐类详细设计。图中只保留最能说明职责的属性与方法，完整字段见第 5 章数据库设计。属性类型为逻辑类型：Long 表示整型主键，String(n) 表示长度上限 n 的字符串，DateTime 表示时间戳，? 表示可空。以 “-” 开头为私有属性，以 “+” 开头为公有方法。
>
> ![图 2-2 核心领域类图](architecture-v0.6-figures/image2.png)
>
> 图 2-2 核心领域类图
>
> ![图 2-3 支撑与扩展类图](architecture-v0.6-figures/image3.png)
>
> 图 2-3 支撑与扩展类图

### 2.6.1 User

> 类描述：平台用户。系统的身份主体，使用全局唯一的用户名与密码登录，不依赖邮箱或手机号。本类只负责自身资料与密码校验，登录态的生命周期由 AuthService 与 TokenService 管理。
>
> **表 2-1 User 类属性**

|              |              |                                              |
|:------------:|:------------:|:--------------------------------------------:|
|   **属性**   | **逻辑类型** |                   **说明**                   |
|      id      |     Long     |          主键，数据库自增或雪花 ID           |
|   username   |  String(32)  |  全局唯一登录名，唯一性由数据库唯一索引兜底  |
| passwordHash | String(100)  |       BCrypt 哈希值，禁止保存明文密码        |
| displayName  |  String(32)  |      展示昵称，允许与登录名不同且可重复      |
|  avatarUrl   | String(255)  |                头像地址，可空                |
|    status    |  UserStatus  | ACTIVE 正常 / DISABLED 禁用 / DELETED 已注销 |
|  createdAt   |   DateTime   |          注册时间，用于统计新增用户          |

>
> **表 2-2 User 类方法**

|  |  |
|:--:|:--:|
| **方法签名** | **说明** |
| register(username, password) | 校验用户名唯一与密码强度，生成哈希后落库；唯一冲突时抛出 DomainException |
| verifyPassword(raw) | 比对哈希是否匹配；连续失败计数与账号锁定由 AuthService 承担 |
| changePassword(old, new) | 校验旧密码后写入新哈希，并吊销该用户的既有令牌 |
| updateProfile(profile) | 修改昵称与头像；不接受用户名与状态字段 |

### 2.6.2 Community

> 类描述：社区主体，承载社区资料与基础规则。社区对所有人公开可浏览，成员资格只影响发帖等参与行为。加入审核开关与“仅成员可发帖”开关是本类的两个关键规则字段。
>
> **表 2-3 Community 类属性**

|                      |                 |                              |
|:--------------------:|:---------------:|:----------------------------:|
|       **属性**       |  **逻辑类型**   |           **说明**           |
|          id          |      Long       |             主键             |
|         name         |   String(40)    |   社区名称，平台内建议唯一   |
|     description      |   String(255)   | 社区简介，用于列表与主页展示 |
|       ownerId        |      Long       |    创建者 / 所有者用户 ID    |
| joinApprovalRequired |     Boolean     |    加入是否需要管理员审批    |
|  memberPostingOnly   |     Boolean     |     是否仅社区成员可发帖     |
|        status        | CommunityStatus |  NORMAL / FROZEN / ARCHIVED  |
|      createdAt       |    DateTime     |           创建时间           |

>
> **表 2-4 Community 类方法**

|                          |                                                  |
|:------------------------:|:------------------------------------------------:|
|       **方法签名**       |                     **说明**                     |
|     updateInfo(info)     |             修改名称、简介等展示信息             |
| updateSettings(settings) |     修改加入审批与发帖限制；变更写入审计日志     |
|   requestJoin(userId)    |  按审核开关返回 APPROVED 或 PENDING 的加入结果   |
|     isMember(userId)     | 判断用户是否为有效成员；发帖与频道准入的前置条件 |

### 2.6.3 Section

> 类描述：社区内的分区。分区是帖子的内容分类与发帖规则载体，不是管理员授权单元。分区规则统一由社区管理员维护。
>
> **表 2-5 Section 类属性**

|                   |               |                                          |
|:-----------------:|:-------------:|:----------------------------------------:|
|     **属性**      | **逻辑类型**  |                 **说明**                 |
|        id         |     Long      |                   主键                   |
|    communityId    |     Long      |               所属社区 ID                |
|       name        |  String(32)   |         分区名称，同一社区内唯一         |
|     sortOrder     |    Integer    |          展示排序，数值小者靠前          |
| postingRuleConfig |     JSON      | 分区级发帖限制，如等级门槛、每日发帖上限 |
|      status       | SectionStatus |            NORMAL / ARCHIVED             |

>
> **表 2-6 Section 类方法**

|                             |                                            |
|:---------------------------:|:------------------------------------------:|
|        **方法签名**         |                  **说明**                  |
|        create(data)         |   在指定社区下创建分区，需社区管理员权限   |
|        update(data)         |            修改名称、描述与排序            |
|          archive()          |    归档分区：停止新发帖，历史帖保留可读    |
| canPublish(userId, context) | 结合社区规则与分区规则判定本次发帖是否允许 |

### 2.6.4 CommunityMember

> 类描述：用户与社区之间的成员关系。同一用户在不同社区可拥有不同角色，这是“角色 + 作用域”授权模型的落点。
>
> **表 2-7 CommunityMember 类属性**

|             |              |                                              |
|:-----------:|:------------:|:--------------------------------------------:|
|  **属性**   | **逻辑类型** |                   **说明**                   |
|     id      |     Long     |                     主键                     |
| communityId |     Long     |   社区 ID，(communityId, userId) 联合唯一    |
|   userId    |     Long     |                   用户 ID                    |
|    role     |  MemberRole  |           MEMBER / COMMUNITY_ADMIN           |
|   status    | MemberStatus | PENDING 待审 / ACTIVE 有效 / REJECTED / LEFT |
|  joinedAt   |   DateTime   |              成为有效成员的时间              |

>
> **表 2-8 CommunityMember 类方法**

|                     |                                                |
|:-------------------:|:----------------------------------------------:|
|    **方法签名**     |                    **说明**                    |
| approve(reviewerId) |      审批通过：状态置 ACTIVE，记录审批人       |
|   reject(reason)    |   审批拒绝：状态置 REJECTED，保留理由供申诉    |
|  changeRole(role)   | 调整成员角色；降级为 MEMBER 时同时撤销分区授权 |
|       leave()       |      主动退出：状态置 LEFT，历史内容保留       |

### 2.6.5 Post

> 类描述：帖子主体。所有帖子类型共享同一张主表，类型差异通过 postType 与类型专属表承载。正文与附件分离，正文可为空，纯媒体帖通过 PostAttachment 组合多个资源。
>
> **表 2-9 Post 类属性**

|  |  |  |
|:--:|:--:|:--:|
| **属性** | **逻辑类型** | **说明** |
| id | Long | 主键 |
| communityId | Long | 所属社区 ID，用于数据隔离与统计 |
| sectionId | Long | 所属分区 ID |
| authorId | Long | 作者用户 ID |
| title | String(100) | 标题；纯媒体帖允许为空时由系统截取正文前若干字 |
| body | RichText? | 正文，可空；为空时至少存在一个附件 |
| postType | PostType | NORMAL / POLL / SCORE / LOTTERY / QNA / PREDICTION |
| status | PostStatus | PENDING / PUBLISHED / HIDDEN / DELETED |
| createdAt | DateTime | 发布时间，检索与排行依据 |

>
> **表 2-10 Post 类方法**

|  |  |
|:--:|:--:|
| **方法签名** | **说明** |
| publish() | 执行发布模板：鉴权 → 规则校验 → 审核 → 落库 → 发事件 |
| edit(body, fileIds) | 作者或有权限管理员修改正文与附件；是否限时可配置 |
| addAttachment(fileId, type) | 追加媒体、语音、涂鸦或云盘文件引用 |
| hasRenderableContent() | 校验正文非空或至少有一个可用附件 |
| hide(reason) | 管理员隐藏：状态置 HIDDEN，列表不可见但保留审计 |
| delete() | 软删除：状态置 DELETED，仅清理关联附件引用 |
| isEditableBy(userId) | 判断用户是否有权编辑本帖（作者本人或作用域内管理员） |

### 2.6.6 PostAttachment

> 类描述：帖子与媒体、云盘文件的关联对象。文件实体存于存储层，本类只保存引用与展示顺序，因此同一云盘文件可被多个帖子引用而不重复存储。
>
> **表 2-11 PostAttachment 类属性**

|  |  |  |
|:--:|:--:|:--:|
| **属性** | **逻辑类型** | **说明** |
| id | Long | 主键 |
| postId | Long | 所属帖子 ID |
| fileId | Long | 引用 drive_file.id；直传图片视频同样先落 file 记录 |
| displayOrder | Integer | 展示顺序 |
| attachmentType | AttachmentType | IMAGE / VIDEO / AUDIO / VOICE / DOODLE / DRIVE_REF |
| altText | String(255)? | 图片替代文本；供无障碍与内容审核使用 |

>
> **表 2-12 PostAttachment 类方法**

|                        |                                                    |
|:----------------------:|:--------------------------------------------------:|
|      **方法签名**      |                      **说明**                      |
| attach(postId, fileId) |          建立关联，校验文件归属与访问权限          |
|        detach()        | 解除关联；不删除文件实体，由清理任务按引用计数回收 |
|     reorder(order)     |                    调整展示顺序                    |

### 2.6.7 Comment

> 类描述：评论与回复。通过 parentId 自关联支持二级回复。正文与附件分离，同一条评论可以同时包含说明文字、多张图片、语音、涂鸦或云盘文件，不再使用 contentType 把评论限制为单一媒体类型。
>
> **表 2-13 Comment 类属性**

|  |  |  |
|:--:|:--:|:--:|
| **属性** | **逻辑类型** | **说明** |
| id | Long | 主键 |
| postId | Long | 所属帖子 ID |
| authorId | Long | 评论者 ID |
| parentId | Long? | 父评论 ID；为空表示一级评论 |
| body | RichText? | 评论正文，可空；为空时至少存在一个 CommentAttachment |
| status | CommentStatus | NORMAL / HIDDEN / DELETED |

>
> **表 2-14 Comment 类方法**

|  |  |
|:--:|:--:|
| **方法签名** | **说明** |
| create(body, fileIds) | 发表评论：校验登录态、帖子可见性、正文与附件组合 |
| edit(body, fileIds) | 修改正文与附件，仅作者本人 |
| addAttachment(fileId, type) | 追加图片、语音、涂鸦或云盘文件引用 |
| removeAttachment(attachmentId) | 解除附件引用，不直接删除文件实体 |
| hasRenderableContent() | 校验正文非空或至少有一个附件 |
| hide(reason) | 管理员隐藏，保留原内容用于申诉比对 |
| delete() | 软删除 |

### 2.6.8 CommentAttachment

> 类描述：评论与媒体资源的关联对象。保存文件引用、展示顺序和附件类型，使一条评论可以拥有任意数量的附件，而不是把文件路径塞进正文。
>
> **表 2-15 CommentAttachment 类属性**

|  |  |  |
|:--:|:--:|:--:|
| **属性** | **逻辑类型** | **说明** |
| id | Long | 主键 |
| commentId | Long | 所属评论 ID |
| fileId | Long | 引用 drive_file.id；语音、涂鸦与图片走同一文件元数据体系 |
| displayOrder | Integer | 展示顺序 |
| attachmentType | AttachmentType | IMAGE / VOICE / DOODLE / AUDIO / DRIVE_REF |
| altText | String(255)? | 替代文本与审核说明 |

>
> **表 2-16 CommentAttachment 类方法**

|                           |                                  |
|:-------------------------:|:--------------------------------:|
|       **方法签名**        |             **说明**             |
| attach(commentId, fileId) | 建立关联并校验文件归属与社区范围 |
|         detach()          |     解除关联；不删除文件实体     |
|      reorder(order)       |        调整评论内附件顺序        |

### 2.6.9 DriveFile

> 类描述：社区云盘中的文件元数据。实体文件保存在存储层，本类保存元数据与访问控制信息；下载时由本类判定权限后再签发临时访问地址。
>
> **表 2-17 DriveFile 类属性**

|             |              |                                           |
|:-----------:|:------------:|:-----------------------------------------:|
|  **属性**   | **逻辑类型** |                 **说明**                  |
|     id      |     Long     |                   主键                    |
| communityId |     Long     |                所属社区 ID                |
| uploaderId  |     Long     |                 上传者 ID                 |
|  fileName   | String(255)  |                原始文件名                 |
|  mimeType   | String(100)  |  MIME 类型，用于前端选择播放器与后端校验  |
|    size     |     Long     |           字节数，用于配额统计            |
| storageKey  | String(255)  |       存储层中的唯一键，不对外暴露        |
|   status    |  FileStatus  | UPLOADING / READY / QUARANTINED / DELETED |

>
> **表 2-18 DriveFile 类方法**

|                          |                                            |
|:------------------------:|:------------------------------------------:|
|       **方法签名**       |                  **说明**                  |
| upload(stream, metadata) | 流式写入存储层并落元数据；超限即中断并回滚 |
|        download()        | 返回带时效的下载地址；跨社区访问需额外授权 |
|         delete()         |    软删除元数据，实体由清理任务异步回收    |
|   checkAccess(userId)    |  判定用户是否可读该文件（同社区或已授权）  |

### 2.6.10 EventHook

> 类描述：管理员配置的事件回调。事件发生时向受限脚本提供事件对象，脚本只能调用白名单操作。脚本内容视为不可信输入，必须校验后入沙箱执行。
>
> **表 2-19 EventHook 类属性**

|  |  |  |
|:--:|:--:|:--:|
| **属性** | **逻辑类型** | **说明** |
| id | Long | 主键 |
| communityId | Long | 所属社区；回调只在本社区事件上触发 |
| eventType | String(64) | 订阅的事件类型，如 post.published、member.joined |
| scriptContent | Text | 脚本源码 |
| enabled | Boolean | 启用开关，便于灰度与快速止损 |
| version | Integer | 版本号，每次保存递增，便于回滚 |
| timeoutMs | Integer | 执行超时，默认 3000 毫秒 |

>
> **表 2-20 EventHook 类方法**

|                      |                                                      |
|:--------------------:|:----------------------------------------------------:|
|     **方法签名**     |                       **说明**                       |
|   validateScript()   |       静态校验：语法、禁用 API、超时与循环上限       |
| enable() / disable() |                启停回调；停用立即生效                |
|   execute(context)   | 在沙箱中执行并返回结果；超时或异常只记录不阻断主流程 |
| testRun(sampleEvent) |       用样例事件试运行，向管理员返回日志与错误       |

### 2.6.11 ModerationRecord

> 类描述：审核决策记录。规则命中、AI 自动决策与人工复核都写入同一记录序列，一条记录对应一次可追溯的处置结果。
>
> **表 2-21 ModerationRecord 类属性**

|  |  |  |
|:--:|:--:|:--:|
| **属性** | **逻辑类型** | **说明** |
| id | Long | 主键 |
| targetType | String(32) | POST / COMMENT / COMMENT_ATTACHMENT / CHANNEL_MESSAGE / FILE / USER |
| targetId | Long | 被审核对象 ID |
| source | ModerationSource | MANUAL / RULE / AI |
| result | Verdict | PASS / HIDE / DELETE / PENDING |
| aiReviewResultId | Long? | AI 决策时关联的模型调用结果 |
| reason | String(255) | 处置理由，面向用户展示与申诉说明 |
| reviewerId | Long? | 人工审核时为管理员 ID；规则与 AI 来源为空 |
| reviewedAt | DateTime? | 人工复核时间；自动决策时为空 |
| createdAt | DateTime | 审核时间 |

>
> **表 2-22 ModerationRecord 类方法**

|                              |                                  |
|:----------------------------:|:--------------------------------:|
|         **方法签名**         |             **说明**             |
| recordResult(result, reason) |  写入审核结论并联动更新对象状态  |
|    appeal(userId, reason)    | 用户申诉：挂起处置并进入复核队列 |

### 2.6.12 AiReviewResult

> 类描述：单次审核模型调用结果。保存模型版本、风险等级、内容标签、处理建议、判断理由、耗时及失败/降级信息，供自动分流、人工复核与问题追溯使用。
>
> **表 2-23 AiReviewResult 类属性**

|  |  |  |
|:--:|:--:|:--:|
| **属性** | **逻辑类型** | **说明** |
| id | Long | 主键 |
| targetType | String(32) | POST / COMMENT / COMMENT_ATTACHMENT / CHANNEL_MESSAGE |
| targetId | Long | 被审核对象 ID |
| riskLevel | RiskLevel | HIGH / MEDIUM / LOW |
| labels | JSON | 模型返回的内容标签数组 |
| recommendation | String(64) | PASS / REVIEW / REJECT 等处理建议 |
| rationale | Text | 模型返回的判断理由 |
| provider | String(64) | 模型提供方 |
| modelName | String(64) | 模型名称与版本 |
| latencyMs | Integer | 调用耗时 |
| status | ReviewStatus | SUCCESS / TIMEOUT / ERROR / INVALID_OUTPUT / FALLBACK |
| createdAt | DateTime | 调用时间 |

>
> **表 2-24 AiReviewResult 类方法**

|               |                                |
|:-------------:|:------------------------------:|
| **方法签名**  |            **说明**            |
| isHighRisk()  |    判断是否进入人工审核队列    |
|  isLowRisk()  |    判断是否可按策略自动通过    |
| toAuditView() | 返回供管理员复核的模型信息摘要 |

### 2.6.13 Tag

> 类描述：社区内标签。标签按社区隔离，便于社区内检索；帖子与标签是多对多关系，由 post_tag 中间表承载。
>
> **表 2-25 Tag 类属性**

|             |              |                                  |
|:-----------:|:------------:|:--------------------------------:|
|  **属性**   | **逻辑类型** |             **说明**             |
|     id      |     Long     |               主键               |
| communityId |     Long     |           所属社区 ID            |
|    name     |  String(24)  | 标签名，(communityId, name) 唯一 |
| usageCount  |   Integer    |   引用计数，用于热门标签与清理   |

>
> **表 2-26 Tag 类方法**

|                      |                                    |
|:--------------------:|:----------------------------------:|
|     **方法签名**     |              **说明**              |
|     rename(name)     |     重命名标签，需处理重名合并     |
| mergeTo(targetTagId) | 与目标标签合并，批量改写中间表引用 |
| attachToPost(postId) |    为帖子打标，同时维护引用计数    |

### 2.6.14 类之间的关系

> 下图与下表共同说明核心类之间的静态关系。多重性标注中 “1 : N” 表示一侧为单值、另一侧为集合；“M : N” 通过中间表实现，不在类图中直接连边。
>
> **表 2-27 核心类关系说明**

|  |  |  |  |  |
|:--:|:--:|:--:|:--:|:--:|
| **源类** | **目标类** | **关系类型** | **多重性** | **说明** |
| User | Community | 关联（owner） | 1 : N | 一个用户可创建多个社区 |
| Community | Section | 组合 | 1 : N | 分区随社区删除而失效 |
| Community | CommunityMember | 组合 | 1 : N | 成员关系依附于社区存在 |
| User | CommunityMember | 关联 | 1 : N | 同一用户在不同社区各有一条成员记录 |
| Section | Post | 关联（归类） | 1 : N | 帖子必须归属一个分区 |
| User | Post | 关联（作者） | 1 : N | 作者可发布多条帖子 |
| Post | PostAttachment | 组合 | 1 : N | 帖子删除后附件关联失效 |
| DriveFile | PostAttachment | 关联（引用） | 1 : N | 同一文件可被多个帖子引用 |
| Post | Comment | 组合 | 1 : N | 帖子删除后评论不可独立存在 |
| Comment | Comment | 自关联 | 1 : N | 通过 parentId 构成回复层级 |
| Comment | CommentAttachment | 组合 | 1 : N | 一条评论可同时挂载多个附件 |
| DriveFile | CommentAttachment | 关联（引用） | 1 : N | 同一文件可被帖子或评论引用 |
| ModerationRecord | AiReviewResult | 关联（可选） | N : 1 | AI 决策记录可追溯到一次模型调用 |
| Post | Tag | 关联（多对多） | M : N | 由 post_tag 中间表承载 |
| User | Rating | 关联 | 1 : N | 同一用户对同一帖子仅一条有效评分 |

### 2.6.15 多形态内容组合约束

> 帖子、评论和频道消息都必须使用同一组合规则：主实体只保存正文和状态，图片、视频、语音、涂鸦与文件引用统一进入附件关联表。这样既支持“纯文字”，也支持“文字 + 多张图片”“无文字纯媒体”等组合，并且可以独立审核、排序和删除附件。
>
> **表 2-28 内容组合约束**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **内容对象** | **正文** | **附件关联** | **必须满足的组合约束** |
| Post | body 可空 | post_attachment | 正文非空，或至少一个 READY 附件 |
| Comment | body 可空 | comment_attachment | 正文非空，或至少一个 READY 附件 |
| ChannelMessage | body 可空 | channel_message_attachment | 正文非空，或至少一个有效附件 |

>
> 附件表只保存 drive_file.id、attachmentType、altText 与 displayOrder，不得把 storage_key 或外部文件路径写进正文。主实体删除时附件关联随之失效，文件实体按引用计数与保留策略异步清理。评论与频道消息的正文和附件更新必须在同一事务内完成，并在提交前重新校验“正文或附件至少存在一个”。

### 2.6.16 扩展类清单

> 以下扩展类不在核心类图中逐个展开，但均需要独立表或明确的服务承载。其中 CommunityPage 与 CommunityPageVersion 支撑社区卡片应用，ModerationPolicy 与 AiReviewResult 支撑 AI 审核风险分流。
>
> **表 2-29 扩展类清单（与核心类图配合阅读）**

|  |  |  |
|:--:|:--:|:--:|
| **扩展类** | **职责** | **所属模块** |
| Friendship | 好友关系，双向记录，支持申请、同意、拉黑 | 社区与成员 |
| Channel | 频道定义（文字 / 语音 / 混合），含准入规则 | 频道 |
| ChannelMessage | 频道消息，保存可空正文与消息类型，不再用 messageType 限制单一媒体 | 频道 |
| ChannelMessageAttachment | 频道消息附件，支持文字消息额外携带图片、语音或文件 | 频道 |
| Notification | 站内通知，含已读状态与聚合策略 | 通知与统计 |
| CustomField | 社区自定义用户字段定义（键、类型、默认值） | 社区应用与自定义 |
| CustomFieldValue | 字段值，按（字段, 用户）唯一 | 社区应用与自定义 |
| Leaderboard | 排行榜定义（指标、周期、排序规则） | 社区应用与自定义 |
| LeaderboardEntry | 榜单条目，由定时任务计算写入 | 社区应用与自定义 |
| CommunityTheme | 社区主题配置（配色、背景、横幅） | 社区应用与自定义 |
| CommunityPage | 社区页面定义，保存 pageKey、当前发布版本和启用状态 | 社区应用与自定义 |
| CommunityPageVersion | 不可变页面版本，保存 Schema、自然语言需求、模型信息与发布状态 | 社区应用与自定义 |
| ModerationPolicy | 社区审核策略，配置低/中/高风险动作与模型失败降级动作 | 管理与审核 |
| SensitiveWord | 敏感词条目，支持分级与替换策略 | 管理与审核 |
| StatisticsDaily | 按日聚合的活跃与内容统计 | 通知与统计 |
| AuthSession | 登录会话，记录令牌指纹与吊销状态 | 认证与用户 |

## 2.7 角色与权限模型

> 系统采用“角色 + 作用域”的二维授权模型。角色本身不等于用户类型：同一个用户可以在A 社区是社区管理员、在 B 社区只是普通成员。所有权限判断以（用户, 资源）二元组为输入，由 PermissionService 统一裁决，避免各接口自行判断导致越权。
>
> **表 2-30 角色与权限模型**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **角色** | **作用域** | **典型权限** | **明确限制** |
| 平台管理员 | 全平台 | 管理全部用户与社区、任命社区管理员、查看平台统计 | 权限最大，账号数量应极少并单独审计 |
| 社区管理员 | 指定社区 | 管理成员与分区、复核 AI 审核结果、管理云盘与频道、生成并发布卡片页面、配置主题与回调 | 不能跨社区操作，不能修改平台配置 |
| 社区成员 | 指定社区 | 按社区设置发帖、互动、进入频道 | 成员身份不自动带来任何管理权限 |
| 普通用户 | 平台 | 浏览公开内容、申请加入社区、按权限评论与评分 | 非成员时可能无法在限制社区发帖 |

>
> 需要强调两条规则：其一，帖子默认可公开浏览，登录不是浏览的前提，社区成员资格只控制参与类行为；其二，前端隐藏按钮不构成权限控制，任何写操作都必须在服务端重新校验作用域。

## 2.8 需求追溯矩阵

> 下表把《用户故事文档 V1.3》的 51 条用户故事逐条映射到承载类与主要接口，用于确认“每条需求都有落点”，也便于测试阶段按故事设计用例。若某行找不到承载类，说明设计存在缺口，应在评审中补充。
>
> **表 2-31 用户故事与设计元素追溯矩阵**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **故事 ID** | **用户故事** | **承载类** | **主要接口** |
| ID1000226 | 注册账号 | User、AuthService | POST /api/auth/register |
| ID1000227 | 登录与退出账号 | User、TokenService、AuthSession | POST /api/auth/login、/logout |
| ID1000228 | 查看和修改个人资料及密码 | User | PATCH /api/users/me |
| ID1000229 | 浏览和进入社区 | Community | GET /api/communities/{id} |
| ID1000230 | 浏览社区分区 | Section | GET /api/communities/{id}/sections |
| ID1000231 | 浏览帖子列表和帖子详情 | Post | GET /api/posts、/api/posts/{id} |
| ID1000232 | 发布普通帖子 | Post、PostAttachment | POST /api/posts |
| ID1000233 | 修改和删除自己发布的帖子 | Post | PATCH / DELETE /api/posts/{id} |
| ID1000234 | 为帖子添加和维护标签 | Tag、PostAttachment | POST /api/posts/{id}/tags |
| ID1000235 | 按日期、标签和关键词检索 | Post、Tag | GET /api/posts?keyword&tags&from&to |
| ID1000236 | 对帖子发表评论和回复 | Comment、CommentAttachment | POST /api/posts/{id}/comments |
| ID1000237 | 对帖子进行评分 | Rating | POST /api/posts/{id}/rating |
| ID1000238 | 添加和管理好友 | Friendship | GET / POST /api/friends |
| ID1000239 | 接收系统通知 | Notification | GET /api/notifications |
| ID1000240 | 上传后处理和播放视频 | DriveFile、StorageAdapter | POST /api/files |
| ID1000241 | 发布和参与投票型帖子 | Post、PollConfig | POST /api/posts/{id}/poll |
| ID1000242 | 发布和参与打分型帖子 | Post、ScoreTarget | POST /api/posts/{id}/score |
| ID1000243 | 发布和参与抽奖型帖子 | Post、LotteryConfig | POST /api/posts/{id}/lottery |
| ID1000244 | 发布问答型帖子并采纳答案 | Post、QuestionConfig | POST /api/posts/{id}/answer |
| ID1000245 | 发布竞猜型帖子并公布结果 | Post、PredictionConfig | POST /api/posts/{id}/prediction |
| ID1000246 | 在帖子或回复中发布语音 | PostAttachment、CommentAttachment、DriveFile | POST /api/files 后提交 fileIds |
| ID1000247 | 在帖子或回复中插入涂鸦 | PostAttachment、CommentAttachment、DriveFile | POST /api/files 后提交 fileIds |
| ID1000248 | 管理社区公共云盘文件 | DriveFile | GET / DELETE /api/files |
| ID1000249 | 在帖子中引用云盘文件 | PostAttachment、DriveFile | POST /api/posts（带 fileIds） |
| ID1000250 | 使用文字频道进行实时交流 | Channel、ChannelMessage | WS /ws/…/channels/{id} |
| ID1000251 | 使用语音频道或混合频道 | Channel、ChannelMessage | WS /ws/…/channels/{id} |
| ID1000252 | 查看社区自定义主题效果 | CommunityTheme | GET /api/communities/{id}/theme |
| ID1000253 | 配置社区界面主题 | CommunityTheme | PUT /api/communities/{id}/theme |
| ID1000254 | 为社区用户添加自定义信息 | CustomField、CustomFieldValue | POST /api/communities/{id}/custom-fields |
| ID1000255 | 展示用户自定义信息数据卡片 | CustomFieldValue | GET /api/users/{id}/cards |
| ID1000273 | 查看社区卡片化页面 | CommunityPage、CommunityPageVersion、CardRenderer | GET /api/communities/{id}/pages/{pageKey} |
| ID1000274 | 用自然语言生成社区卡片页面 | CommunityPage、CommunityPageVersion、AiProvider | POST /api/communities/{id}/pages/{pageKey}/drafts |
| ID1000275 | 配置卡片数据绑定与交互动作 | CardSchemaValidator、CardActionExecutor | PATCH /api/community-pages/{pageId}/drafts/{versionId} |
| ID1000276 | 预览、发布和回滚卡片应用版本 | CommunityPageVersion、CardRenderer | POST /api/community-pages/{pageId}/publish、/rollback |
| ID1000256 | 创建和管理社区事件回调 | EventHook | GET / POST /api/communities/{id}/hooks |
| ID1000257 | 在回调中读取事件对象 | EventHook、EventBus | （沙箱内上下文） |
| ID1000258 | 测试、启停和查看回调 | EventHook | POST /api/hooks/{id}/test |
| ID1000259 | 用自然语言生成回调与卡片动作草稿 | AiProvider、EventHook、CardActionExecutor | POST /api/hooks/assist |
| ID1000260 | 配置社区内容审核与降级策略 | ModerationPolicy | PUT /api/communities/{id}/moderation |
| ID1000261 | AI 自动审核内容并执行风险分流 | ModerationStrategy、AiReviewResult、ModerationRecord | 发布/评论流程内联 + POST /api/ai/reviews |
| ID1000262 | 管理敏感词库和文本过滤 | SensitiveWord | GET / POST /api/sensitive-words |
| ID1000263 | 人工审核和处置社区内容 | ModerationRecord | POST /api/moderation/{id}/review |
| ID1000264 | 创建和配置社区排行榜 | Leaderboard | POST /api/communities/{id}/leaderboards |
| ID1000265 | 查看社区排行榜 | LeaderboardEntry | GET /api/communities/{id}/leaderboards |
| ID1000266 | 查询和管理系统用户 | User、AdminUserService | GET / DELETE /api/admin/users |
| ID1000267 | 查询和管理用户发布的内容 | Post、AdminContentService | GET / DELETE /api/admin/posts |
| ID1000268 | 创建和管理社区及分区 | Community、Section | POST /api/admin/communities |
| ID1000269 | 为分区设置发帖限制规则 | Section | PATCH /api/sections/{id} |
| ID1000270 | 查看社区及平台使用统计 | StatisticsService、StatisticsDaily | GET /api/admin/statistics |
| ID1000271 | 加入和退出社区 | CommunityMember | POST /api/communities/{id}/join |
| ID1000272 | 审批和管理社区成员 | CommunityMember | POST /api/…/join-requests/{id}/review |

## 2.9 社区卡片应用模型

> 社区卡片页面采用“页面定义 + 不可变版本”的模型。管理员输入一句自然语言后，AiProvider 生成声明式 Schema 草稿；CardSchemaValidator 校验组件、属性、数据源、动作和社区作用域；CardRenderer 在预览和正式页面中按已发布版本渲染。自然语言生成结果不能直接覆盖线上页面，也不能绕过服务端权限。
>
> **表 2-32 社区卡片应用模型**

|  |  |  |
|:--:|:--:|:--:|
| **设计对象** | **职责** | **关键约束** |
| CommunityPage | 标识社区页面与当前发布版本 | 按 communityId + pageKey 唯一 |
| CommunityPageVersion | 保存不可变 Schema 版本、提示词、差异与模型信息 | 草稿、已发布、已归档状态互斥 |
| CardSchemaValidator | 校验组件白名单、数据源、动作与页面结构 | 模型输出视为不可信输入 |
| CardRenderer | 按组件注册表和当前用户权限渲染页面 | 只展示当前发布版本 |
| CardActionExecutor | 执行跳转、筛选、刷新与白名单提交动作 | 每次写操作再次服务端鉴权 |

>
> 发布流程固定为：自然语言需求 → Schema 草稿 → 静态校验 → 桌面/移动预览 → 管理员确认 → 新版本发布；发布失败时保留上一个可用版本。回滚不是覆盖旧记录，而是以历史 Schema 创建新的发布版本，保证审计链完整。
>

# 3 用例活动图与用例实现

> 本章选取六个最具代表性的场景，说明系统实际如何工作。每个场景给出两幅视图：活动图表达业务分支与结束状态，序列图表达对象之间的调用顺序与消息签名。按模板要求，每节先说明该用例完成什么功能，再对活动图的每一个结束状态逐一描述，最后以编号步骤列出过程，每一步都写明调用的方法与传入参数。需要说明的是，图中的控制器与服务名称为逻辑名称，最终代码可按实际框架调整，但职责划分不应改变。

## 3.1 用户注册与登录

> 本用例完成两件事：用户以唯一用户名和密码创建账号；用户以用户名和密码换取访问令牌。系统不要求邮箱与手机号，因此账号找回能力受限，这一点已在《产品功能设计文档》中作为已知取舍记录。
>
> ![图 3-1 用户登录活动图](architecture-v0.6-figures/image4.png)
>
> 图 3-1 用户登录活动图
>
> **表 3-1 登录用例结束状态说明**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **结束状态** | **触发条件** | **系统行为** | **用户可见结果** |
| 登录成功 | 账号存在、密码正确、状态为 ACTIVE | 签发 JWT，写入会话指纹，返回用户资料 | 跳转首页，后续请求自动携带令牌 |
| 登录失败 | 账号不存在、密码错误或账号被禁用 | 统一返回 401 与同一提示文案，记录失败次数 | 停留在登录页，可修改后重试 |

>
> 对外提示统一为“用户名或密码错误”，不区分账号是否存在，避免被用于枚举账号。连续失败达到阈值后的锁定策略见 7.1 节。
>
> ![图 3-2 用户登录时序图](architecture-v0.6-figures/image5.png)
>
> 图 3-2 用户登录时序图

### 3.1.1 注册过程（方法与参数）

1.  客户端提交 POST /api/auth/register，请求体包含 username（3—32 字符）、password（明文，仅用于传输）、displayName（可选）。

2.  AuthController.register(RegisterDto dto) 接收请求并做参数格式校验，格式不合法直接返回 400，不进入业务层。

3.  AuthService.register(dto) 调用 userRepository.existsByUsername(dto.username)；返回 true 时抛出 DuplicateUsernameException。

4.  AuthService 调用 passwordPolicy.validate(dto.password) 校验强度，再调用 hasher.hash(dto.password) 生成 BCrypt 哈希。

5.  UserRepository.save(new User(username, hash, displayName)) 落库；数据库唯一索引在并发注册时作为最终防线。

6.  返回 201 与用户基本信息（不含密码字段）。注册后是否自动登录由产品设计确定，当前设计为返回令牌，与登录一致。

### 3.1.2 登录过程（方法与参数）

7.  客户端提交 POST /api/auth/login，请求体为 {username, password}。

8.  AuthController.login(LoginDto dto) 校验非空后转交 AuthService.login(dto)。

9.  AuthService 调用 userRepository.findByUsername(username)，得到 User 实体或空值；为空时仍执行一次哈希比对，以抹平时间差。

10. AuthService 调用 user.verifyPassword(password)，返回布尔值。

11. 校验 user.status 是否为 ACTIVE；禁用账号返回 403，而不是 401。

12. TokenService.createToken(userId, ttl) 生成 JWT，写入 subject 与过期时间，并将会话指纹写入 auth_session 表，以支持主动吊销。

13. 返回 200，data 包含 user（脱敏后）与 token、expiresIn。

14. 控制器记录登录审计：用户 ID、时间、IP、结果；失败仅记录，不返回给客户端。

## 3.2 加入社区与成员审核

> 本用例完成社区加入流程。用户可浏览任意社区及其公开帖子，加入社区后才在受限社区获得发帖资格。社区可配置是否需要管理员审批，审批结果通过站内通知告知申请人。
>
> ![图 3-3 加入社区活动图](architecture-v0.6-figures/image6.png)
>
> 图 3-3 加入社区活动图
>
> **表 3-2 加入社区用例结束状态说明**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **结束状态** | **触发条件** | **系统行为** | **用户可见结果** |
| 结束（已加入） | 用户已登录、非成员、社区无需审核 | 建立 ACTIVE 成员关系，发通知给社区管理员 | 按钮变为“已加入”，可发帖 |
| 结束（待审批） | 用户已登录、非成员、社区开启审核 | 写入 PENDING 申请，通知管理员待办 | 显示“审批中”，不可发帖 |
| 结束（未加入） | 未登录或已是成员 | 未登录时引导登录；已是成员时直接返回当前状态 | 跳转登录页，或提示“你已是该社区成员” |

>
> ![图 3-4 加入社区与成员审核时序图](architecture-v0.6-figures/image7.png)
>
> 图 3-4 加入社区与成员审核时序图

### 3.2.1 申请与审批过程（方法与参数）

15. 客户端提交 POST /api/communities/{communityId}/join，路径参数为社区 ID，无请求体；用户身份从令牌解析。

16. CommunityController.requestJoin(communityId, principal.userId) 转交 CommunityService.requestJoin(communityId, userId)。

17. CommunityService 调用 communityRepository.findById(communityId)，社区不存在返回 404，状态非 NORMAL 返回 403。

18. CommunityService 调用 membershipRepository.findMember(communityId, userId)；已是 ACTIVE 成员时直接返回当前状态，不重复建关系。

19. 读取 community.joinApprovalRequired：为 false 时构造 CommunityMember(role=MEMBER, status=ACTIVE) 并 save；为 true 时构造 status=PENDING 的申请记录。

20. NotificationService.notify(userIds = 社区管理员, type = JOIN_REQUEST) 推送待办。

21. 返回 200，data.status 取值为 APPROVED 或 PENDING，前端据此切换按钮文案。

22. 审批环节由管理员调用 POST /api/communities/{id}/join-requests/{rid}/review，请求体为 {decision, reason}；ModerationService 校验管理员作用域后调用 member.approve(reviewerId) 或 member.reject(reason)。

## 3.3 发布帖子与媒体引用

> 本用例完成帖子发布，正文和附件可以同时存在。用户可以先上传图片、视频、语音或涂鸦，也可以在正文中引用云盘文件，再提交一个“正文 + fileIds”的组合请求。是否允许发布由登录态、用户状态、社区开关、成员身份、分区规则、附件合法性与审核策略共同决定；校验顺序固定，任一环节不通过即短路返回，不产生半成品数据。
>
> ![图 3-5 发布帖子活动图](architecture-v0.6-figures/image8.png)
>
> 图 3-5 发布帖子活动图
>
> **表 3-3 发布帖子用例结束状态说明**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **结束状态** | **触发条件** | **系统行为** | **用户可见结果** |
| 结束（失败） | 未登录、账号禁用、无分区发帖权限或附件非法 | 短路返回对应错误码，不写入任何帖子记录 | 表单保留内容并提示具体原因 |
| 结束（已发布） | 校验全部通过且 AI 判定为低风险 | 帖子状态置 PUBLISHED，关联附件与标签，写入 AI 审核记录并发出 post.published 事件 | 跳转帖子详情页，列表可见 |
| 结束（待审核） | AI 判定高风险/中等风险或敏感词命中 | 帖子状态置 PENDING，保存模型结果并通知作者与审核员，对其他用户不可见 | 提示“已提交审核”，作者本人可见审核中状态 |

>
> ![图 3-6 发布帖子时序图](architecture-v0.6-figures/image9.png)
>
> 图 3-6 发布帖子时序图

### 3.3.1 发布过程（方法与参数）

23. 客户端先调用 POST /api/files 上传媒体，得到 fileId 列表；再提交 POST /api/posts，请求体为 {communityId, sectionId, title, body, postType, fileIds\[\], tagIds\[\]}。

24. PostController.publish(PublishDto dto, principal) 校验必填字段与长度上限。

25. PostService.publish(dto) 调用 PermissionService.checkPublish(userId, communityId, sectionId)，返回 Allowed 或 Forbidden。

26. PermissionService 内部依次判定：用户状态、社区状态、社区成员发帖限制、分区发帖规则；任一不满足即返回具体原因码。

27. PostService 调用 fileService.bindAttachments(fileIds, userId)，校验文件归属、MIME 白名单与社区配额，返回 Attachment 列表。

28. PostService 调用 ModerationService.evaluate(target, policy)，先执行必填与敏感词检查，再调用 AiProvider 获取风险等级；AI 超时、异常或输出不合法时改为 SensitiveWordFilter 降级。

29. ModerationService 将模型调用写入 AiReviewResult，并按策略返回 PASS、PENDING 或拒绝；低风险自动通过，高风险进入人工审核，中等风险按社区策略处理。

30. PostRepository.save(post, attachments, tagIds) 在同一事务内写入主表、附件关联表与标签关联表，保证原子性。

31. 发布成功后 EventBus.emit(PostPublished, payload)，触发通知、统计与已配置的事件回调。

> 发帖服务在写库前必须校验“body 非空或至少一个 READY 附件”，否则返回 400。正文与 post_attachment 关联在同一事务内写入；文件实体不在事务内复制，失败时由清理任务回收无引用文件。

### 3.3.2 特殊帖子的扩展方式

> 投票、打分、抽奖、问答、竞猜等类型不在 Post 主表上堆字段，而是采用“主表 + postType + 类型专属表”的组合。发布时由 PostTypeRegistry 根据 postType 取得对应处理器，处理器负责校验类型专属配置并写入专属表；读取时统一返回帖子详情附加一个 typeConfig 字段。
>
> **表 3-4 特殊帖子类型的扩展结构**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **类型** | **专属数据结构** | **核心操作** | **关键校验** |
| 投票 | poll、poll_option、poll_vote | 创建选项、投票、查看结果 | 截止时间前可投；是否允许多选由配置决定 |
| 打分 | score_target、score_record | 提交分值、查看汇总与分布 | 同一用户对同一对象仅一条有效评分 |
| 抽奖 | lottery_config、lottery_entry、lottery_result | 报名、开奖、通知中奖者 | 开奖后不可报名；参与者名单不可篡改 |
| 问答 | question_config、accepted_answer | 提交回答、采纳答案 | 仅提问者可采纳；同一帖子仅一个采纳答案 |
| 竞猜 | prediction_config、prediction_entry | 提交预测、公布结果 | 公布后不可修改预测；结果与配置选项一致 |

## 3.4 AI 审核与人工复核

> 发布帖子、评论或媒体后，系统先执行基础校验与敏感词检查，再调用审核模型返回风险等级、内容标签、处理建议和理由。低风险自动通过，高风险进入人工审核，中等风险按社区策略处理；模型超时、失败或输出不合法时降级为敏感词检查。管理员可以复核 AI 决策并覆盖结果，但普通用户不能改变审核状态，模型也不能绕过服务端权限。
>
> ![图 3-7 AI 审核与风险分流时序图](architecture-v0.6-figures/image10.png)
>
> 图 3-7 AI 审核与风险分流时序图
>
> **表 3-5 审核用例结束状态说明**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **结束状态** | **触发条件** | **系统行为** | **用户可见结果** |
| 自动通过 | AI 返回 LOW，或降级后的敏感词检查通过 | 对象状态置 PUBLISHED，保存 AiReviewResult 与自动处置记录 | 内容直接发布，作者看到发布成功 |
| 转人工审核 | AI 返回 HIGH，或 MEDIUM 按策略转人工 | 对象状态置 PENDING，保存模型结果并进入审核队列 | 作者看到审核中，内容暂不公开 |
| 降级处理 | 模型超时、异常或返回格式不合法 | 执行 SensitiveWordFilter；命中则拦截或转人工，未命中时按策略通过并标记 fallback | 成功提示可能带“降级审核”内部标记，不向普通用户泄露规则 |
| 人工通过 | 管理员复核后判定合规 | 对象状态置 PUBLISHED，记录审核结论 | 内容恢复展示，作者收到通知 |
| 隐藏 | 内容违规但情节较轻 | 对象状态置 HIDDEN，保留原内容供申诉 | 列表不可见，作者看到处置理由 |
| 删除 | 内容严重违规或违法 | 对象状态置 DELETED，清理关联引用 | 不可见且不可恢复（保留审计快照） |
| 越权被拒 | 管理员操作超出自身作用域 | 返回 403 并记录越权尝试 | 提示无权限，操作不生效 |

### 3.4.1 AI 审核与风险分流过程

32. 内容服务在保存前调用 ModerationService.evaluate(target, policy)，target 包含正文、附件 fileId、作者、社区与内容类型。

33. ModerationService 先执行格式、必填项与敏感词检查；明显非法内容直接拒绝，不发起模型调用，以降低成本和延迟。

34. AiProvider.review(payload, timeoutMs) 调用审核模型，要求返回结构化结果：{riskLevel, labels\[\], recommendation, rationale}。

35. ModerationService 校验模型输出结构；HIGH 进入 PENDING，LOW 按策略 PASS，MEDIUM 读取社区配置。未配置时默认进入人工审核。

36. 若模型超时、异常或返回格式不合法，SensitiveWordFilter.check(target) 接管；命中规则时按配置拦截或转人工，未命中时按降级策略通过。

37. ModerationRepository.saveAiReview(result) 写入模型提供方、模型版本、请求时间、风险等级、标签、建议、理由、耗时、状态与降级原因。

38. ModerationRepository.recordDecision(record) 写入自动处置结果，并通过 aiReviewResultId 关联模型调用。

39. 若结果为 PENDING，通知作者与有权限的审核员；若为 PASS，内容进入正常发布流程。

> ![图 3-8 人工复核时序图](architecture-v0.6-figures/image11.png)
>
> 图 3-8 人工复核时序图

### 3.4.2 人工复核过程

40. 管理端调用 GET /api/moderation?status=PENDING&page=1&pageSize=20，查询参数含状态与分页。

41. ModerationController.listPending(scope, page) 从令牌解析管理员身份，转交 ModerationService.listPending(userId, query)。

42. PermissionService.checkScope(userId, communityIds) 返回作用域；平台管理员得到全集标识，其余按成员关系与分区授权收敛。

43. ModerationService 按作用域查询待审队列，返回分页结果，每条含对象快照、正文与附件、命中规则、AI 风险等级、标签、建议与理由。

44. 管理员提交 POST /api/moderation/{targetId}/review，请求体为 {targetType, verdict, reason}。

45. ModerationService.review(targetId, verdict, reason) 再次校验作用域（防止越权提交），再更新对象状态。

46. AuditRepository.insert(record) 追加人工审核记录：来源、结论、理由、操作者、复核时间与关联的 AI 结果，不覆盖自动决策记录。

47. NotificationService 通知作者处置结果；作者可发起申诉，进入复核队列。

## 3.5 事件回调执行

> 本用例完成社区的“可编程”能力：管理员订阅事件并编写脚本，事件发生时脚本在沙箱中运行。设计上把脚本视为不可信输入，因此执行前后都要有约束——执行前静态校验，执行中限制能力与资源，执行后记录审计。
>
> ![图 3-9 事件回调执行时序图](architecture-v0.6-figures/image12.png)
>
> 图 3-9 事件回调执行时序图
>
> **表 3-6 事件回调用例结束状态说明**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **结束状态** | **触发条件** | **系统行为** | **用户可见结果** |
| 执行成功 | 脚本通过校验且未超时 | 按白名单操作生效，写入执行日志 | 管理员在日志中看到执行结果与耗时 |
| 校验失败 | 脚本含禁用 API 或语法错误 | 拒绝保存 / 拒绝执行，返回具体行号与原因 | 编辑页提示错误位置 |
| 执行超时 | 运行超过 timeoutMs | 强制终止，记录超时告警，不阻断主流程 | 日志标记超时，业务请求仍正常返回 |

### 3.5.1 回调执行过程（方法与参数）

48. 业务服务在关键动作完成后调用 EventBus.emit(eventType, payload)，例如发帖成功后发出 post.published。

49. EventBus.dispatch(event) 异步分发，不阻塞主请求；订阅者按事件类型匹配。

50. HookService.loadEnabledHooks(communityId, eventType) 取出启用的回调列表，按版本号从新到旧执行。

51. ScriptValidator.validate(script) 做静态校验：语法树解析、禁用标识符扫描、循环与递归深度上限、脚本体积上限。

52. Sandbox.execute(script, context, allowlist) 在受限上下文执行，context 为只读事件对象，allowlist 为允许调用的操作集合。

53. 执行结果分三种：成功返回返回值；超时抛 TimeoutError 并终止；异常被捕获后写入日志，两者都不回抛给业务主流程。

54. HookService 写入审计：回调 ID、事件 ID、耗时、结果、错误摘要。

55. 若回调类型为“前置可阻断”（如进入帖子前），必须约定返回值语义，并且回调异常一律视为“不阻断”，防止回调故障演变为权限绕过。

> 安全约束是本用例的核心：脚本不得访问数据库连接、文件系统、环境变量、任意网络地址或进程 API，只能通过白名单操作影响系统。AI 辅助生成脚本属于加分功能，生成结果同样必须走完整校验与沙箱流程，不能因为“AI 生成”而跳过检查。

## 3.6 社区卡片页面生成与发布

> 本用例完成“一句话修改社区界面”的受控闭环。管理员提交自然语言需求后，系统生成卡片 Schema 草稿，完成组件、数据源、动作与权限校验，再由管理员预览并发布。卡片动作优先使用声明式配置，复杂逻辑才进入受限事件回调。
>
> ![图 3-10 社区卡片页面生成与发布时序图](architecture-v0.6-figures/image13.png)
>
> 图 3-10 社区卡片页面生成与发布时序图
>
> **表 3-7 社区卡片页面结束状态说明**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **结束状态** | **触发条件** | **系统行为** | **用户可见结果** |
| 生成草稿 | 自然语言需求和目标页面合法 | 保存 DRAFT 版本及模型信息 | 管理员看到变更摘要与草稿 |
| 校验失败 | Schema、组件、数据源或动作不合法 | 拒绝发布并返回具体错误位置 | 编辑页高亮错误，线上页面不变 |
| 发布成功 | 管理员确认且校验通过 | 生成新的 PUBLISHED 版本并切换 currentVersionId | 访客看到新页面，旧版本仍保留 |
| 回滚成功 | 管理员选择历史版本 | 以历史 Schema 创建新的 PUBLISHED 版本 | 访客看到回滚后的页面，历史审计完整 |

### 3.6.1 生成、预览与发布过程

56. 管理员提交 POST /api/communities/{id}/pages/{pageKey}/drafts，请求体为 {prompt, baseVersionId?}。

57. CardGenerationService 调用 AiProvider 生成 Schema 补丁，返回变更摘要与完整草稿；生成结果保存为 CommunityPageVersion(status=DRAFT)。

58. CardSchemaValidator 校验组件白名单、属性类型、数据源作用域、动作白名单、资源引用和页面结构。

59. CardRenderer.renderDraft(versionId, viewport) 生成桌面端与移动端预览，不执行会改变真实数据的动作。

60. 管理员调用 POST /api/community-pages/{pageId}/publish，请求体为 {versionId, changeSummary}；PermissionService 校验社区管理员作用域。

61. CommunityPageVersion.publish() 生成不可变发布版本，CommunityPage.currentVersionId 指向新版本；旧版本保留用于回滚。

62. 发布失败时保持 currentVersionId 不变；回滚通过创建新版本实现，不覆盖历史记录。

63. 系统记录需求、模型提供方与版本、Schema 差异、发布人和发布时间，并在审计日志中关联。

> 卡片 Schema 只允许引用组件注册表中的组件与属性，数据源必须显式声明社区作用域，动作必须来自白名单。发布版本保存完整 Schema、自然语言需求、模型提供方与版本、变更摘要和操作者；预览只读取已校验的草稿，正式页面只读取当前发布版本。默认模式不执行任意 CSS、DOM 或 JavaScript，自定义组件需要单独的注册与审核流程。
>

# 4 部署视图

> 课程演示阶段采用单机 + Docker Compose 的最小部署：一台主机上运行 Nginx、后端应用、数据库与文件存储卷。用户端和管理端的 Taro H5 构建产物均发布为静态文件，由 Nginx 统一托管；浏览器只访问 Nginx 暴露的 HTTPS 地址，不直接访问 Node.js 或数据库。若后续需要对外提供服务，再按下图把数据库与文件存储拆到独立节点，并补充备份与监控。
>
> ![图 4-1 系统部署视图](architecture-v0.6-figures/image14.png)
>
> 图 4-1 系统部署视图
>
> **表 4-1 部署节点说明**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **节点** | **部署内容** | **规格建议** | **说明** |
| 用户设备 | 浏览器 / 移动浏览器 | — | 访问用户端页面，无需安装客户端 |
| Web 入口 | Nginx + Taro H5 静态资源 | 1 核 1 G | HTTPS 终止、用户端与管理端静态资源托管、反向代理 /api 与 /ws |
| 应用节点 | 后端 API + WebSocket 服务 | 2 核 2 G 起 | 处理业务请求与实时消息，是无状态节点，可水平扩展 |
| 任务节点 | 审核、统计、回调任务 | 可与应用节点同容器 | 初期合并部署，任务量大时再独立 |
| 数据库节点 | MySQL 8.4 | 2 核 4 G，SSD | 数据卷必须持久化，定期逻辑备份 |
| 文件存储节点 | 本地卷 / 对象存储 | 按内容量估算 | 数据库只存元数据与存储键 |
| 外部服务 | 审核与卡片生成模型 | — | 审核低风险自动通过；模型不可用时降级为敏感词检查 |

>

## 4.1 进程视图到物理节点的映射

> 部署注意事项：数据库口令与 JWT 密钥通过环境变量注入，禁止写入代码仓库；上传目录必须关闭可执行权限；数据库与文件目录纳入备份策略；生产环境应限制 MySQL 仅监听内网地址。
>
> **表 4-2 进程到节点映射**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **进程** | **所属节点** | **通信对象** | **协议 / 端口** |
| Nginx 主进程 | Web 入口 | 浏览器、应用节点 | HTTPS 443 → 反代 8080 / 8080+/ws |
| 后端 API 进程 | 应用节点 | Nginx、MySQL、文件存储、任务进程 | HTTP 8080、JDBC 3306 |
| WebSocket 服务 | 应用节点 | 频道客户端、后端 API | WSS 443（经 Nginx 转发） |
| 任务执行进程 | 任务节点 | MySQL、文件存储、AI 服务 | 进程内队列 + HTTPS 出网 |
| MySQL 服务进程 | 数据库节点 | 后端 API、任务进程 | TCP 3306（仅内网） |
| 用户端 H5 静态资源 | Web 入口 | 浏览器 | HTTPS 443 |
| 管理端 H5 静态资源 | Web 入口 | 浏览器 | HTTPS 443 |

>

# 5 数据库设计

> 数据库采用 MySQL 8.4，字符集 utf8mb4（支持表情符号），排序规则 utf8mb4_0900_ai_ci。设计遵循三条约定：所有业务表带 id 主键与 created_at；社区级数据必须能通过外键或community_id 字段明确归属，以便实施数据隔离；删除统一采用软删除（status 标记），物理清理交给维护任务。
>
> ![图 5-1 核心实体关系图](architecture-v0.6-figures/image15.png)
>
> 图 5-1 核心实体关系图
>
> **表 5-1 数据表清单**

|  |  |  |
|:--:|:--:|:--:|
| **表名** | **用途** | **主要字段与约束** |
| user | 用户 | id PK；username UQ；password_hash；display_name；avatar_url；status |
| auth_session | 登录会话 | id PK；user_id FK；token_fingerprint；expires_at；revoked_at |
| community | 社区 | id PK；name；description；owner_id FK；join_approval_required；member_posting_only；status |
| community_member | 成员关系 | id PK；community_id FK；user_id FK；role；status；UQ(community_id, user_id) |
| community_join_request | 加入申请 | id PK；community_id FK；user_id FK；status；reason；reviewer_id；reviewed_at |
| section | 分区 | id PK；community_id FK；name；sort_order；posting_rule_config；status |
| post | 帖子 | id PK；community_id FK；section_id FK；author_id FK；title；body NULL；post_type；status；created_at IX |
| post_attachment | 帖子附件 | id PK；post_id FK；file_id FK；display_order；attachment_type；alt_text |
| comment | 评论 | id PK；post_id FK；author_id FK；parent_id；body NULL；status；created_at |
| comment_attachment | 评论附件 | id PK；comment_id FK；file_id FK；display_order；attachment_type；alt_text |
| drive_file | 文件元数据 | id PK；community_id FK；uploader_id FK；file_name；mime_type；size；storage_key；status |
| tag | 标签 | id PK；community_id FK；name；usage_count；UQ(community_id, name) |
| post_tag | 帖子标签 | PK(post_id, tag_id)；FK post_id；FK tag_id |
| rating | 评分 | id PK；post_id FK；user_id FK；score；UQ(post_id, user_id) |
| channel | 频道 | id PK；community_id FK；name；channel_type；status |
| channel_message | 频道消息 | id PK；channel_id FK；user_id FK；body NULL；message_kind；created_at IX |
| channel_message_attachment | 频道消息附件 | id PK；message_id FK；file_id FK；display_order；attachment_type；alt_text |
| custom_field | 自定义字段定义 | id PK；community_id FK；field_key；field_name；data_type；UQ(community_id, field_key) |
| custom_field_value | 自定义字段值 | id PK；field_id FK；user_id FK；value；UQ(field_id, user_id) |
| event_hook | 事件回调 | id PK；community_id FK；event_type；script_content；enabled；version；timeout_ms |
| community_page | 社区卡片页面 | id PK；community_id FK；page_key；current_version_id；enabled；UQ(community_id, page_key) |
| community_page_version | 社区卡片版本 | id PK；page_id FK；version_no；schema_json；prompt_text；model_info_json；status；created_by；published_at；UQ(page_id, version_no) |
| moderation_policy | 社区审核策略 | id PK；community_id FK；low_action；medium_action；high_action；fallback_action；enabled |
| sensitive_word | 敏感词 | id PK；word UQ；level；action |
| ai_review_result | AI审核结果 | id PK；target_type；target_id；risk_level；labels_json；recommendation；rationale；provider；model_name；latency_ms；status；fallback_reason；created_at IX |
| moderation_record | 审核决策 | id PK；target_type；target_id；source；result；ai_review_result_id；reason；reviewer_id；reviewed_at；created_at IX |
| notification | 通知 | id PK；user_id FK；type；title；content；read_at |
| leaderboard | 排行榜定义 | id PK；community_id FK；metric；period；sort_rule |
| leaderboard_entry | 榜单条目 | id PK；leaderboard_id FK；user_id FK；score；rank_no |
| statistics_daily | 日统计 | id PK；scope_type；scope_id；stat_date；metric；value；UQ(scope_type, scope_id, stat_date, metric) |

## 5.1 关键表结构示例

> 下面给出内容组合与 AI 审核相关表的字段定义，其余表按清单落地。字段类型按 MySQL 8.4 书写，正文使用 body 字段，媒体路径不进入正文。

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<tbody>
<tr>
<td><p>-- 用户表：唯一性由数据库保证，应用层校验只用于友好提示</p>
<p>CREATE TABLE `user` (</p>
<p>`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,</p>
<p>`username` VARCHAR(32) NOT NULL COMMENT '登录名，全局唯一',</p>
<p>`password_hash` VARCHAR(100) NOT NULL COMMENT 'BCrypt 哈希',</p>
<p>`display_name` VARCHAR(32)NOT NULL,</p>
<p>`avatar_url` VARCHAR(255) DEFAULT NULL,</p>
<p>`status` TINYINT NOT NULL DEFAULT 1 COMMENT '1正常 2禁用 3注销',</p>
<p>`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,</p>
<p>`updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,</p>
<p>PRIMARY KEY (`id`),</p>
<p>UNIQUE KEY `uk_username` (`username`),</p>
<p>KEY `ix_status` (`status`)</p>
<p>) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;</p>
<p>-- 帖子表：列表页依赖 (community_id, status, created_at) 组合索引</p>
<p>CREATE TABLE `post` (</p>
<p>`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,</p>
<p>`community_id` BIGINT UNSIGNED NOT NULL,</p>
<p>`section_id` BIGINT UNSIGNED NOT NULL,</p>
<p>`author_id` BIGINT UNSIGNED NOT NULL,</p>
<p>`title` VARCHAR(100) NOT NULL DEFAULT '',</p>
<p>`body` MEDIUMTEXT DEFAULT NULL COMMENT '正文可空，但至少需有一个附件',</p>
<p>`post_type` VARCHAR(16) NOT NULL DEFAULT 'NORMAL',</p>
<p>`status` TINYINT NOT NULL DEFAULT 1 COMMENT '1待审 2已发布 3隐藏 4删除',</p>
<p>`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,</p>
<p>`updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,</p>
<p>PRIMARY KEY (`id`),</p>
<p>KEY `ix_list` (`community_id`, `status`, `created_at`),</p>
<p>KEY `ix_section` (`section_id`, `status`),</p>
<p>KEY `ix_author` (`author_id`, `created_at`)</p>
<p>) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;</p>
<p>-- 成员关系：联合唯一约束杜绝重复加入</p>
<p>CREATE TABLE `community_member` (</p>
<p>`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,</p>
<p>`community_id` BIGINT UNSIGNED NOT NULL,</p>
<p>`user_id` BIGINT UNSIGNED NOT NULL,</p>
<p>`role` VARCHAR(16) NOT NULL DEFAULT 'MEMBER',</p>
<p>`status` VARCHAR(16) NOT NULL DEFAULT 'PENDING',</p>
<p>`joined_at` DATETIME DEFAULT NULL,</p>
<p>PRIMARY KEY (`id`),</p>
<p>UNIQUE KEY `uk_member` (`community_id`, `user_id`),</p>
<p>KEY `ix_user` (`user_id`)</p>
<p>) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;</p></td>
</tr>
</tbody>
</table>

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<tbody>
<tr>
<td><p>-- 评论正文与附件分离：一条评论可同时包含说明文字和多张图片</p>
<p>CREATE TABLE `comment` (</p>
<p>`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,</p>
<p>`post_id` BIGINT UNSIGNED NOT NULL,</p>
<p>`author_id` BIGINT UNSIGNED NOT NULL,</p>
<p>`parent_id` BIGINT UNSIGNED DEFAULT NULL,</p>
<p>`body` MEDIUMTEXT DEFAULT NULL COMMENT '正文可空，但至少需有一个附件',</p>
<p>`status` TINYINT NOT NULL DEFAULT 1 COMMENT '1正常 2隐藏 3删除',</p>
<p>`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,</p>
<p>`updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,</p>
<p>PRIMARY KEY (`id`),</p>
<p>KEY `ix_post_time` (`post_id`, `status`, `created_at`),</p>
<p>KEY `ix_parent` (`parent_id`)</p>
<p>) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;</p>
<p>CREATE TABLE `comment_attachment` (</p>
<p>`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,</p>
<p>`comment_id` BIGINT UNSIGNED NOT NULL,</p>
<p>`file_id` BIGINT UNSIGNED NOT NULL,</p>
<p>`attachment_type` VARCHAR(16) NOT NULL COMMENT 'IMAGE/VOICE/DOODLE/AUDIO/DRIVE_REF',</p>
<p>`display_order` INT NOT NULL DEFAULT 0,</p>
<p>`alt_text` VARCHAR(255) DEFAULT NULL,</p>
<p>PRIMARY KEY (`id`),</p>
<p>KEY `ix_comment_order` (`comment_id`, `display_order`),</p>
<p>KEY `ix_file` (`file_id`)</p>
<p>) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;</p>
<p>-- AI 原始结果与最终处置分开，管理员复核不能覆盖模型调用记录</p>
<p>CREATE TABLE `ai_review_result` (</p>
<p>`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,</p>
<p>`target_type` VARCHAR(32) NOT NULL,</p>
<p>`target_id` BIGINT UNSIGNED NOT NULL,</p>
<p>`risk_level` VARCHAR(8) NOT NULL COMMENT 'HIGH/MEDIUM/LOW',</p>
<p>`labels_json` JSON DEFAULT NULL,</p>
<p>`recommendation` VARCHAR(32) DEFAULT NULL,</p>
<p>`rationale` TEXT DEFAULT NULL,</p>
<p>`provider` VARCHAR(64) DEFAULT NULL,</p>
<p>`model_name` VARCHAR(96) DEFAULT NULL,</p>
<p>`latency_ms` INT DEFAULT NULL,</p>
<p>`status` VARCHAR(24) NOT NULL,</p>
<p>`fallback_reason` VARCHAR(255) DEFAULT NULL,</p>
<p>`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,</p>
<p>PRIMARY KEY (`id`),</p>
<p>KEY `ix_target_time` (`target_type`, `target_id`, `created_at`)</p>
<p>) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;</p>
<p>CREATE TABLE `moderation_record` (</p>
<p>`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,</p>
<p>`target_type` VARCHAR(32) NOT NULL,</p>
<p>`target_id` BIGINT UNSIGNED NOT NULL,</p>
<p>`source` VARCHAR(16) NOT NULL COMMENT 'AI/RULE/MANUAL',</p>
<p>`result` VARCHAR(16) NOT NULL COMMENT 'PASS/PENDING/HIDE/DELETE',</p>
<p>`ai_review_result_id` BIGINT UNSIGNED DEFAULT NULL,</p>
<p>`reason` VARCHAR(255) DEFAULT NULL,</p>
<p>`reviewer_id` BIGINT UNSIGNED DEFAULT NULL,</p>
<p>`reviewed_at` DATETIME DEFAULT NULL,</p>
<p>`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,</p>
<p>PRIMARY KEY (`id`),</p>
<p>KEY `ix_target_time` (`target_type`, `target_id`, `created_at`),</p>
<p>KEY `ix_ai_review` (`ai_review_result_id`)</p>
<p>) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;</p></td>
</tr>
</tbody>
</table>

>

## 5.2 数据设计约束

> **表 5-2 数据设计约束**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **约束** | **要求** | **落地方式** | **原因** |
| 用户名唯一 | 全局唯一，大小写敏感策略需先定 | 唯一索引 + 应用层预检 | 并发注册时只有数据库能兜底 |
| 成员唯一 | 同一用户在同一社区只有一条记录 | UQ(community_id, user_id) | 防止重复加入导致权限判断二义 |
| 社区数据隔离 | 所有社区级数据必须可追溯到 community_id | 外键或冗余字段 + 服务层强制过滤 | 避免跨社区越权读写 |
| 删除策略 | 业务删除一律软删除 | status 字段 + 维护任务物理清理 | 保留审计与申诉依据 |
| 文件与数据分离 | 文件实体不进数据库 | storage_key 指向存储层 | 避免大字段拖垮数据库 |
| 正文与附件组合 | 帖子、评论和消息至少有一个可展示正文或附件；附件不得写成正文中的文件路径 | body 可空 + 附件关联表 + 服务层事务校验 | 支持文字与多附件任意组合，并避免媒体类型互斥 |
| 审核可追溯 | AI 原始结果与人工处置都必须保留 | ai_review_result 追加写 + moderation_record 追加写 | 支持模型复核、申诉和误判分析 |
| 卡片版本不可变 | 已发布卡片版本不得被原地覆盖 | community_page_version 只追加；回滚创建新版本 | 保证线上页面可回滚与审计 |
| 自定义字段 | 不允许任意类型 | data_type 白名单 + 值表单独存储 | 防止破坏核心表结构 |
| 密码存储 | 只存哈希，不可逆 | BCrypt + 每用户独立盐 | 数据库泄露时不暴露明文 |

>

# 6 接口设计

> 接口采用 REST 风格，传输 JSON，除注册与登录外均需在请求头携带 Authorization: Bearer \<token\>。所有接口返回统一结构，便于前端统一拦截与提示。

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<tbody>
<tr>
<td><p>HTTP/1.1 200 OK</p>
<p>Content-Type: application/json; charset=utf-8</p>
<p>{</p>
<p>"code": 0, // 0 表示成功；非 0 为业务错误码</p>
<p>"message": "success", // 面向用户的可读信息</p>
<p>"data": { }, // 业务数据，失败时为 null</p>
<p>"requestId": "b7f1c9d2" // 请求追踪标识，与日志对应</p>
<p>}</p></td>
</tr>
</tbody>
</table>

>
> 分页接口统一使用 page 与 pageSize 参数，返回结构为 { items, total, page, pageSize }。page 从 1 开始，pageSize 默认 20、上限 100，超出上限按 100 处理，防止被用作全表拉取。

## 6.1 认证与用户接口

> **表 6-1 认证与用户接口**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **方法** | **路径** | **用途** | **主要参数 / 权限** |
| POST | /api/auth/register | 注册账号 | username、password、displayName；公开 |
| POST | /api/auth/login | 登录并获取令牌 | username、password；公开 |
| POST | /api/auth/logout | 注销当前会话 | 令牌；已登录 |
| GET | /api/auth/me | 获取当前用户 | 令牌；已登录 |
| PATCH | /api/users/me | 修改个人资料 | displayName、avatarUrl；本人 |
| PATCH | /api/users/me/password | 修改密码 | oldPassword、newPassword；本人 |

## 6.2 社区、分区与成员接口

> **表 6-2 社区与成员接口**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **方法** | **路径** | **用途** | **权限说明** |
| GET | /api/communities | 浏览 / 搜索社区 | 公开 |
| POST | /api/communities | 创建社区 | 已登录（是否限制每人数量待定） |
| GET | /api/communities/{id} | 社区详情 | 公开 |
| PATCH | /api/communities/{id} | 修改社区资料与设置 | 社区管理员 |
| GET | /api/communities/{id}/sections | 分区列表 | 公开 |
| POST | /api/communities/{id}/sections | 创建分区 | 社区管理员 |
| PATCH | /api/sections/{id} | 修改分区与发帖规则 | 社区管理员 |
| POST | /api/communities/{id}/join | 申请加入 | 已登录 |
| GET | /api/communities/{id}/members | 成员列表 | 公开或按社区隐私设置 |
| POST | /api/communities/{id}/join-requests/{rid}/review | 审批加入申请 | 该社区管理员 |

## 6.3 帖子、互动与文件接口

> **表 6-3 帖子、互动与文件接口**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **方法** | **路径** | **用途** | **权限说明** |
| GET | /api/posts | 帖子列表与检索 | 公开；参数 keyword、tags、from、to、sectionId |
| POST | /api/posts | 发布帖子 | 登录且满足社区与分区规则 |
| GET | /api/posts/{id} | 帖子详情 | 公开 |
| PATCH | /api/posts/{id} | 修改帖子 | 作者本人或有权限管理员 |
| DELETE | /api/posts/{id} | 删除帖子 | 作者本人或有权限管理员 |
| POST | /api/posts/{id}/comments | 发表评论（正文与附件组合） | 已登录且满足互动规则；body 与 fileIds 至少一个非空 |
| PATCH | /api/comments/{id} | 修改评论正文与附件 | 作者本人；帖子可见且未锁定 |
| DELETE | /api/comments/{id} | 删除评论 | 作者本人或有权限管理员 |
| POST | /api/posts/{id}/rating | 提交评分 | 已登录；同一用户仅一条有效评分 |
| POST | /api/files | 上传文件 | 已登录且满足社区配额与类型白名单 |
| GET | /api/files/{id}/download | 下载文件 | 同社区成员或已授权 |
| GET | /api/files | 云盘文件列表 | 社区成员 |

>
> 评论请求统一使用正文与附件数组，服务端按顺序建立 comment_attachment 关联。例如一条“说明文字 + 两张现场图片”的评论可提交：

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<tbody>
<tr>
<td><p>POST /api/posts/1001/comments</p>
<p>{</p>
<p>"parentId": null,</p>
<p>"body": "这是现场的一些图片，给大家看看",</p>
<p>"fileIds": ["file_101", "file_102"]</p>
<p>}</p>
<p>服务端校验：body 非空或 fileIds 非空；所有 fileId 均属于当前社区且状态为 READY；</p>
<p>插入 comment 与 comment_attachment 在同一事务内完成；返回按 displayOrder 排序的附件。</p></td>
</tr>
</tbody>
</table>

## 6.4 管理、审核与扩展能力接口

> **表 6-4 管理与扩展能力接口**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **方法** | **路径** | **用途** | **权限说明** |
| GET | /api/moderation | 查询待审队列与 AI 结果 | 管理员，按作用域过滤 |
| POST | /api/moderation/{id}/review | 提交审核结论 | 管理员，按作用域校验 |
| GET | /api/moderation/{targetId}/ai-reviews | 查看模型调用记录 | 管理员，按作用域校验 |
| PUT | /api/communities/{id}/moderation | 配置风险分流与降级策略 | 社区管理员 |
| GET / POST | /api/sensitive-words | 查询 / 维护敏感词库 | 社区管理员 |
| GET | /api/communities/{id}/pages/{pageKey} | 查看当前已发布卡片页面 | 公开 |
| POST | /api/communities/{id}/pages/{pageKey}/drafts | 自然语言生成页面草稿 | 社区管理员 |
| PATCH | /api/community-pages/{pageId}/drafts/{versionId} | 修改卡片 Schema | 社区管理员 |
| POST | /api/community-pages/{pageId}/preview | 预览卡片页面 | 社区管理员 |
| POST | /api/community-pages/{pageId}/publish | 发布卡片页面版本 | 社区管理员 |
| POST | /api/community-pages/{pageId}/rollback | 回滚到历史版本 | 社区管理员 |
| GET / POST | /api/communities/{id}/hooks | 查询 / 创建事件回调 | 社区管理员 |
| POST | /api/hooks/{id}/validate | 校验脚本 | 社区管理员 |
| POST | /api/hooks/{id}/test | 用样例事件试运行 | 社区管理员 |
| GET / POST | /api/communities/{id}/custom-fields | 自定义字段管理 | 社区管理员 |
| GET / POST | /api/communities/{id}/leaderboards | 排行榜配置与查询 | 成员可读、管理员可写 |
| GET / POST | /api/communities/{id}/channels | 频道管理 | 成员可读、管理员可写 |
| WS | /ws/communities/{id}/channels/{channelId} | 频道实时消息 | 有权限进入频道的用户 |
| GET | /api/admin/users | 平台用户查询 | 平台管理员 |
| DELETE | /api/admin/users/{id} | 停用 / 删除用户 | 平台管理员 |
| GET | /api/admin/statistics | 平台与社区统计 | 平台管理员 / 社区管理员 |

>
> 卡片生成接口只返回草稿，不允许请求体直接发布。草稿采用受控 Schema，例如“帖子和热榜两列展示”会被转换为组件、数据绑定和只读动作，而不是任意 TSX/CSS：

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<tbody>
<tr>
<td><p>POST /api/communities/12/pages/home/drafts</p>
<p>{</p>
<p>"prompt": "首页改成两列卡片，左边帖子瀑布流，右边社区热榜",</p>
<p>"baseVersionId": 8</p>
<p>}</p>
<p>{</p>
<p>"versionId": 9,</p>
<p>"status": "DRAFT",</p>
<p>"schema": {</p>
<p>"page": "home",</p>
<p>"layout": {"type": "grid", "columns": 2},</p>
<p>"components": [</p>
<p>{"type": "post-feed", "dataSource": "community.posts",</p>
<p>"props": {"layout": "waterfall"}},</p>
<p>{"type": "leaderboard", "dataSource": "community.leaderboard",</p>
<p>"props": {"limit": 10}}</p>
<p>]</p>
<p>},</p>
<p>"model": {"provider": "...", "name": "...", "version": "..."}</p>
<p>}</p></td>
</tr>
</tbody>
</table>

## 6.5 错误码约定

> **表 6-5 错误码约定**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **错误码** | **HTTP 状态** | **含义** | **前端处理建议** |
| 0 | 200 | 成功 | 正常处理 data |
| 1001 | 400 | 参数校验失败 | 定位到具体字段并提示 |
| 1002 | 401 | 未登录或令牌过期 | 清除本地令牌并跳转登录 |
| 1003 | 403 | 已登录但无权限 | 提示无权限，不跳转 |
| 1004 | 404 | 资源不存在或不可见 | 统一提示“内容不存在或已删除” |
| 2001 | 409 | 用户名已被占用 | 提示更换用户名 |
| 2002 | 403 | 账号被禁用 | 展示禁用说明与申诉入口 |
| 3001 | 403 | 无该分区发帖权限 | 提示所需条件 |
| 3002 | 413 | 文件超出大小限制 | 提示上限并建议压缩 |
| 4001 | 429 | 操作过于频繁 | 提示稍后重试并禁用按钮 |
| 5001 | 503 | 审核模型暂不可用 | 系统已降级为敏感词检查时继续流程；否则提示稍后重试 |
| 6001 | 422 | 卡片 Schema 校验失败 | 定位到组件、属性、数据源或动作错误 |

>

# 7 非功能设计与质量要求

> **表 7-1 非功能需求与设计手段**

|  |  |  |
|:--:|:--:|:--:|
| **类别** | **要求** | **设计手段** |
| 安全 | 密码不可逆存储；所有写操作服务端鉴权；防止越权与注入；上传文件校验类型与大小；回调脚本沙箱隔离 | BCrypt、JWT + 会话吊销、统一 Guard、参数化查询、MIME 白名单、沙箱 + 白名单操作 |
| 性能 | 帖子列表响应时间在课程演示数据量下不超过 500 ms；大文件不阻塞主线程 | 列表分页 + 组合索引；文件流式处理；统计走预聚合表 |
| 可用性 | AI 服务不可用时，浏览与发帖仍可用；单模块异常不导致整体崩溃 | 审核策略降级为规则；异常边界统一处理；关键路径不依赖外部服务 |
| 一致性 | 发帖涉及主表、附件、标签多表写入，不得出现半成品数据 | 同一事务内写入；失败回滚；异步动作在事务提交后触发 |
| 可维护性 | 新增一种帖子类型不改发布主流程；新增存储方式不改业务代码 | PostTypeRegistry 注册表、StorageAdapter 适配器、统一异常与日志 |
| 可测试性 | 认证、权限、发帖规则、成员审核、回调执行需有单元测试覆盖 | 业务逻辑与控制器解耦；依赖注入便于打桩 |
| 兼容性 | 支持最新版 Chrome、Edge、Safari；用户端适配手机与桌面浏览器，管理端优先适配桌面宽度 | Taro H5 响应式布局；上传与视频播放使用浏览器兼容方案；按 375px、768px、1440px 三档进行页面验证 |
| 可部署性 | 一条命令拉起完整环境，便于课堂演示复现 | Docker Compose + 环境变量样例 + 初始化脚本 |

## 7.1 安全设计要点

> 安全部分集中说明五类风险与对策。身份认证：密码使用 BCrypt（cost ≥ 10）哈希，同一账号连续失败 5 次锁定 15 分钟，登录成功清零；JWT 有效期 2 小时，刷新与吊销通过 auth_session 表实现。授权：采用“角色 + 作用域”模型，每个写接口在进入业务前完成作用域校验，越权尝试记录审计。输入与上传：参数使用 ORM 参数化查询，前端提交的富文本经白名单过滤；上传文件校验 MIME、扩展名、文件头与实际大小，存储目录禁止执行。AI 与卡片生成：模型输出视为不可信输入，审核结果只通过结构化字段进入策略层，卡片 Schema 必须经过组件与动作白名单校验，默认不允许 CSS、DOM 或 JavaScript 注入。脚本执行：如 3.5 节所述，静态校验 + 沙箱 + 超时 + 白名单操作，异常一律视为不阻断。

## 7.2 待确认事项

> 以下问题不影响本文档的结构，但会影响实现细节，需在相关功能进入详细设计前由产品与开发共同确认，确认后同步更新本文件与测试用例。
>
> **表 7-2 待确认事项清单**

|  |  |  |
|:--:|:--:|:--:|
| **编号** | **待确认问题** | **影响范围** |
| Q1 | 用户名允许字符与长度、是否大小写敏感；密码复杂度与找回方式 | 认证、注册流程 |
| Q2 | 社区创建权限（人人可建 / 需审批）、社区可否转让 | 社区模块 |
| Q3 | 帖子编辑时限、评论层级上限、评分是否允许修改 | 帖子与互动 |
| Q4 | 云盘配额、单文件上限、被引用文件删除时的处理策略 | 云盘与文件 |
| Q5 | 频道消息保留期限、语音频道实现方式（WebRTC 或录制上传） | 频道模块 |
| Q6 | AI 风险等级与内容标签集合；中等风险默认策略；人工复核抽样比例 | 审核模块 |
| Q7 | 事件回调的事件清单、可阻断类型及其返回值语义 | 社区应用与自定义 |
| Q8 | 社区卡片首批组件、数据源、动作白名单及移动端适配范围 | 社区应用与自定义 |
| Q9 | 自定义字段支持的数据类型上限、排行榜统计周期 | 社区应用与自定义 |
| Q10 | 课堂验收所需浏览器最低版本与演示设备分辨率 | 前端与部署 |

## 7.3 后续演进

> 若课程结束后继续演进，建议按以下顺序推进：第一步补齐自动化测试与 CI，把“能跑”变成“改动后仍能跑”；第二步把统计与回调从主进程剥离为独立任务进程；第三步引入 Redis 承担会话与热点缓存；第四步按模块边界拆分服务，优先级为频道服务（长连接特性差异最大）、文件服务（I/O 密集），其余模块继续留在单体中。
>

# 附录 A 文档与代码结构映射

> 本附录约定代码目录与本文档章节的对应关系，便于评审时循文档查代码。若实际实现采用其他技术栈，目录名可调整，但模块边界应与第 2.5 节保持一致。
>
> **表 A-1 文档章节与代码目录映射**

|  |  |  |  |
|:--:|:--:|:--:|:--:|
| **文档章节** | **建议代码目录** | **主要文件** | **说明** |
| 2.4 架构入口 | apps/web/src/app.tsx、config/ | app.config.ts、routes.ts、request.ts | React + Taro H5 应用入口与路由 |
| 2.5 用户端表现层 | apps/web/src/pages | login、feed、post-detail、post-editor、profile | 用户端页面路由 |
| 2.5 管理端表现层 | apps/web/src/pages/admin | dashboard、users、contents、moderation | 管理端页面路由与权限守卫 |
| 2.5 前端共享能力 | apps/web/src/components、services、store、types | uploader、video-player、auth-store、api-types | 共享组件、请求与类型 |
| 2.5 认证与用户 | server/src/modules/auth、modules/user | auth.controller.ts、auth.service.ts、user.repository.ts | 登录、注册、资料 |
| 2.5 社区与成员 | modules/community | community.service.ts、membership.repository.ts | 社区与成员关系 |
| 2.5 分区 | modules/section | section.service.ts | 分区与发帖规则 |
| 2.5 帖子与媒体 | modules/post | post.controller.ts、post.service.ts、post-type.registry.ts | 发帖主流程 |
| 2.5 互动组件 | modules/interaction | comment、rating、poll 等子目录 | 评论与特殊帖子 |
| 2.5 云盘与文件 | modules/file | storage.adapter.ts、file.service.ts | 存储适配与下载鉴权 |
| 2.5 频道 | modules/channel | channel.gateway.ts | WebSocket 网关 |
| 2.5 管理与审核 | modules/moderation | moderation.strategy.ts、ai-review.service.ts、sensitive-word.filter.ts | AI 审核、降级策略与敏感词 |
| 2.5 社区应用与自定义 | modules/customization、apps/web/src/cards | page-version.service.ts、card-schema.validator.ts、card-renderer.tsx、hook.sandbox.ts、leaderboard.job.ts | 卡片页面、回调与排行榜 |
| 2.5 通知与统计 | modules/notification、modules/statistics | notification.service.ts、statistics.job.ts | 通知与统计 |
| 第 6 章 接口 | server/src/common | response.interceptor.ts、error-code.ts | 统一响应与错误码 |
| 第 5 章 数据库 | server/prisma | schema.prisma、migrations/ | 模型与迁移 |
| 第 4 章 部署 | deploy | docker-compose.yml、nginx.conf、.env.example | 部署脚本 |

>
> 使用说明：本文档为设计文档，代码实现与本文档不一致时，应以“先改文档、再改代码”或“改代码同时回写文档”的方式保持同步，避免答辩时文档与系统对不上。
