# 05 · 场景图语义 / 身份 / 序列化 / 缓存 / 响应式缩放 / 撤销 —— 主流画布系统已核实事实

> 调研日期：2026-12-22。所有事实均来自一手来源（官方文档、官方源码、W3C 规范、MDN），每条附 URL 与必要的原文摘录。
> 标记 **[未核实]** 的条目表示只找到二手来源或本次未能直接读到原文。
> Fabric.js 源码引用固定在 commit `f4bd30a`（v6 线，与官网 API 文档一致）；Konva 文档为 konvajs.org 当前版本（含 10.7+ 的 isolated group）；Figma 为 developers.figma.com 当前 Plugin API 文档与 help.figma.com。

---

## 一、Fabric.js：Group / LayoutManager

1. **Group 默认不响应子对象命中**：`subTargetCheck` 默认 `false`（"Used to optimize performance; set to false if you don't need contained objects to be targets of events"）；`interactive` 默认 `false`，且 "**REQUIRES** `subTargetCheck` set to true" 才能选中组内对象。
   来源：https://github.com/fabricjs/fabric.js/blob/f4bd30a712dce3c2c8ee441959700792f90184bc/src/shapes/Group.ts

2. **Group 是有自身尺寸的对象**：`Group extends FabricObject`，构造时立即执行 `this.layoutManager.performLayout({ type: LAYOUT_TYPE_INITIALIZATION, ... })`；`commitLayout` 会 `target.set({ width: size.x, height: size.y })`。
   来源：同上；https://github.com/fabricjs/fabric.js/blob/f4bd30a712dce3c2c8ee441959700792f90184bc/src/LayoutManager/LayoutManager.ts

3. **增删子对象会重新布局并移动其余子对象**：`add()/insertAt()/remove()` 都调用 `_onAfterObjectsChange(LAYOUT_TYPE_ADDED|REMOVED)` → `layoutManager.performLayout`。README 原文："When a new object is added or removed, a new bounding box is calculated, a new center is found, all the remaining objects are moved by an offset so that are re-centered around the new center"。
   来源：Group.ts（同上）；https://github.com/fabricjs/fabric.js/blob/f4bd30a712dce3c2c8ee441959700792f90184bc/src/LayoutManager/README.md

4. **子对象坐标是相对于 Group（围绕中心）的**：`enterGroup(object, removeParentTransform=true)` 对子对象应用 `invert(group.calcTransformMatrix()) × object.calcTransformMatrix()`，即把画布坐标改写为组内坐标；`exitGroup` 再把组的变换矩阵乘回去，使移出组的对象"visual state doesn't change"。README："Since inside the group all objects are organized around the center"。README 还写明 "A node can't be on two different trees."
   来源：Group.ts；LayoutManager/README.md（同上）

5. **默认策略 `fit-content`，并且对子对象的所有修改事件都触发重排**：`LayoutManager` 构造默认 `new FitContentLayout()`；`subscribe()` 监听子对象的 `modified` 以及 `moving / resizing / rotating / scaling / skewing / changed / modifyPoly`，每次都 `performLayout`；`onAfterLayout` 会向父 Group 冒泡（`parent.layoutManager.performLayout`）。`FitContentLayout.shouldPerformLayout()` 直接 `return true`（"layout on all triggers"）。
   来源：LayoutManager.ts；https://github.com/fabricjs/fabric.js/blob/f4bd30a712dce3c2c8ee441959700792f90184bc/src/LayoutManager/LayoutStrategies/FitContentLayout.ts

6. **官方内置策略只有 `fit-content`、`fixed`、`clippath`，没有 "absolute" 策略**。`FixedLayout`："Layout will keep target's initial size"，`getInitialSize` 返回 `target.width || size.x`；README："Once the group is initialized with a fixed layout, adding new objects is not changing the center anymore. The layout is fixed, is cropped by the bounding box itself."；Clippath 策略 README 标注 "WARNING needs fix"。官方 API 目录中也只列出 `ClipPathLayout / FitContentLayout / FixedLayout / LayoutManager / LayoutStrategy`。
   来源：https://github.com/fabricjs/fabric.js/blob/f4bd30a712dce3c2c8ee441959700792f90184bc/src/LayoutManager/LayoutStrategies/FixedLayout.ts；LayoutManager/README.md；https://www.fabricjs.com/api/ （类目录）

