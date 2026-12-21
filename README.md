# minhyuin.github.io

Mingyuan Yu 的个人主页——手写的静态站点，没有框架和构建步骤，托管在 GitHub Pages 上。

## 本地预览

在仓库根目录运行：

```sh
./scripts/preview.sh
```

脚本会从仓库根目录启动 `python3 -m http.server`，默认地址是 <http://localhost:4173/>。按 `Ctrl-C` 停止。

临时换端口可以用环境变量或参数：

```sh
PORT=8080 ./scripts/preview.sh
./scripts/preview.sh 8080
```

## 改动流程

1. 在本地分支上改，不直接改 `main`，也不直接 push 到 `origin/main`。
2. 本地预览确认效果，例如 <http://localhost:4173/#projects>。
3. 等老大确认后，再提交 / 推送（push 前先征得同意）。

页面是单页哈希路由，三个面板对应：`#index`（首页）、`#information`（关于）、`#projects`（项目）；未知哈希（包括旧的 `#skills`、`#contact`）会回退到 `#index`。滚轮在面板边界可在三个面板间切换（到首尾停住），长内容会先正常滚动。页脚是页面底部的窄条，不属于路由。

## 多语言

页头有 `中文 / EN` 语言切换（默认 `zh-CN`，可切到 `en-US`），选择会保存在 `localStorage` 的 `myuin-lang` 键里。中文原文直接写在 `index.html` 中，英文翻译在 `assets/i18n.js` 的词典里，通过 `data-i18n` 等属性替换；无 JS 时默认显示完整中文页面。
