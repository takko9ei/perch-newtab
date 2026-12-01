# perch-newtab

`perch-newtab` 是面向个人网站导航的极简 Chrome 新标签页扩展。P0 提供可加载的新标签页、工具栏弹窗和后台入口占位。

## 开发

推荐使用 Node.js 24 LTS 和 npm。在仓库根目录运行以下命令。

```sh
npm ci
npm run dev
```

按 Vite 输出的本地地址打开 `/newtab.html` 或 `/popup.html` 即可预览页面。扩展入口和 service worker 通过下方的构建安装流程验证。

## 检查与构建

```sh
npm run lint
npm run typecheck
npm run test
npm run build
```

`npm run lint` 同时检查 ESLint 规则和 Prettier 格式。`npm run format` 可写入格式修正。`npm run build` 生成 `dist/`，其中包含 manifest、两个页面、后台模块和图标。`dist/` 已加入 `.gitignore`，从源码按需生成。

## 开发者模式安装

1. 执行 `npm run build`。
2. 在 Chrome 打开 `chrome://extensions/`，启用右上角的「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择仓库的 `dist/` 目录。
4. 打开新标签页，确认显示扩展占位页。从工具栏的扩展菜单选择 `perch-newtab`，可打开占位弹窗。

重新构建后，在扩展管理页点击该扩展的重新加载按钮，再重新打开页面或弹窗。

技术决策与数据计划见 [架构文档](ARCHITECTURE.md)。视觉约定见 [设计令牌与视觉规范](docs/design-tokens.md)。