7. **序列化会保存 `subTargetCheck`、`interactive`、`layoutManager`（仅当策略 ≠ fit-content 或 includeDefaultValues）、`objects`；反序列化不重新布局**：`Group.fromObject` 用 `NoopLayoutManager`（"keeps the exact layout the group had when toObject was called"）构造，再按 JSON 恢复策略类并 `subscribeTargets`。
   来源：Group.ts（同上）

8. **组内子对象默认不单独缓存**：`shouldCache()` 注释 "Generally you do not cache objects in groups because the group is already cached."；`isOnACache()` 向上递归判断。
   来源：Group.ts（同上）

## 二、Fabric.js：缓存、Retina、序列化环境依赖、自定义属性、撤销

9. **`objectCaching` 默认 `true`，`noScaleCache` 默认 `true`**（`fabricObjectDefaultValues` / `interactiveObjectDefaultValues`）。
   来源：https://github.com/fabricjs/fabric.js/blob/f4bd30a712dce3c2c8ee441959700792f90184bc/src/shapes/Object/defaultValues.ts

10. **缓存把对象预绘到一张与对象像素尺寸相同的离屏 canvas，拖拽/旋转/缩放期间只 drawImage**；"`noScaleCache` default to true, disable cache regeneration for scale operations. It can be enabled to avoid blurry effects for big scaling."；缓存的硬编码刷新时机是 "scaling, typing text, canvas global zoom"，其余情况靠 `dirty` 或 `cacheProperties`；`fabric.perfLimitSizeTotal = 2097152`、`maxCacheSideLimit = 4096`、`minCacheSideLimit = 256`；"`objectCaching` ... default to true for browsers, false for node"。全局关闭：`fabric.Object.prototype.objectCaching = false`。
    来源：https://fabric5.fabricjs.com/fabric-object-caching （官方旧文档）；https://www.fabricjs.com/docs/fabric-object-caching/

11. **`enableRetinaScaling` 默认 `true`**："When true, canvas is scaled by devicePixelRatio for better rendering on retina screens"；`width/height` 是 "virtual/logical pixels of the canvas. The canvas can be larger than width if retina scaling is active"；`viewportTransform` 为缩放/平移矩阵；`skipOffscreen` 默认 `true`。
    来源：https://github.com/fabricjs/fabric.js/blob/f4bd30a712dce3c2c8ee441959700792f90184bc/src/canvas/StaticCanvasOptions.ts

12. **字体是环境依赖**：官方 demo 原文 "it is recommended to use the CSS Font loader api... the canvas will try to render before the font has been actually loaded and so the browser will fallback... you would have saved in Fabric.js cache some values calculated with the font not correctly loaded and likely have cursor positioning issues or wrong bounding boxes issues."
    来源：https://www.fabricjs.com/demos/loading-custom-fonts/

13. **`loadFromJSON` 依赖网络与图片 URL，且失败时静默跳过**：返回 Promise，本身不渲染；"an object that fails to be created (for example an image whose src returns a 404) is **skipped silently** and the promise still resolves"；"Group.fromObject loads its children without the reviver, so a child image that fails is dropped silently"；"Fabric does not keep a copy of the previous document"；可用 `AbortSignal` 取消。
    来源：https://www.fabricjs.com/docs/loading-json-failures/

14. **业务身份靠自定义属性白名单**："One very common need is to have an `id` or a `name` on objects... pass down those properties in the argument of the function `toObject`"，或 `FabricObject.customProperties = ['name', 'id']`；并警告 "Fabric.js classes/objects on the canvas shouldn't contain data that is not relevant to their rendering needs or behaviour configuration, they shouldn't become data stores of your application."
    来源：https://www.fabricjs.com/docs/using-custom-properties/

