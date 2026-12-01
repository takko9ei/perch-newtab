# perch-newtab 架构

## 技术选型

扩展使用 Chrome Manifest V3。Vite 将 `newtab.html`、`popup.html` 和 TypeScript service worker 构建到 `dist/`，同时复制 `public/` 内的 manifest 和 PNG 图标。两个页面加载本地样式，service worker 使用 ES 模块和固定文件名 `service-worker.js` 供 manifest 引用。

选择原生 TypeScript、语义化 HTML 和 CSS。当前的静态页面，以及后续以链接、分组列表和表单为主的界面，都可以用标准 DOM 接口表达。扩展没有运行时 npm 依赖。后续如果跨页面组件复用和交互状态的复杂度显著上升，再评估 Preact，业务规则仍维持为独立的 TypeScript 模块。

`package-lock.json` 锁定构建工具与传递依赖。ESLint 和 Prettier 检查代码与格式，`tsc --noEmit` 做严格类型检查，Vitest 运行清单冒烟测试。P1 补充数据层单测，覆盖校验、迁移和并发修改。主要流程随功能交付在真实 Chromium 中集成验证，可使用 Playwright 或等价方式。

## 文件与分层

```text
.
├── newtab.html                    # 新标签页 HTML 入口
├── popup.html                     # 工具栏弹窗 HTML 入口
├── public/
│   ├── manifest.json              # MV3 清单
│   └── icons/                     # 扩展本身的 PNG 占位图标
├── src/
│   ├── ui/shared/                 # 公共设计令牌、占位页样式
│   └── chrome/service-worker.ts   # 后台入口
├── tests/manifest.test.ts         # manifest 冒烟测试
├── docs/design-tokens.md          # 视觉与布局规范
├── vite.config.ts                 # 多入口打包配置
└── dist/                          # 构建生成的安装目录
```

| 层              | 目录                    | 职责                                                                                                                           |
| --------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| UI              | `src/ui/`               | 接收收藏数据和布局偏好，渲染新标签页和弹窗，把操作转换为业务命令。布局计算与渲染组件消费独立的布局偏好，样式使用共享设计令牌。 |
| 业务逻辑        | 后续新增 `src/domain/`  | 维护 store、数据模型、命令、校验规则和导入导出。以纯 TypeScript 处理数据转换，通过接口接入存储。                               |
| 数据存储        | 后续新增 `src/storage/` | 管理快照读写、迁移调度、写入队列和变更订阅，调用底层存储接口。                                                                 |
| Chrome API 适配 | `src/chrome/`           | 封装 `chrome.storage.local`、`storage.onChanged`、运行时消息及后续扩展 API。worker 在此装配事件监听和命令处理。                |

## 数据模型与迁移

首个持久化 schema 采用 `schemaVersion: 1`，独立于扩展的发布版本。P1 起在 `chrome.storage.local` 的 `perchState` 键下保存一个业务快照，以一次写入更新相关集合。P0 尚未创建持久化数据。

| 快照字段        | 约定                                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schemaVersion` | 快照结构版本。                                                                                                                                                           |
| `revision`      | 单调递增的整数，用于识别标签页收到的新旧快照。                                                                                                                           |
| `categories`    | `{ id, name }` 的有序数组。分类按数组顺序呈现。                                                                                                                          |
| `bookmarks`     | `{ id, title, url, categoryId }` 的有序数组。同一分类内的顺序取该分类在数组中的相对顺序。`categoryId: null` 表示未分类。删除分类时，在同一次提交中将所属收藏移入未分类。 |
| `layout`        | 独立的用户偏好对象，随 JSON 备份导入导出。字段包含 `displayMode`、`iconSize`、`titleSize`、`showUrl`、`columns`、`density`、`maxWidth` 与 `groupLayout`。                |

收藏和分类使用稳定 ID，校验时检查 ID 唯一性及分类引用。图标记录随 P3 引入，可用显式的来源类型区分站点图标与自定义资产，自定义图标受类型和大小限制，favicon 缓存可由浏览器重新生成。后续阶段变更持久化结构时遵循以下迁移规则。

1. 仅在存储键不存在时创建默认快照。读到已有数据先检查其 schema 版本并按该版本校验。
2. 用可独立测试的 `migrateVnToVnPlus1` 函数按版本号逐级转换。尽可能保留 ID、顺序、分类关系和已有偏好，为新增字段填入该版本定义的默认值。
3. 迁移在内存中完成，最终快照通过校验后才提交。读到损坏数据、未知的更高版本，或迁移失败时，保留原快照并向 UI 返回可识别的错误。迁移写入与日常命令共用写入队列。

## 持久化与并发

service worker 作为业务快照的唯一写入者。新标签页和弹窗只发送带目标 ID 的增量命令，由同一个队列接收。每个写入从最新持久化快照开始，依次读取、应用命令、校验和提交，在写入成功后才确认操作。写入失败时返回错误并继续处理队列中的后续命令。worker 重启后从持久化快照恢复，队列仅管理当前 worker 生命周期内的工作。对已被其他标签页删除的目标返回冲突，避免旧页面覆盖新数据。

各页面通过适配层订阅 `chrome.storage.onChanged`，按 `revision` 应用较新的快照。页面启动时先订阅再读取，以消除启动读写竞争。UI 层只保留读模型和当前交互状态。

## 权限与数据边界

P0 的 manifest 只声明扩展入口，API 权限随功能加入。V1 的权限上限如下。

| 权限           | 阶段 | 用途                                            |
| -------------- | ---- | ----------------------------------------------- |
| `storage`      | P1   | `chrome.storage.local` 持久化和跨页面变更通知。 |
| `contextMenus` | P2   | 添加右键快速收藏入口。                          |
| `activeTab`    | P2   | 用户打开工具栏弹窗后读取当前页标题和 URL。      |
| `favicon`      | P3   | 通过 MV3 `_favicon` 在扩展内部获取站点图标。    |

V1 无 `host_permissions`、`tabs` 权限或 content script。扩展代码随安装包提供，遵循 MV3 扩展页 CSP，禁止远程代码和 `eval`。收藏 URL 统一通过协议白名单，仅接受 `http:` 和 `https:`。导入 JSON 和书签 HTML 先完整解析、校验和消毒，再提交业务命令。书签 HTML 不插入页面，自定义图标须验证实际内容的类型与大小。数据保存在本地，无账户、远程同步或数据收集。

布局与视觉规则见 [设计令牌与视觉规范](docs/design-tokens.md)。
