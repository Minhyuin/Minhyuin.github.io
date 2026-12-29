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

页面是单页哈希路由，三个面板对应：`#index`（首页）、`#information`（关于）、`#projects`（项目）；未知哈希（包括旧的 `#skills`、`#contact`）会回退到 `#index`。滚轮在面板边界可在三个面板间切换（到首尾停住），长内容会先正常滚动。切换途中上下滚动是锁住的（`html.is-held`），旧面板停在原处淡出，触控板剩下的惯性不会带着新面板跑；窗口不太矮时（约 725px 以上），首页和「关于」都正好一屏。页脚是页面底部的窄条，不属于路由。

每个项目有独立页面，放在 `projects/<name>.html`（共用 `assets/site.css` + `assets/project.css`，脚本为 `assets/project.js`，页面专属英文词条放 `assets/projects/<name>/i18n.js`，经 `window.MYUIN_EN_EXTRA` 并入 `assets/i18n.js`）。`#projects` 面板是总览：主推项目卡片（依次为 Leggy、PinyCore、Shrimp Infantry、PinyWheellegged）+ 「更多仓库」。从项目页返回（页面上的链接或浏览器后退键）会停在点进去时的那张卡片，刷新或从别处进来则从顶部开始。PinyWheellegged 页的模型数据 `assets/projects/pinywheellegged/model.js` 由 `tools/extract-pinywheellegged-geometry.py` 从 URDF 求解闭链几何得到（需要本地的 URDF 源文件，生成结果已提交）。页面里的三维模型是自研的小型 WebGL 渲染器 `assets/model3d.js`（无第三方库、无 CDN，和 Shrimp 页共用；每台机器人的部件、关节运动和标注点写在各自的 `assets/projects/<名称>/robot.js`），几何是机器人 CAD（wheelleg_v3 的 URDF / STL）简化后的真实网格：`tools/prepare-pinywheellegged-meshes.py` 把原始 STL（共约 80 MB）用 meshoptimizer 二次误差边折叠抽稀、拆分并打包成 `assets/projects/pinywheellegged/robot-meshes.bin`（约 3.1 MB，约 35 万三角形，滚动到模型附近时才加载），同时包含 URDF 关节树和 15 组已解出的闭链关节角；来源与再生成方法见 `assets/projects/pinywheellegged/SOURCES.md`。WebGL 不可用、网格加载失败或脚本被拦截时自动退回静态 SVG 侧视图；腿部详情里的闭链 / 等效结构示意图是内联 SVG。页末的「参考与致谢」列出这台机器人参考的开源工作，出处见同一份 `SOURCES.md`。PinyCore 页（`projects/pinycore.html`）刻意换了布局：上面一张卡通风格的全宽架构图（纯 HTML/CSS，Topic → FreeRTOS 的箭头由 `assets/projects/pinycore/arch.js` 按实际位置画），下面是固定高度的说明区，最后是两块主控的应用示例；卡通字体用全站共用的自托管 Comic Neue（见下方「字体」）。首页上它的卡片排第二张，文字在左、右侧缩略图是内联 SVG，和另外三张机器人卡的「图左文右」互为镜像。内容来源见 `assets/projects/pinycore/SOURCES.md`。Shrimp Infantry 页（`projects/shrimp.html`）以照片为主，下面一张「应用层叠在 PinyCore 上」的结构图，复用 `assets/projects/pinycore/arch.css` 的样式，自己的部分在 `assets/projects/shrimp/shrimp.css`；照片下面是可交互的三维模型，网格由 `tools/prepare-shrimp-meshes.py` 从约 500 MB 的 URDF / STL 减面打包成 `robot-meshes.bin`（约 3.1 MB，四个轮子共用一份），和轮腿页的打包脚本共用 `tools/mesh_pack.py`。照片的裁切、遮盖、电机位置和文案依据见 `assets/projects/shrimp/SOURCES.md`。Leggy 页（`projects/leggy.html`）以实拍短片为主，分跳跃、地形、姿态、平衡与恢复四组，短片的样式和播放逻辑复用 `assets/projects/pinywheellegged/media.css` 与 `media.js`，自己的部分在 `assets/projects/leggy/leggy.css`；素材来源、裁切与文案依据见 `assets/projects/leggy/SOURCES.md`。

## 多语言

页头有 `中文 / EN` 语言切换。默认 `en-US`：没有保存过选择的访客一律看英文版（不看浏览器语言）；切到 `zh-CN` 后选择保存在 `localStorage` 的 `myuin-lang` 键里，各页面共用，之后一直按保存的语言显示。