15. **官方撤销/重做：未在一手来源中找到**。官方文档目录（GitHub `packages/website/src/content/docs/docs/`）仅有 configuring-controls、configuring-defaults、core-concepts、cropping-images、events、fabric-object-caching、loading-json-failures、transformations、using-custom-properties、using-gradients、why-fabric 等，没有 undo/redo 页面；官方 API 中也无 undo/redo 方法。
    来源：https://api.github.com/repos/fabricjs/fabric.js/contents/packages/website/src/content/docs/docs?ref=master ；https://www.fabricjs.com/docs/

## 三、Konva：Stage / Layer / Group、命中、缓存、绘制

16. **结构为 Stage → Layer → Group → Shape，每个 Layer 独占两张 canvas**："Each layer has two <canvas> renderers: a scene renderer and a hit graph renderer."；`getDepth()`：Stage 0、Layer 1、"Groups and Shapes will always be >= 2"。
    来源：https://konvajs.org/docs/overview.html ；https://raw.githubusercontent.com/konvajs/site/master/content/api/Konva.Node.mdx

17. **Group 是纯变换容器**："Grouping shapes together is really handy when we want to transform multiple shapes together, e.g. if we want to move, rotate, or scale multiple shapes at once."；Group 没有自己的尺寸/布局属性，裁剪通过 Container 的 `clip / clipX / clipY / clipWidth / clipHeight / clipFunc`。
    来源：https://konvajs.org/docs/groups_and_layers/Groups.html ；https://raw.githubusercontent.com/konvajs/site/master/content/api/Konva.Layer.mdx（Inherited from Konva.Container 列表）

18. **默认 Group 不隔离，`isolated: true` 才作为一张图合成**："By default a `Konva.Group` only organizes its children... The group `opacity` is multiplied into each child, so you can see where the children overlap. A child with a `globalCompositeOperation` such as `multiply`... blends with everything already drawn on the layer, not just with its siblings. Set `isolated: true` to draw the group as one image... This works like `isolation: isolate` in CSS and opacity on an SVG `<g>`."；"Isolation requires Konva 10.7.0 or newer."
    来源：https://konvajs.org/docs/groups_and_layers/Isolated_Groups.html

19. **`cache()` 显式触发，栅格化为内部 canvas，`pixelRatio` 默认等于设备像素比**："When you cache a shape, Konva will draw it onto an internal canvas buffer"；`config.pixelRatio`："pixel ratio of the cache canvas, the canvas pixels per CSS pixel of the node. Default is `Konva.pixelRatio`, the device pixel ratio. A higher value keeps the cache sharp when the node is scaled up."；指南："Don't cache simple shapes without filters"、"Every cached node creates several canvas buffers"、"It is better to cache groups of shapes, then to cache each shape individually"。
    来源：https://konvajs.org/docs/performance/Shape_Caching.html ；https://raw.githubusercontent.com/konvajs/site/master/content/api/Konva.Node.mdx

20. **每层内存成本**："Every layer allocates two canvases: a scene canvas at the device pixel ratio, and a hit canvas always at ratio 1."；"Konva warns above five layers"；`Konva.pixelRatio = 1` 可降低 retina 开销。
    来源：https://konvajs.org/docs/performance/All_Performance_Tips.html

21. **`batchDraw()` 自 Konva 8 起不再必需**："Setting any attribute marks the layer as dirty, and Konva redraws it once on the next animation frame."；`Konva.autoDrawEnabled = false` 恢复手动模式。
    来源：https://konvajs.org/docs/performance/Batch_Draw.html

22. **`hitGraphEnabled` 已废弃，用 `listening(false)` 替代**："Disabling the hit graph will greatly increase draw performance because the hit graph will not be redrawn each time the layer is drawn. This, however, also disables mouse/touch event detection"。
    来源：https://raw.githubusercontent.com/konvajs/site/master/content/api/Konva.Layer.mdx

23. **`listening=false` 与 `visible=false` 都不参与命中，但 `opacity=0` 仍参与命中**："When `listening = false`, the shape will be ignored from event detection"；`hide()`："Hidden nodes are no longer detectable"；`getIntersection()`："nodes with listening set to false or invisible nodes are not detected, a shape with opacity 0 is"。
    来源：https://konvajs.org/docs/performance/Listening_False.html ；Konva.Node.mdx；Konva.Layer.mdx

