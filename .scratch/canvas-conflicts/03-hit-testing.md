# 03 · 命中检测 / 选择几何 / 编辑器叠加层 —— 已核实事实

> 调研日期：2026-12-22。本文件由 lead 内联整理（两次并发代理均因配额中止，未生成笔记）。
> 复用已交付笔记中同一主题的一手事实（标注来源文件），并补充本次直接读到的页面。`[U]` 表示未在一手来源逐字核对。

## 一、Fabric.js

1. 命中容差在**屏幕像素**：选择时 `padding = obj.padding / viewportZoom`——对象的 `padding` 先除以画布缩放，屏幕上的命中外扩保持恒定；控制点用 `ctx.setTransform(retinaScaling, 0, 0, retinaScaling, 0, 0)` 单独绘制（不含 viewport），`oCoords` 存视口坐标。来源：[01-transforms.md](01-transforms.md) 事实 17（Fabric `SelectableCanvas.ts`、`InteractiveObject.ts`），https://github.com/fabricjs/fabric.js/blob/v691/src/canvas/SelectableCanvas.ts
2. 对象缓存与命中：`objectCaching` 默认 `true`，缓存按「对象缩放 × 画布 zoom × retina」光栅化，zoom 变化重建；缓存是命中/渲染的性能层，不是几何来源。来源：[01-transforms.md](01-transforms.md) 事实 16；[05-scenegraph.md](05-scenegraph.md) 事实 9–10
3. 指针坐标先经 `sendPointToPlane(pointer, undefined, viewportTransform)` 把**视口点**变为**场景点**；`getViewportPoint`/`getScenePoint` 区分两个坐标平面。来源：[01-transforms.md](01-transforms.md) 事实 15（`SelectableCanvas.ts`、`Canvas.ts`）
4. `perPixelTargetFind` / `targetFindTolerance` / `containsPoint` 的具体默认值与实现路径本次未读到原文（Fabric 文档页导航占位，源码页过大）。**[U]**

## 二、Konva

5. 每个 Layer 有两张 canvas："a scene renderer and a hit graph renderer"；命中检测通过 hit canvas 的颜色键 + 回读像素 alpha（`colorKey`、`intersects(point)`），`globalCompositeOperation` 不影响 hit graph。来源：[05-scenegraph.md](05-scenegraph.md) 事实 16；[01-transforms.md](01-transforms.md) 事实 29（Konva `Shape.ts`）
6. `listening=false` 与 `visible=false` 不参与命中；`opacity=0` 的形状**仍可命中**（`getIntersection`："a shape with opacity 0 is" 被检测）。来源：[05-scenegraph.md](05-scenegraph.md) 事实 23（`Listening_False.html`、`Node.mdx`、`Layer.mdx`）
7. 描边命中可独立设置：`hitStrokeWidth` 默认 `'auto'`（等于 `strokeWidth`），`strokeHitEnabled` 已弃用（`true→'auto'`、`false→0`），关闭后描边不进入 hit canvas、命中区缩小 `lineWidth/2`。来源：[01-transforms.md](01-transforms.md) 事实 28（Konva `Shape.ts`、`Context.ts`）
8. `getClientRect(config)`："Return client rectangle {x, y, width, height} of node. This rectangle also include all styling (strokes, shadows, etc). The purpose of the method is similar to getBoundingClientRect API of the DOM."；可 `skipShadow`/`skipStroke`/`skipTransform`/`relativeTo`。来源：[01-transforms.md](01-transforms.md) 事实 26（Konva `Node.ts`、`Shape.ts`）
9. 非缩放描边下，`getClientRect` 的 padding "is converted from its drawing canvas to the requested coordinates"；缓存描边的像素随缓存位图缩放。来源：同上

## 三、SVG

10. `pointer-events` 取值为 `bounding-box`、`visiblePainted`、`visibleFill`、`visibleStroke`、`visible`、`painted`、`fill`、`stroke`、`all`、`none`，默认 `visiblePainted`；是 CSS 属性的呈现属性，CSS 优先。来源：https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/pointer-events （逐值语义见 CSS `pointer-events` 页）
11. `clip-path` **影响命中检测**（CSS Masking："Clipping does affect hit testing"）。来源：[02-compositing.md](02-compositing.md) 事实 10，https://drafts.fxtf.org/css-masking-1/#clipping-paths

## 四、Figma