- 正文的中文原文直接写在 HTML 中，英文翻译在 `assets/i18n.js` 的词典里（项目页的词条在 `assets/projects/<name>/i18n.js`，经 `window.MYUIN_EN_EXTRA` 并入），通过 `data-i18n` 等属性替换。
- `<html lang>`、`<title>`、meta 描述和 Open Graph 标签的 HTML 原文是英文（给搜索引擎和链接预览看），它们的中文在 `assets/i18n.js` 的 `ZH` 词典里（项目页经 `window.MYUIN_ZH_EXTRA` 并入）。`<body lang="zh-CN">` 标明正文原文是中文，有 JS 时由 `assets/i18n.js` 去掉。
- 防闪烁：每页 `<head>` 里的内联脚本按保存的语言（默认英文）设好 `<html lang>`，并给 `<html>` 加 `.i18n-pending`，此时正文不绘制（`site.css`）；`assets/i18n.js` 换好字后移除它，所以首屏不会先闪出另一种语言。`i18n.js` 2 秒内没能执行时，内联脚本兜底移除 `.i18n-pending`，显示中文原文。
- 无 JS 时正文显示中文原文，标题和 meta 是英文，没有语言切换。

## 像素星空

首页、「关于」和「项目」总览的背景各有一片像素风格的星星，具体的项目页没有（`assets/pixel-stars.js` + `assets/pixel-stars.css`，只监听 `<html data-route>`、时间线的展开状态和机器人贴纸排好的时机，不改 `site.js`）。

- **首页**呼应箴言「循此苦旅，以达星辰」：一条星尘带从左下升到右上，箴言旁边挂着最亮的一颗，名字上方是北斗七星（按真实赤经赤纬投影，入场时由一个光点沿连线点亮），偶尔划过一颗流星。手机上放不下北斗和流星，只留零散的星星。
- **关于**是一片自然的繁星，没有图案：暗的多、亮的少，疏密不均，一条银河从左下斜到右上；入场像入夜，亮星先出来，然后是暗星和银河。加经历、加奖项都不用改这里：文字（包括展开的详情）盖到哪里，那里的星星自己让开。
- **项目**只是点缀：和「关于」同一种自然的星星，没有银河，电脑上密度不到首页的三分之一，只留在标题旁、卡片之间和两侧留白里（平板和手机两侧太窄，不放）。机器人贴纸压在星空上面，它们落脚的地方星星也让开。这个面板不管哪个主题都是深色底，所以只用深色那套颜色。加项目不用改这里。
- 鼠标靠近时附近的星星会亮起来，停在北斗上光点会再跑一遍（只对鼠标 / 触控笔）。
- 星星画在三张低分辨率画布上，由 CSS 按整数倍设备像素放大；布局是确定性的，同一尺寸每次相同，避开文字和照片。「关于」和「项目」的星星以页面中线为准，窗口变宽、内容变高只是多露出一些，已有的不动。
- 颜色在 `pixel-stars.css` 里，深浅主题各一套；数量、大小、闪烁间隔在 `pixel-stars.js` 的三个 `plan()` 和开头的常量里。
- 切到别的面板、标签页隐藏时停下；减少动态时是一张静止的星空；无 JS 时不显示。

## 项目面板的像素贴纸背景

`#projects` 面板里，PIONEER 战队的像素机器人贴纸跟着 PinyWheellegged 卡片走（`assets/pixel-crowd.js` + `assets/pixel-crowd.css`，只监听 `<html data-route>` 和页面滚动，不改 `site.js`）：面板最顶上（只看得到前面的卡片）没有贴纸；往下滚、PinyWheellegged 卡进入视口时，贴纸从屏幕两侧错落漂进来，围在这张卡周围；卡片停在视口里时最多、最清楚；继续往下去「更多仓库」或往上回到 Shrimp Infantry、PinyCore、Leggy 时，贴纸逐渐漂回屏幕外并淡掉。进度只由卡片在视口里露出多少决定，来回滚动可逆，切进面板时不再有飞入动画。跟随的卡片由 `index.html` 里的 `data-pixel-crowd-focus` 属性指定。贴纸图在 `assets/stickers/`，由 `tools/pdf-page-image.swift` + `tools/build-pioneer-stickers.py` 从战队 21 赛季周边文创说明第 3 页的像素图按原像素网格重建，来源与再生成方法见 `assets/stickers/SOURCES.md`。贴纸整层半透明，用鼠标靠近会轻轻让开、移开后弹回（只对鼠标 / 触控笔）。减少动态时贴纸不移动，只随同一个进度淡入淡出，没有避让；无 JS 时不显示。

## 字体

字体都自托管在 `assets/fonts/`（`fonts.css` 里写了来源和许可，均为 SIL OFL 1.1），运行时不走 CDN；中文的霞鹜文楷除外，仍从 jsDelivr 异步加载。

- 标题和界面（导航、按钮、标签、标签页、时间线、页脚、图里的文字等）的英文用卡通体 Comic Neue：`site.css` 里的 `--font-display*` / `--font-heading*` 都以 `--font-comic` 开头，中文照旧回落到霞鹜文楷 / 系统黑体。
- 正文和说明（`--font-body*`）仍是 Lora，代码和路径（`--font-mono`）仍是 JetBrains Mono，推导公式是 MathML。
- 首页 hero 的名字和箴言刻意保留 Lora（`--font-serif*`）。