24. **响应式：固定虚拟尺寸 + Stage 缩放，状态里只存虚拟坐标**："A canvas has a display size and a drawing size. A CSS resize changes only the display size... define a fixed virtual size. Then scale the stage from the available container width... All node coordinates stay in the virtual coordinate system."；"Do not store scaled coordinates in application state. Store virtual coordinates. Konva applies the stage scale during rendering and pointer conversion."；"Konva uses the device pixel ratio by default. Do not multiply the stage size by devicePixelRatio"。
    来源：https://konvajs.org/docs/posts/responsive-canvas.html

25. **`toJSON()` / `Node.create()` 只恢复属性**："Deserialization restores attributes only, not functions, images or event handlers... `sceneFunc`/`hitFunc` of custom shapes, images and `fillPatternImage`, `clipFunc`, `dragBoundFunc`, filter functions, the `nodes`, `boundBoxFunc` and `anchorStyleFunc` of a Transformer, typed arrays and the `cache()` state."；官方最佳实践："those methods are useful only in very small apps... you may have a lot of event listeners, images, filters, etc. That data is not serializable into JSON"。
    来源：Konva.Node.mdx；https://konvajs.org/docs/data_and_serialization/Best_Practices.html

26. **官方撤销/重做建议：历史保存在产生画布的数据模型中，而不是节点实例**："Canvas pixels do not contain the application history. Store history in the data model that produces the canvas scene."；"Do not store Konva node instances in history. Store plain application data such as positions, colors, text, and stable identifiers."；"Commit one history entry for one user action. Do not add an entry for each pointer move."；"Large documents can make full snapshots expensive. In that case, store commands or patches with enough data to apply and reverse each change."；Best Practices 页的示例用 `history = [JSON.stringify(state)]`。
    来源：https://konvajs.org/docs/posts/canvas-undo-redo.html ；https://konvajs.org/docs/data_and_serialization/Best_Practices.html

27. **身份：`id` 全页唯一、`name` 非唯一（可多个，像 CSS class）**：`id (optional) | String | unique id`；"get/set id. Id is global for whole page."；`name`："non-unique name"，`node.name('foo bar')`；选择器 `layer.findOne('#face')`、`find('Circle')`、`.mygroup`。
    来源：Konva.Node.mdx；https://konvajs.org/docs/overview.html

28. **Transformer 改的是 `scaleX/scaleY` 而不是 `width/height`**："Transforming tool is not changing `width` and `height` properties of nodes when you resize them. Instead it changes `scaleX` and `scaleY` properties."；`keepRatio` 默认 `true`；`rotationSnaps` 默认 `[]`、`rotationSnapTolerance` 默认 `5`；`boundBoxFunc`："**IMPORTANT!** boundBoxFunc operates in absolute coordinates. Both boxes are `{ x, y, width, height, rotation }`"；`shouldOverdrawWholeArea`："drag transformer group by dragging empty space between attached nodes... may temporary disable all events on attached nodes"。
    来源：https://raw.githubusercontent.com/konvajs/site/master/content/api/Konva.Transformer.mdx

29. **`zIndex` 只相对父节点**："Please remember that zIndex is not absolute (like in CSS). It is relative to parent element only."；`globalCompositeOperation` "DOESN'T affect hit graph of nodes"。
    来源：Konva.Node.mdx

## 四、Figma：GroupNode / FrameNode / 自动布局 / 约束 / 缩放

30. **Group 与 Frame 是两种不同的容器**："The group node is a container used to semantically group related nodes. You can think of them as a folder in the layers panel. It is different from `FrameNode`, which defines layout and is closer to a `<div>` in HTML."；Frame："Frames generally have their own size, though the size can be determined by that of its children in the case of auto-layout frames."
    来源：https://developers.figma.com/docs/plugins/api/GroupNode/ ；https://developers.figma.com/docs/plugins/api/FrameNode/

31. **Group 没有自己的边界，边界随内容变化，且不能为空**："Groups in Figma are always positioned and sized to fit their content. As such, while you can move or resize a group, you should also expect that a group's position and size will change if you change its content."；"In Figma, groups must always have children. A group with no children will delete itself."
    来源：GroupNode（同上）