12. `absoluteBoundingBox`："The bounds of the node that does not include rendered properties like drop shadows or strokes"；`absoluteRenderBounds`："The actual bounds of a node accounting for drop shadows, thick strokes, and anything else that may fall outside the node's regular bounding box… This value will be `null` if the node is invisible."。来源：[01-transforms.md](01-transforms.md) 事实 50，https://developers.figma.com/docs/plugins/api/node-properties/
13. `visible` 不影响插件访问节点；`locked` 阻止画布上的选择与拖动（两者都不改变几何）。来源：[05-scenegraph.md](05-scenegraph.md) 事实 37，https://developers.figma.com/docs/plugins/api/GroupNode/
14. 组（GroupNode）没有自己的约束，"Under the hood, Figma applies the provided constraints to each child of the group."；约束类型 `MIN|CENTER|MAX|STRETCH|SCALE`。来源：[05-scenegraph.md](05-scenegraph.md) 事实 32–33，https://developers.figma.com/docs/plugins/api/Constraints/

## 五、设计与矢量工具（边界框种类）

15. Inkscape 区分「Geometric bounding box」（不含描边、标记、滤镜）与「Visual bounding box」（含这些渲染扩展）——此概念与 gen-paint 的 `layout box` / `inkBounds` 二分对应。本次未读到 Inkscape 一手页面。**[U]**（概念位置：Inkscape 手册 "Bounding boxes" 一节）
16. Adobe Illustrator 的 "Selection & Anchor Display → Tolerance" 让点选按屏幕距离放宽；未读到一手页面。**[U]**

## 对 gen-paint 的冲突点

| # | 主流行为 | 冲突 / 适配 |
|---|---|---|
| H1 | Fabric 把命中容差按屏幕像素处理（`padding / viewportZoom`，事实 1）；Konva 用 `hitStrokeWidth` 独立定义描边命中宽度（事实 7） | gen-paint 的命中容差必须放在相机/编辑器层（`deviceTolerance / cameraScale`），不写进 Design；Paint 的描边宽度是印刷 µm 几何，不能拿来做命中放宽；编辑器需要独立的「最小可点宽度」 |
| H2 | 命中对象身份来自场景节点（Fabric 对象、Konva colorKey→node），不是来自绘制操作序号（事实 3、5） | 扁平 Paint 无法反查对象；选择必须由 Design + 布局快照重建，再按四元组键匹配。Paint 只用于像素验证 |
| H3 | 主流对「可见/可选/可命中/不透明」是分离的：Konva `visible=false` 不命中而 `opacity=0` 仍命中；Figma `visible`/`locked` 独立；CSS `visibility:hidden` 不可聚焦（事实 6、13） | gen-paint 需显式定义 hidden（保留槽、不绘制、不可选）、locked（可见、可选不可移）、`opacity=0`（保留几何、可命中与否需定）三种状态；建议 hidden/locked 在 Trace 标出，不进入 Paint |
| H4 | 边界框种类在主流中不统一：Konva `getClientRect` 默认含描边与阴影；Figma `absoluteBoundingBox` 不含，`absoluteRenderBounds` 含；Inkscape 分 geometric/visual（事实 8、12、15） | gen-paint 已有 layout box（Trace.box）、保守描边边界（path.md 的 AABB+笔宽）、`inkBounds` 三者的雏形；需在规范中固定命名与用途：布局用保守框、选择用几何框（布局盒×矩阵的四角）、命中用解析几何，AABB 只作初筛 |
| H5 | 旋转后的选择几何：Fabric `calcCoords` 给四角、Konva Transformer 用带 rotation 的 box；不是 AABB（事实 1、9） | `inkBounds: Rect`（AABB）不能单独承担旋转对象的选框；需要 `quad`（四角）或 `layoutBox × matrix`，AABB 只用于像素验证与空间索引 |
| H6 | 文本在主流中按**框**命中（活文本），光标/选择由文本内部测量得出；gen-paint 的 Paint 只有轮廓（[04-text-images-sizing.md](04-text-images-sizing.md) T1） | 文本命中默认按布局盒；光标、IME、选词必须由 Design 的源文本 + Trace 行/簇映射得出，不能从轮廓反推（canvas-model.md 已写）；不得为「编辑方便」在 Paint 保留 fillText |
| H7 | SVG 的 `pointer-events` 提供按 fill/stroke/包围盒区分的命中策略；gen-paint 目前无对应字段（事实 10） | 首版按几何填充/描边命中；若需要「只点描边」「只点包围盒」等策略，列为编辑器策略而非 Paint 语义 |
| H8 | 裁剪影响命中（CSS Masking：clipping does affect hit testing，事实 11）；Konva 的 `clipFunc` 与 Fabric `clipPath` 各自实现 | 命中必须逆序检查祖先裁剪，与 canvas-model.md §5 一致；裁剪是「交集」语义，不做「后代重置」 |
| H9 | Konva/Figma 的约束与自动布局规则写在子节点（slot）上、面向父容器；组本身无约束（事实 14） | gen-paint 的 Slot 建模方向正确；导入 Figma 时必须把 constraints 读成子→父槽关系，而不是组属性 |
