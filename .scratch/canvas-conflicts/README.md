# 主流 Canvas 冲突调研笔记

[冲突梳理成文](../../docs/canvas-conflicts.md) 的一手调研底稿，2026-12-22。每条事实带来源 URL；标注 `[U]` 或「未核」的条目未读到一手原文。

| 文件 | 主题 | 规模 |
|---|---|---|
| [00-experiments.md](00-experiments.md) | Chrome 159 实测：隔离合成、裁剪设备空间、描边随缩放、阴影与变换 | 4 项 |
| [01-transforms.md](01-transforms.md) | Fabric 6.9.1 / Konva 源码、Canvas 2D、SVG/CSS、Figma 的坐标与变换 | 52 条 |
| [02-compositing.md](02-compositing.md) | Canvas 2D、SVG/CSS、PDF、Fabric/Konva/Figma 的合成、隔离与裁剪 | 50 条 |
| [03-hit-testing.md](03-hit-testing.md) | 命中容差、点选策略、边界框种类、隐藏与锁定 | 9 组 |
| [04-text-images-sizing.md](04-text-images-sizing.md) | TextMetrics、Fabric/Konva 文本、CSS 固有尺寸、object-fit、HarfBuzz 栈 | 28 条 |
| [05-scenegraph.md](05-scenegraph.md) | Group/Frame/Layer、身份、序列化、缓存、响应式与撤销 | 48 条 |

回归脚本：[experiments/canvas_probe.py](experiments/canvas_probe.py)（`python -B .scratch/canvas-conflicts/experiments/canvas_probe.py`，需要 Playwright 与系统 Chrome）。

`_src/` 存放调研时抓取的规范原文（WHATWG Canvas 全文），只供检索，不随提交分发时可忽略。