32. **Group 没有 `fills`、`clipsContent`、`layoutMode`、`constraints`；Frame 有**：GroupNode 页面属性列表中没有 `fills/clipsContent/layoutMode/constraints`，但有 `opacity`、`blendMode`（可为 `PASS_THROUGH`）、`effects`、`visible`、`locked`、`id`、`name`、只读 `width/height`、`relativeTransform`。FrameNode 有 `clipsContent: Whether the frame clips its contents. That is, whether layers inside the frame are visible outside the bounds of the frame.`、`fills`、`layoutGrids`、`layoutMode`、内边距等。
    来源：GroupNode；FrameNode（同上）；https://developers.figma.com/docs/plugins/api/properties/nodes-constraints/ （"Group and BooleanOperation nodes do not have a constraint property themselves"）

33. **Group 的约束实际写在子节点上**："Under the hood, Figma applies the provided constraints to each child of the group."；`ConstraintType = "MIN" | "CENTER" | "MAX" | "STRETCH" | "SCALE"`（UI 名：Left/Top、Center、Right/Bottom、Left & Right / Top & Bottom、Scale）。
    来源：GroupNode；https://developers.figma.com/docs/plugins/api/Constraints/

34. **`relativeTransform` 不含缩放，且以"容器父级"而非直接父级为参照，Group 被跳过**："The `relativeTransform` is **not** used for scaling a node. The transform always has unit axes... In order to set the size of a node, use `resize`..."；"it is **not** relative to its direct parent if the parent is a group or a boolean operation"；原因："groups and boolean operations automatically resize to fit their children... moving a layer inside a group by setting the relative transform changes the position of the parent"；自动布局子节点："The translation components `m02` and `m12`... is automatically computed... Setting `relativeTransform` on those layers will ignore the translation components"。
    来源：https://developers.figma.com/docs/plugins/api/properties/nodes-relativetransform/

35. **自动布局 `layoutMode: 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID'`，默认 `NONE`；切换会破坏性重排**："Changing this property will cause the position of the children of this layer to change as a side-effect. It also causes the size of this layer to change... Removing auto-layout from a frame does not restore the children to their original positions."
    来源：https://developers.figma.com/docs/plugins/api/properties/nodes-layoutmode/

36. **尺寸模式**：`layoutSizingHorizontal/Vertical: 'FIXED' | 'HUG' | 'FILL'`，"This is a shorthand for setting `layoutGrow`, `layoutAlign`, `primaryAxisSizingMode`, and `counterAxisSizingMode`"；"`"HUG"` is only valid on auto-layout frames and text nodes. `"FILL"` is only valid on auto-layout children."；`layoutGrow`："0 corresponds to a fixed size and 1 corresponds to stretch"；`primaryAxisSizingMode/counterAxisSizingMode: 'FIXED' | 'AUTO'`；`layoutPositioning: 'AUTO' | 'ABSOLUTE'`（"Determines whether a layer's size and position should be determined by auto-layout settings or manually adjustable"）。
    来源：https://developers.figma.com/docs/plugins/api/properties/nodes-layoutsizinghorizontal/ ；FrameNode；GroupNode

37. **`visible` 与 `locked` 的区别**：`visible`："Whether the node is visible or not. Does not affect a plugin's ability to access the node."；`locked`："preventing certain user interactions on the canvas such as selecting and dragging. Does not affect a plugin's ability to write to those properties."
    来源：GroupNode / FrameNode（同上）

38. **Scale 工具是"烘焙式"缩放，与普通 resize 不同**："This tool preserves aspect ratios and ignores constraints of any nested layers in order to scale them proportionally. Any blurs or strokes will scale as well."；不能缩放 "locked layers and layers nested inside a component instance"；API `rescale(scale)`："This API function is the equivalent of using the Scale Tool from the toolbar"，"The scale factor must be >= 0.01"，从左上角缩放。
    来源：https://help.figma.com/hc/en-us/articles/360040451453-Scale-layers-while-maintaining-proportions ；https://developers.figma.com/docs/plugins/api/properties/nodes-rescale/

39. **Group/Frame 的隔离由混合模式决定**："Pass through is the default mode for layers... On parent layers, such as frames or groups, Pass through allows blend modes on child layers to interact with content beneath them, instead of stopping at the parent layer."；"When applied to a parent layer, Normal restricts blend modes applied to its child layers from interacting with content below the parent layer."
    来源：https://help.figma.com/hc/en-us/articles/360040667874-Apply-blend-modes-to-layers-fills-and-effects

40. **身份与数据**：`id`："The unique identifier of a node. For example, `1:3`."；`children`："sorted back-to-front. That is, the first child in the array is the bottommost layer"；`setPluginData`："store custom information on any node or style, **private** to your plugin. The total size of your entry... cannot exceed 100 kB"；`setSharedPluginData` 为公开版。
    来源：GroupNode / FrameNode（同上）

41. **Group 上的 `opacity` 是否逐子元素应用：未在一手来源中找到明确说明**。Plugin API 只写 "Opacity of the node, as shown in the Layer panel. Must be between 0 and 1."，未说明 Pass through 下 opacity 的合成方式。**[未核实]**
    来源：GroupNode（同上）

## 五、CSS：display / visibility / opacity / transform / overflow / contain / isolation

42. **`display: none` 把整个子树移出 box tree**："`none`, which causes the element's entire subtree to be left out of the box tree"；表格 "none — subtree omitted from box tree"；"Aside from the `none` value, which also affects the aural/speech output and interactivity of an element and its descendants, the display property only affects visual layout"。
    来源：https://www.w3.org/TR/css-display-3/

43. **`visibility: hidden` 不绘制但保留布局，且不可获得焦点**："The `visibility` CSS property shows or hides an element without changing the layout of a document."；"`hidden`: The element box is invisible (not drawn), but still affects layout as normal. Descendants of the element will be visible if they have `visibility` set to `visible`. The element cannot receive focus"。
    来源：https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/visibility

44. **`opacity: 0` 不可见但仍响应指针与焦点，并创建 stacking context**："When `opacity` value is set to `0`, the element and all of its children appear invisible, but they are still part of the DOM. That means they still register pointer events and, if the elements are in a tabbing order, they do get focus."；"`opacity` applies to the element as a whole, including its contents"；"Using `opacity` with a value other than `1` places the element in a new stacking context"。
    来源：https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/opacity

45. **`transform` 不影响布局，但创建 stacking context 与 containing block**："Transformations do affect the visual rendering, but have no affect on the CSS layout other than affecting overflow."；"the transform property does not affect the flow of the content surrounding the transformed element"；"any value other than `none` for the `transform` property results in the creation of a stacking context"；"also causes the element to establish a containing block for all descendants"。
    来源：https://www.w3.org/TR/css-transforms-1/

46. **`overflow: hidden` 裁剪到 padding box 但仍是 scroll container（可程序滚动）；`clip` 不可滚动**："`hidden`: Overflow content is clipped at the element's padding box... the element box is a scroll container with no scroll bars; scrolling is still possible via other methods"；"`clip`: ... The element box is not a scroll container... programmatic scrolling is not supported."
    来源：https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/overflow

47. **`contain: paint` = 裁剪到 padding edge + 建立 containing block + stacking context + 独立格式化上下文**："The contents of the element including any ink or scrollable overflow must be clipped to the padding edge of the paint containment box"；"establishes an absolute positioning containing block and a fixed positioning containing block"；"creates a stacking context"；"establishes an independent formatting context"。`contain: layout` 也 "creates a stacking context" 并建立独立格式化上下文；`contain: content` = `layout paint`，`strict` = `size layout paint`。
    来源：https://www.w3.org/TR/css-contain-1/

48. **`isolation: isolate` 强制新建 stacking context**："`isolate`: A new stacking context must be created."；`auto`："A new stacking context is created only if one of the properties applied to the element requires it."
    来源：https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/isolation

---

## 六、对 gen-paint 的冲突点

> 对照模型：Group = 图层合并 + 联合变换 + 可选隔离（无布局、无自身边界、成组不得重排）；Frame = 带 slot 的布局盒，可选 clip 与隔离；Slot 决定子节点是否参与布局；隐藏保留布局位（如 `visibility:hidden`），折叠 slot 则移除；轨道内拖拽改的是顺序/slot 请求而不是 x/y；撤销 = 源码补丁栈而非对象属性快照；身份 = (output ID, component call path, source node ID, occurrence key path)；Paint 为扁平有序绘制 op，选择必须由 Design + layout 快照重建，不能由 Paint 索引重建。

| # | 主流系统行为 | 与 gen-paint 的冲突 / 需要的适配 |
|---|---|---|
| X1 | **Fabric Group 默认 `fit-content`：有 width/height，增删/移动/缩放子对象都会重排并重新居中，且向父组冒泡**（事实 2–5） | 直接违反 "Group 无布局、无自身边界、成组不得重排"。若用 Fabric 做编辑器后端，Group 必须映射为 `FixedLayout` 或绕过 `LayoutManager`（退订子对象事件），并把所有子对象坐标视为"成组后已被改写"，回写 Design 时需要逆推。更稳妥：Group 只映射为纯变换容器（见 X2），Frame 才映射为 Fabric Group/布局盒。 |
| X2 | **Fabric 子对象坐标相对于 Group 中心**（事实 4） | gen-paint 的 Layout 产出页面坐标的整数几何，Paint 也是页面坐标；Design 的 slot 请求不含"组内相对坐标"。编辑器若用 Fabric，拖拽得到的 `left/top` 是组内坐标，必须换算成 Design 补丁（顺序/slot 请求），不能直接写 x/y。Konva Group / Figma GroupNode 的"Group 只是变换容器、子坐标以容器父级为准"更接近 gen-paint。 |
| X3 | **Figma GroupNode "always positioned and sized to fit their content"，空组会自毁**（事实 31） | 与 "Group 无自身边界" 冲突：Figma 的 Group 是派生边界（fit-content），gen-paint 的 Group 更像 Konva Group / SVG `<g>`。需要明确：gen-paint Group 的边界若需显示（选择框），只能由子节点 layout 快照临时计算，不写入 Design，也不参与 Paint。 |
| X4 | **Figma 的 `relativeTransform` 跳过 Group 作为父级、变换矩阵不含缩放**（事实 34）；Konva Transformer 改 `scaleX/scaleY`（事实 28） | gen-paint "Group = 联合变换"：需决定联合变换是存储的矩阵还是"成组时改写子节点请求"。Figma 的做法（Group 变换由子节点派生、尺寸只经 `resize`）与 gen-paint "Layout 决定几何、Paint 无 scale 节点" 一致；Konva Transformer 的 scale 语义与 Frame 尺寸语义冲突，编辑器须把缩放手势转成 Frame 尺寸/slot 补丁而非 scale。 |
| X5 | **Konva 默认 Group 不隔离（opacity 逐子元素相乘），`isolated: true` 才整图合成；Figma 默认 Pass through，Normal 才隔离；CSS `opacity<1` 总是新建 stacking context**（事实 18、39、44、48） | gen-paint "可选隔离" 有三种主流语义可选。建议：Group 默认 **不隔离**（与 Konva、Figma 一致，`isolation` 作为显式属性）；但要注意一旦 Group 带 `opacity<1` 或混合模式，CSS 语义会强制隔离，Paint 层必须显式输出隔离组（offscreen 合成）而不是逐子元素乘 opacity，否则与 CSS/Figma Normal 的渲染结果不一致。 |
| X6 | **`display:none`（移出 box tree）vs `visibility:hidden`（保留布局、不绘制、不可聚焦）vs `opacity:0`（仍命中、仍可聚焦）**（事实 42–44）；Konva `visible=false` 不绘制也不命中，`opacity=0` 仍命中（事实 23） | gen-paint "隐藏保留布局位（如 visibility:hidden）、折叠 slot 移除" 与 CSS 一致。需要补充规定：隐藏元素的 **命中测试** 应为"不可选中"（CSS/Konva 均如此），而非 `opacity:0` 的"可命中"；Paint 中隐藏元素应完全不输出绘制 op（而不是输出透明 op），布局快照仍保留其几何。 |
| X7 | **Figma `layoutPositioning: 'ABSOLUTE'` 让子节点退出自动布局；切换 `layoutMode` 会破坏性重排且不可逆**（事实 35、36） | gen-paint Slot 的"参与/不参与布局"对应 Figma 的 `layoutPositioning AUTO/ABSOLUTE`；但 Figma 的自动布局是**有状态且破坏性**的（切换即丢失原位置）。gen-paint 的 Layout 是从 Design 确定性重算，因此 slot 折叠/展开必须是可逆的源码补丁，Layout 不得回写子节点坐标——这与 Figma 相反，需要在规范中明确"Layout 结果只读"。 |
| X8 | **Figma Scale 工具会烘焙描边与效果并忽略约束；Konva/Fabric 的 Stage/viewport 缩放则整体缩放一切**（事实 38、24、11） | gen-paint 的响应式缩放必须是 **Layout 阶段的输入**（视口尺寸 → 重新布局），而不是 Paint 的变换缩放；需明确描边宽度在缩放时是否随之变化（Figma Scale：变；Figma resize+constraints：不变）。Paint 作为"已验证的页面坐标 op"应已是最终尺寸，浏览器端不再做 viewport scale。 |
| X9 | **Konva 官方：撤销历史保存在产生画布的数据模型中，存纯数据/补丁，一次用户动作一条记录；Fabric 无官方撤销**（事实 15、26） | 与 gen-paint "撤销 = 源码补丁栈" 高度一致。需补充：拖拽轨道内元素只在 dragend 产生一条补丁（Konva："Do not add an entry for each pointer move"）；大文档用"可 apply/reverse 的 patch"而非全量快照。 |
| X10 | **Fabric `loadFromJSON` 依赖字体（CSS 已加载）与图片 URL，失败静默跳过；Konva `Node.create` 不恢复图片/函数/缓存**（事实 12、13、25） | gen-paint 的 Paint 必须自包含（字体度量、图像已解析、无 URL 拉取），否则无法在 Node 中确定性回放并在浏览器"只接收已验证 Paint"。需要在规范中禁止 Paint 含运行时资源引用，并要求字体在 Layout 前完成度量。 |
| X11 | **身份：Fabric 靠 `toObject(propertiesToInclude)`/`customProperties` 白名单且警告"不要当数据仓库"；Konva `id` 全页唯一 + `name` 非唯一；Figma `id` 形如 `1:3` + `setPluginData`（≤100 kB）**（事实 14、27、40） | 三者都只有扁平 id，没有 gen-paint 的四元组身份。编辑器需把 (output ID, component call path, source node ID, occurrence key path) 作为节点数据保存，命中测试结果先映射到该四元组再匹配 Design + layout 快照；Konva 的 `id` 可直接承载序列化后的四元组字符串，但 Fabric 需显式加入序列化白名单。 |
| X12 | **缓存：Fabric 默认 `objectCaching`（浏览器）、缩放期间不刷新会模糊、zoom 时刷新；Konva `cache()` 的 `pixelRatio` 默认为 DPR**（事实 9、10、19） | 缓存位图与 DPR/缩放相关，不能进入 Design/Paint。若将来 Canvas 2D 后端使用缓存，缓存键必须包含 (Paint 版本, 缩放, DPR)，且命中测试不能用缓存位图（Konva 的 hit canvas 与 scene canvas 分离正是为此）。 |
| X13 | **CSS `transform`/`contain: paint`/`isolation: isolate` 都会创建 stacking context 与 containing block；`overflow: hidden` 仍可程序滚动**（事实 45–48） | gen-paint Frame 的 "clip + isolation" 对应 `contain: paint`（裁剪到 padding edge + stacking context + containing block），而非仅 `overflow: hidden`。需要在 Paint 中保证：Frame 内的混合模式/透明度只与 Frame 内内容交互（Normal/隔离语义），Frame 外的内容不受影响。 |
| X14 | **Konva `zIndex` 只相对父节点；Paint 是扁平有序序列**（事实 29） | gen-paint 把树形顺序扁平化为 Paint 顺序时，跨 Group/Frame 的 z 序必须由树的前序遍历唯一决定，编辑器不得用 Konva 的父内 `zIndex` 推断全局顺序。 |
