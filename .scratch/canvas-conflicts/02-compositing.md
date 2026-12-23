# 02 · 合成、不透明度、混合与裁剪 —— 主流画布系统核对笔记

> 调研日期：2026-12-22。目标：从一手来源核实 COMPOSITING / OPACITY / BLENDING / CLIPPING 在 Canvas 2D、SVG/CSS、PDF、Fabric.js、Konva、Figma、CSS 中的真实语义，并对照 gen-paint 模型（Design → Layout → Paint；isolated group 经离屏缓冲合成，opacity/1000；frame 裁剪 = save/path/clip/restore；文本以字形轮廓重放；目前仅有 SVG 编码器，isolated group 输出为 `<g opacity>`）。
>
> **来源等级标注**
> - `[P]` 一手来源，本次直接读取了页面/源码全文。
> - `[P-R]` 一手文本的第三方镜像/转载（原文逐字可读，但宿主非官方）。
> - `[U]` 未在一手来源中找到 / 未能直接读取原文（已注明原因）。
>
> 工具限制：`html.spec.whatwg.org/multipage/canvas.html` 整页过大，抓取工具只返回开头；后改为本地下载全文（`_src/canvas.html` → `_src/canvas.txt`）后逐条核对。Adobe 的 PDF Reference 1.4/1.7 PDF 官方链接已失效（404），ISO 32000-1 为付费标准，本次通过一份公开的中英双语转载读取条文原文（见第 3 节说明）。

---

## 1. Canvas 2D（WHATWG HTML Living Standard / MDN）

1. `[P]` **IDL、默认值与 drawing state**：`CanvasCompositing` mixin 只有 `globalAlpha`（默认 1.0）与 `globalCompositeOperation`（默认 `"source-over"`）；`CanvasFilters.filter` 默认 `"none"`；`CanvasState` 仅提供 `save()`/`restore()`/`reset()`，注释分别为 "push state on state stack"、"pop state stack and restore state"、"reset the rendering context to its default state"；`clip` 签名为 `clip(optional CanvasFillRule fillRule = "nonzero")` / `clip(Path2D path, optional CanvasFillRule fillRule = "nonzero")`。§4.12.5.1.3 "The canvas state"："Objects that implement the CanvasState interface maintain a stack of drawing states. Drawing states consist of: The current transformation matrix. The current clipping region. The current letter spacing, word spacing, fill style, stroke style, filter, global alpha, compositing and blending operator, and shadow color. …" 以及 "The rendering context's bitmaps are not part of the drawing state"。`globalAlpha` setter："If the given value is either infinite, NaN, or not in the range 0.0 to 1.0, then return."
   来源：https://html.spec.whatwg.org/multipage/canvas.html （§4.12.5.1 IDL 段，直接读取）

2. `[P]` **`globalAlpha` 按绘制操作生效，没有组不透明度**：MDN 定义 "specifies the alpha (transparency) value that is applied to shapes and images before they are drawn onto the canvas"；取值 0.0–1.0，越界值（含 `Infinity`/`NaN`）被忽略并保留旧值。MDN 示例明确说明叠加效果："With each new circle, the opacity of the previous circles underneath is effectively increased"——即每次 `fill()` 都独立与画布已有内容合成，重叠处会累加。
   来源：https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalAlpha

3. `[P]` **`clip()` 只能求交集，只能靠 `restore()` 撤销**：WHATWG "clip steps"："create a new clipping region by calculating the intersection of context's current clipping region and the area described by the intended path for path, using the fill rule indicated by fillRule. Open subpaths must be implicitly closed when computing the clipping region, without affecting the actual subpaths. The new clipping region replaces the current clipping region." 以及 "When the context is initialized, its current clipping region must be set to the largest infinite surface (i.e. by default, no clipping occurs)." MDN 补充："Clip paths cannot be reverted directly. You must save your canvas state using `save()` before calling `clip()`, and restore it once you have finished drawing in the clipped area using `restore()`." 支持 `nonzero`/`evenodd` 填充规则与 `Path2D`。
   来源：https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-clip ；https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/clip

4. `[P]` **Drawing model（§4.12.5.1.22）：每次绘制操作先渲染成无限透明位图，再乘 `globalAlpha`，再在裁剪区内合成到输出位图**："When a shape or image is painted, user agents must follow these steps, in the order given (or act as if they do): 1. Render the shape or image onto an infinite transparent black bitmap, creating image A … For shapes, the current fill, stroke, and line styles must be honored, and the stroke must itself also be subjected to the current transformation matrix. 2. Convert the image A to the context's color space. 3. Multiply the alpha component of every pixel in A by global alpha. … [filter → image B] [shadow → image C] … Composite B within the clipping region over the current output bitmap using the current compositing and blending operator." 以及 "When compositing onto the output bitmap, pixels that would fall outside of the output bitmap must be discarded." 注意 `fill()` 与 `stroke()` 是两次独立的绘制操作，各自生成一张 image A。
   来源：https://html.spec.whatwg.org/multipage/canvas.html#drawing-model

5. `[U]` **"裁剪区在设备空间被捕获（后续 transform 不改变已设置的 clip）"**：未在一手来源找到明文。已对 WHATWG canvas 全文检索 "clip" 与 "matrix/transform" 的同句组合，无结果；规范只说 clip steps 用 "the area described by the intended path" 求交集，且裁剪区属于 drawing state（随 save/restore 保存）。MDN 亦无此表述。本条按 unverified 处理（行为上可由 "clip 在调用时计算交集、之后只作为区域参与合成" 推出，但非明文）。

6. `[P]` **`globalCompositeOperation` 的 destination 是整张输出位图**：WHATWG："Objects that implement the CanvasCompositing interface have a global alpha value and a current compositing and blending operator value that both affect all the drawing operations on this object." "The current compositing and blending operator value controls how shapes and images are drawn onto the output bitmap, once they have had the global alpha and the current transformation matrix applied. Initially, it must be set to 'source-over'." 取值 "from the values defined in Compositing and Blending"。MDN 对 `"source-over"` 的描述是 "draws new shapes on top of the existing canvas content"，`destination-*` 系列作用于 "the existing canvas content"。Compositing and Blending Level 1 §4 规定取值为 `<blend-mode> | <composite-mode>`，§7 定义 backdrop 为 "the content behind the element … the result of compositing all previous elements"。Canvas 2D 中没有任何"组"原语（见第 1 条 IDL），因此不存在按组隔离的合成。另：`putImageData()` "ignore" 了 `globalAlpha`/`globalCompositeOperation`（像素整体替换）。
   来源：https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-globalcompositeoperation ；https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation ；https://www.w3.org/TR/compositing-1/ （§4、§7）

7. `[U]` **"获得 isolated group opacity 的唯一途径是离屏 canvas"**：未找到规范/官方文档的明文陈述；它是由第 1、2、6 条推导出的结论。旁证：Konva 官方文档与源码、Fabric 源码均用"先画进透明 canvas 再一次性合成"实现组不透明度（见第 4、5 节）。

8. `[P]` **`filter` 是逐绘制操作的滤镜**：MDN："provides filter effects such as blurring and grayscaling. It is similar to the CSS `filter` property and accepts the same values"，示例为设置 `ctx.filter` 后 `fillText`/`drawImage`；MDN 标注 "Limited availability"（非 Baseline）。
   来源：https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/filter

9. `[P]` **OffscreenCanvas 存在于标准中**：WHATWG 目录含 §4.12.5.3 "The `OffscreenCanvas` interface"、§4.12.5.3.1 "The offscreen 2D rendering context"，IDL 中 `CanvasImageSource` 包含 `OffscreenCanvas`，`transferControlToOffscreen()` 返回 `OffscreenCanvas`。详细语义本次未读取 → `[U]`。
   来源：https://html.spec.whatwg.org/multipage/canvas.html#the-offscreencanvas-interface

---

## 2. SVG / CSS Compositing（W3C Compositing and Blending Level 1、CSS Masking Level 1）

10. `[P]` **CSS 中"建立 stacking context"即"isolated group"**：§3.2 "Behavior specific to HTML"："Everything in CSS that creates a stacking context must be considered an 'isolated' group. HTML elements themselves should not create groups." 以及 "An element that has blending applied, must blend with all the underlying content of the stacking context that that element belongs to."
    来源：https://www.w3.org/TR/compositing-1/#csscompositingrules_CSS

11. `[P]` **SVG 元素默认是非隔离组；opacity 等五项特性强制隔离**：§3.3 "Behavior specific to SVG"："By default, every element must create a non-isolated group. However, certain operations in SVG will create isolated groups. If one of the following features is used, the group must become isolated: opacity; filters; 3D transforms (2D transforms must NOT cause isolation); blending; masking."
    来源：https://www.w3.org/TR/compositing-1/#csscompositingrules_SVG

12. `[P]` **"group opacity" 的定义**：§8 "Compositing Groups"："A compositing group is rendered by first compositing the elements of the group onto the initial backdrop. The result of this is a single element containing color and alpha information. This element is then composited onto the group backdrop. Steps shall be taken to ensure the group backdrop makes only a single contribution to the final composite." initial backdrop 定义："This will be the same as the group backdrop in a non-isolated group, or a fully transparent backdrop for an isolated group."；group backdrop 定义："the result of compositing all elements up to but not including the first element in the group"。
    来源：https://www.w3.org/TR/compositing-1/#groups （同文亦见 2015 CR：https://www.w3.org/TR/2015/CR-compositing-1-20150113/#groups）

13. `[P]` **"isolation" 的定义（§8.2 Isolated Groups）**："In an isolated group, the initial backdrop shall be black and fully transparent. In this instance, the initial backdrop is different than the group backdrop. The only interaction with the group backdrop shall occur when the group's computed color, shape and alpha are composited with it." §8.1 Group invariance："Adding or removing grouping with default attributes shall not show visual differences… When adding attributes to the group such as isolate, blending modes other than normal or Porter Duff compositing operators other than source-over, groups may no longer be invariant." §8.3：页面组是 isolated group，"composited with a backdrop color of white with 100% opacity"。
    来源：https://www.w3.org/TR/2015/CR-compositing-1-20150113/#isolatedgroups

14. `[P]` **隔离组内的 Porter-Duff 行为（§9.2）**："When compositing the elements within an isolated group, the elements are composited over a transparent black initial backdrop. If the bottom element in the group uses a Porter Duff compositing operator which is dependent on the backdrop, such as destination, source-in, destination-in, destination-out or source-atop, then the result of the composite will be empty."
    来源：https://www.w3.org/TR/2015/CR-compositing-1-20150113/#groupcompositing

15. `[P]` **`mix-blend-mode` 建立 stacking context 并只与所属 stacking context 混合**：§3.4.1 "Applying a blendmode other than normal to the element must establish a new stacking context. This group must then be blended and composited with the stacking context that contains the element." 示例："the opacity on the `<div>` element is causing the creation of a stacking context. This causes the creation of a new group so the image doesn't blend with the color of the `<body>`."
    来源：https://www.w3.org/TR/compositing-1/#mix-blend-mode

16. `[P]` **`isolation` 属性**：§3.4.2 "In SVG, this defines whether an element is isolated or not. For CSS, setting isolation to isolate will turn the element into a stacking context. By default, elements use the auto keyword which implies that they are not isolated. However operations that cause the creation of stacking context must cause a group to be isolated." 另："In CSS, a background image or the content of an img must always be rendered into an isolated group." "In SVG, mask always creates an isolated group."
    来源：https://www.w3.org/TR/compositing-1/#isolation

17. `[P]` **图形效果顺序**：§3.1 "The compositing model must follow the SVG compositing model: first any filter effect is applied, then any clipping, masking, blending and compositing." CSS Masking 1 §2 更具体："First the element is styled under absence of filter effects, masking, clipping and opacity. Then the element and its descendants are drawn on a temporary canvas. In a last step the following effects are applied to the element in order: filter effects, clipping, masking and opacity."
    来源：https://www.w3.org/TR/compositing-1/#compositingandblendingorder ；https://drafts.csswg.org/css-masking-1/#placement

18. `[P]` **SVG 2 的 Clipping/Masking/Compositing 章节已被移除**，`clip-path`/`clip-rule` 现由 CSS Masking Module 定义（SVG 2 只保留 Rendering 章中的合成规则）。
    来源：https://www.w3.org/TR/SVG2/masking.html ；https://drafts.csswg.org/css-masking-1/

19. `[P]` **`clip-path` 的语义：作用于元素及其全部后代，祖先裁剪取"累积交集"，后代无法"重置"**：CSS Masking 1 §5 "The clipping path restricts the region to which paint can be applied… This includes any content, background, borders, text decoration, outline and visible scrolling mechanism of the element to which the clipping path is applied, and those of its descendants. An element's ancestors may also clip portions of their content… What is rendered is the cumulative intersection." 以及 "A clipping path affects the rendering of an element. It does not affect the element's inherent geometry." 命中测试："Clipping does affect hit testing; there are no hits outside the clip region" 而 "Masking does not affect hit testing." `clip-path` 属性 `Inherited: no`，适用于所有元素（SVG 中为 container/graphics/use 元素）。
    来源：https://drafts.csswg.org/css-masking-1/#clipping-paths ；https://drafts.csswg.org/css-masking-1/#the-clip-path

20. `[U]` **`clipPath` 元素、`clip-rule`、`clipPathUnits`（clip path 的坐标系与 transform 行为）**：目录已确认在 CSS Masking 1 §6.1/§6.2，但正文在抓取截断之后，本次未读取。`fill-opacity`/`stroke-opacity` 与 `opacity` 的差异 likewise 未在本次直接读取 SVG 规范原文（CSS `opacity` 的组语义见第 7 节第 33 条）。

---

## 3. PDF 透明度（ISO 32000-1 §11.4、§11.6）

> 条款编号更正：ISO 32000-1 中 "Transparency Groups" 是 **§11.4**（11.4.5 Isolated Groups、11.4.6 Knockout Groups、11.4.7 Page Group）；**§11.6.6** 的标题是 "Transparency Group XObjects"（`/Group` 字典表 147 所在处）；**§11.3.7** 是 "Shape and Opacity"（11.3.7.2 "Source Shape and Opacity"），而非透明度组。Adobe PDF Reference 1.7 的对应章节为 §7.3.x（7.3.4 Isolated Groups、7.3.5 Knockout Groups、7.3.6 Page Group）。

21. `[P-R]` **透明度组的定义与三种 backdrop**：§11.4.1 "A transparency group is a sequence of consecutive objects in a transparency stack that shall be collected together and composited to produce a single colour, shape, and opacity at each point. The result shall then be treated as if it were a single object for subsequent compositing operations." §11.4.3："The group backdrop is the result of compositing all elements up to but not including the first element in the group. … The initial backdrop is a backdrop that is selected for compositing the group's first element. This is either the same as the group backdrop (for a non-isolated group) or a fully transparent backdrop (for an isolated group). … A conforming reader shall ensure that the backdrop's contribution to the overall result is applied only once."
    来源（公开双语转载，英文原文逐字）：https://hellowac.github.io/pdf-std-zh-cn/iso32000/c11/s4/ ；官方付费版 ISO 32000-1:2008；Adobe PDF Reference 1.7 全文镜像（未能直接读取）：http://archive.org/stream/pdfy-LbakZXpRDswUzRwe/PDF%20Reference%201.7_djvu.txt

22. `[P-R]` **Isolated group（§11.4.5）**："An isolated group is one whose elements shall be composited onto a fully transparent initial backdrop rather than onto the group's backdrop. The resulting source colour, object shape, and object alpha for the group shall be therefore independent of the group backdrop. The only interaction with the group backdrop shall occur when the group's computed colour, shape, and alpha are composited with it. In particular, the special effects produced by the blend modes of objects within the group take into account only the intrinsic colours and opacities of those objects; they shall not be influenced by the group's backdrop." 公式上仅增加初始化 "α₀ = 0.0 if the group is isolated"。另："a group that specifies an explicit blending colour space shall be an isolated group."
    来源：https://hellowac.github.io/pdf-std-zh-cn/iso32000/c11/s4/#1145-孤立团体

23. `[P-R]` **Knockout group（§11.4.6）与 isolated 的正交性**："In a knockout group, each individual element shall be composited with the group's initial backdrop rather than with the stack of preceding elements in the group. … A knockout group may be isolated or non-isolated; that is, isolated and knockout are independent attributes. A non-isolated knockout group composites its topmost enclosing element with the group's backdrop. An isolated knockout group composites the element with a transparent backdrop." §11.4.7：页面组 "shall be treated as an isolated group, whose results shall then be composited with a backdrop colour appropriate for the medium"（名义上为白）。
    来源：https://hellowac.github.io/pdf-std-zh-cn/iso32000/c11/s4/#1146-knockout-组 ；…/#1147-page组

24. `[P-R]` **`/Group` 字典的 `/I` 与 `/K`（表 147，§11.6.6）**：
    - `I`："(Optional) A flag specifying whether the transparency group is isolated (see 'Isolated Groups'). If this flag is true, objects within the group shall be composited against a fully transparent initial backdrop; if false, they shall be composited against the group's backdrop. Default value: false."
    - `K`："(Optional) A flag specifying whether the transparency group is a knockout group (see 'Knockout Groups'). If this flag is false, later objects within the group shall be composited with earlier ones with which they overlap; if true, they shall be composited with the group's initial backdrop and shall overwrite ('knock out') any earlier overlapping objects. Default value: false."
    - `S`：必需，"shall be Transparency for a transparency group"；`CS`：组混合色彩空间，"Ordinarily, the CS entry may be present only for isolated transparency groups (those for which I is true)"。
    来源：https://hellowac.github.io/pdf-std-zh-cn/iso32000/c11/s6/#1166-透明度组-xobjects

25. `[P-R]` **`Do` 运算符对透明度组 XObject 的处理**："If the transparency group is non-isolated (the value of the I entry in its group attributes dictionary is false), its initial backdrop, within the bounding box specified by the XObject's BBox entry, shall be defined to be the accumulated colour and alpha of the parent group or page… If the group is isolated (I is true), its initial backdrop shall be defined to be transparent." 进入组时图形状态被重置："the current blend mode in the graphics state shall be initialized to Normal, the current stroking and nonstroking alpha constants to 1.0, and the current soft mask to None." 组的形状 "the union of all objects painted into the group, clipped by the group XObject's bounding box"。多次 `Do`："each invocation shall be treated as a separate transparency group." 没有 `Group` 条目的普通 form XObject "shall not be subject to any grouping behaviour for transparency purposes".
    来源：https://hellowac.github.io/pdf-std-zh-cn/iso32000/c11/s6/#1166-透明度组-xobjects

26. `[P-R]` **非描边 alpha 常量 `ca` 兼作组不透明度**（§11.6.4.4）："The nonstroking alpha constant shall also be applied when painting a transparency group's results onto its backdrop." `CA`/`ca` 分别为描边/非描边 alpha 常量。
    来源：https://hellowac.github.io/pdf-std-zh-cn/iso32000/c11/s6/#11644-恒定形状和不透明度

27. `[P-R]` **单个对象内部不互相合成**（§11.6.2）："all of a given object shall be considered to be one element of a transparency stack. Portions of an object shall not be composited with one another, even if they are described in a way that would seem to cause overlaps (such as a self-intersecting path, combined fill and stroke of a path, or a shading pattern containing an overlap or fold-over)." 且 "All elementary objects shall have an intrinsic opacity q_j of 1.0. Any desired opacity less than 1.0 shall be applied by means of an opacity mask or constant."
    来源：https://hellowac.github.io/pdf-std-zh-cn/iso32000/c11/s6/#1162-指定源颜色和背景颜色 ；…/#11642-物体形状和不透明度

28. `[P-R]` **软蒙版/alpha 常量一次只作用于一个对象；要作用于多个对象必须定义成组**（§11.6.4.3 Note）："The current soft mask in the graphics state is intended to be used to clip only a single object at a time (either an elementary object or a transparency group). If a soft mask is applied when painting two or more overlapping objects, the effect of the mask multiplies with itself in the area of overlap (except in a knockout group)… To apply a soft mask to multiple objects, it is usually best to define the objects as a transparency group and apply the mask to the group as a whole."
    来源：https://hellowac.github.io/pdf-std-zh-cn/iso32000/c11/s6/#11643-蒙版形状和不透明度

---

## 4. Fabric.js（GitHub master 源码，2026-12；API 文档）

29. `[P]` **组不透明度按 `globalAlpha` 逐对象相乘，而不是作为组整体应用（无缓存时）**：
    - `getObjectOpacity()`："Return the object opacity counting also the group property" → `opacity *= this.group.getObjectOpacity()` 递归上溯。
    - `_setOpacity(ctx)`：`if (this.group && !this.group._transformDone) { ctx.globalAlpha = this.getObjectOpacity(); } else { ctx.globalAlpha *= this.opacity; }`
    - `render(ctx)`：`ctx.save(); this._setupCompositeOperation(ctx); … this.transform(ctx); this._setOpacity(ctx); this._setShadow(ctx); if (this.shouldCache()) { renderCache(); drawCacheOnCanvas(ctx) } else { drawObject(ctx, false, {}) } ctx.restore();`
    - `Group.drawObject`：依次 `obj.render(ctx)` 绘制子对象，最后 `this._drawClipPath(ctx, this.clipPath, context)`。
    来源：https://raw.githubusercontent.com/fabricjs/fabric.js/master/packages/core/src/shapes/Object/Object.ts ；https://raw.githubusercontent.com/fabricjs/fabric.js/master/packages/core/src/shapes/Group.ts

30. `[P]` **对象缓存把组变成"真隔离组"**：`shouldCache()`：`this.ownCaching = (this.objectCaching && (!this.parent || !this.parent.isOnACache())) || this.needsItsOwnCache()`；`needsItsOwnCache()` 在 `this.clipPath` 存在时返回 true；`Group.shouldCache()` 在任一子对象 `willDrawShadow()` 时放弃自身缓存。缓存时 `renderCache()` 把子对象画进 `_cacheCanvas`（各带自身 opacity），`drawCacheOnCanvas()` 用 `ctx.drawImage(this._cacheCanvas, …)` 把整张缓存画到父上下文，此时 `globalAlpha` 为组的不透明度。**结论：Fabric 的组不透明度语义取决于是否命中缓存**（命中：组整体 opacity；未命中：逐子对象 globalAlpha）。
    来源：同上 Object.ts / Group.ts

31. `[P]` **`globalCompositeOperation` 直接写入上下文**：`_setupCompositeOperation(ctx)`：`if (this.globalCompositeOperation) ctx.globalCompositeOperation = this.globalCompositeOperation;` → 对象的混合模式作用于画布（或缓存画布）上已有的一切，没有组级隔离。
    来源：同上 Object.ts

32. `[P]` **`clipPath` 是对"已合成的缓存图"做的 destination-in/out 蒙版，不是 canvas `clip()`**：`drawClipPathOnCache()`：`if (clipPath.inverted) ctx.globalCompositeOperation = 'destination-out'; else ctx.globalCompositeOperation = 'destination-in'; ctx.setTransform(1,0,0,1,0,0); ctx.drawImage(canvasWithClipPath, 0, 0);`。对 Group 而言 `drawObject` 先画完所有子对象再 `_drawClipPath`，因此组的 clipPath 裁掉的是整幅组图。API 文档对 `clipPath` 的描述："a fabricObject that, without stroke define a clipping area with their shape… the clipPath object gets used when the object has rendered, and the context is placed in the center of the object cacheCanvas"；`absolutePositioned`："Meaningful ONLY when the object is used as clipPath. if true, the clipPath will have its top and left relative to canvas, and will not be influenced by the object transform… WARNING this is beta"。
    来源：同上 Object.ts（`_drawClipPath`/`drawClipPathOnCache`）；https://fabricjs.com/api/interfaces/imageprops/ ；官方文章 https://fabricjs.com/clippath 现为 404

33. `[P]` **SVG 导出与画布渲染不一致**：`Group._toSVG()` 输出 `<g …>` 并通过 `getSvgStyles()` 写 `opacity: <opacity>;` —— 按 Compositing-1 §3.3，SVG `opacity` 是隔离的组不透明度；而 Fabric 画布端在无缓存时是逐子对象 globalAlpha。
    来源：同上 Group.ts

---

## 5. Konva（官方文档 + GitHub master 源码，2026-12）

34. `[P]` **官方 "Isolated Groups" 文档描述的默认行为**："By default a Konva.Group only organizes its children. When the group is drawn, every child is drawn directly onto the layer canvas: The group opacity is multiplied into each child, so you can see where the children overlap. A child with a globalCompositeOperation such as multiply or destination-out blends with everything already drawn on the layer, not just with its siblings." 推荐机制是 `isolated: true`（不是 cache/独立 layer）："An isolated group draws its children into a separate transparent canvas first. Then it puts the result on the layer in one step, applying its own opacity and globalCompositeOperation once. This works like isolation: isolate in CSS and opacity on an SVG <g>." 并注明 "Isolation requires Konva 10.7.0 or newer"。
    来源：https://konvajs.org/docs/groups_and_layers/Isolated_Groups.html

35. `[P]` **源码实现与代价**：`Group._drawChildNodes` 在 `isolated()` 且非自身缓存时：`canvas._prepareIsolationCanvas(rect)` → `surfaceContext._opacityRoot = this` → 子对象画到 surface → `context._applyOpacity(this); context._drawDeviceBuffer(surface)`。`Context._getOpacity` 在 `_opacityRoot` 下只累计到隔离根为止的 opacity。文档注释明确："The group opacity and globalCompositeOperation apply once to the completed image. Child blend modes and erasing affect only the content inside that canvas." "Buffers use conservative content bounds at the destination pixel ratio. Moving the buffer origin changes native edge coverage. A few edge pixels can differ substantially; isolation does not promise pixel-identical antialiasing."
    来源：https://raw.githubusercontent.com/konvajs/konva/master/src/Group.ts ；…/src/Context.ts

36. `[P]` **默认（非隔离）路径：opacity 逐节点相乘后写 `globalAlpha`**：`Node._getAbsoluteOpacity()`：`absOpacity = this.opacity(); if (parent && !parent._isUnderCache) absOpacity *= parent.getAbsoluteOpacity();`；`Context._applyOpacity()`：`setAttr('globalAlpha', absOpacity)`；`Shape.drawScene` 在绘制前调用 `context._applyOpacity(this); context._applyGlobalCompositeOperation(this);`。
    来源：https://raw.githubusercontent.com/konvajs/konva/master/src/Node.ts ；…/src/Shape.ts ；…/src/Context.ts

37. `[P]` **`globalCompositeOperation`**：Node 属性，默认 `'source-over'`，`Context._applyGlobalCompositeOperation()` 直接 `setAttr('globalCompositeOperation', op)`；`Container._drawChildren` 对容器设置 `hasComposition`（非自身缓存、非 source-over、绘制场景时）并在子对象绘制后 `restore()`。API 注释："globalCompositeOperation DOESN'T affect hit graph of nodes."
    来源：同上 Node.ts / Container.ts / Context.ts

38. `[P]` **Layer 是独立 canvas；clip 为容器级 `clip()`**：API 文档 "Layer constructor. Layers are tied to their own canvas element and are used to contain groups or shapes."；`clearBeforeDraw` 默认 true。Layer 继承 `Container` 的 `clip`/`clipX`/`clipY`/`clipWidth`/`clipHeight`/`clipFunc`。`Container._drawChildren`：`context.save(); … context.transform(绝对变换); context.beginPath(); clipFunc ? clipFunc.call(this, context, this) : context.rect(clipX||0, clipY||0, clipWidth, clipHeight); context.clip.apply(context, clipArgs); 逆变换; 绘制子节点; context.restore()`。`clipFunc` 可返回 `[Path2D, fillRule]`。官方教程："we can set the clipFunc property of a group, a layer" / "set the clip property of a group or a layer. Clipping regions are defined by an x, y, width, and height."
    来源：https://konvajs.org/api/Konva.Layer.html ；https://raw.githubusercontent.com/konvajs/konva/master/src/Container.ts ；https://konvajs.org/docs/clipping/Clipping_Function.html ；https://konvajs.org/docs/clipping/Clipping_Regions.html

39. `[U]` **Layer 自身 `opacity` 如何作用于 Stage**（推测为 canvas 元素的 CSS opacity）：`Layer.ts`/`Node.ts` 中未找到直接赋值 `style.opacity` 的代码，本次未核实。

40. `[P]` **单形状 fill+stroke 在半透明时自动走缓冲（"perfect draw"）**：`Shape._useBufferCanvas()`：`const isTransparent = !this._isUnderCache && opacity !== 1; if (hasFill && hasStroke && isTransparent) return true;`；注释 "it give better result when a shape has stroke with fill with some opacity"；`perfectDrawEnabled` 默认 true，API 注释 "If a shape has fill, stroke and opacity you may set perfectDrawEnabled to false to improve performance."
    来源：https://raw.githubusercontent.com/konvajs/konva/master/src/Shape.ts

41. `[P]` **`cache()` 即隔离组**：`cache()` 新建 `SceneCanvas`，置 `_isUnderCache = true` 后 `drawScene(cachedSceneCanvas, this)`，"descendants cached their opacity relative to this node while drawing"；`_drawCachedCanvas` 用 `context._applyOpacity(this); context._applyGlobalCompositeOperation(this); context.drawImage(canvas._canvas, …)` 一次性合成。
    来源：同上 Node.ts

42. `[U]` **`blendFunc`**：当前 master 源码（Node.ts/Shape.ts/Container.ts/Context.ts）中已无该属性，官方 API 文档中若仍列出应为已弃用项；本次未核实其文档描述。

---

## 6. Figma（Plugin API / REST API 文档，Help Center）

43. `[P]` **`opacity`**（GroupNode 与 FrameNode 文本相同）："Opacity of the node, as shown in the Layer panel. Must be between 0 and 1." 文档没有说明组不透明度是逐子层还是整体应用。
    来源：https://developers.figma.com/docs/plugins/api/GroupNode/ ；https://developers.figma.com/docs/plugins/api/FrameNode/

44. `[P]` **`blendMode` 与 `PASS_THROUGH`**："Blend mode of this node, as shown in the Layer panel. In addition to the blend modes that paints & effects support, the layer blend mode can also have the value PASS_THROUGH." `BlendMode` 类型："PASS_THROUGH" | "NORMAL" | "DARKEN" | "MULTIPLY" | "LINEAR_BURN" | "COLOR_BURN" | "LIGHTEN" | "SCREEN" | "LINEAR_DODGE" | "COLOR_DODGE" | "OVERLAY" | "SOFT_LIGHT" | "HARD_LIGHT" | "DIFFERENCE" | "EXCLUSION" | "HUE" | "SATURATION" | "COLOR" | "LUMINOSITY"；REST 文档注明 "PASS_THROUGH (only applicable to objects with children)"。
    来源：https://developers.figma.com/docs/plugins/api/BlendMode/ ；https://developers.figma.com/docs/plugins/api/GroupNode/ ；https://developers.figma.com/docs/rest-api/file-property-types/

45. `[P]` **`clipsContent`（仅 FrameNode）**："Whether the frame clips its contents. That is, whether layers inside the frame are visible outside the bounds of the frame." GroupNode 没有此属性。
    来源：https://developers.figma.com/docs/plugins/api/FrameNode/

46. `[U]` **Figma 组不透明度是否逐子层应用**：Help Center 文章 "The difference between frames and groups" 全文未提及 opacity；Plugin API 亦无说明。仅找到论坛/第三方说法（"group-level opacity treats the whole layer as a single element"），按 unverified 处理，不作为事实。
    来源：https://help.figma.com/hc/en-us/articles/360039832054-The-difference-between-frames-and-groups

---

## 7. CSS（css-color-4、css-contain-1、Compositing-1）

47. `[P]` **`opacity` 是对"元素及其后代"渲染结果的后处理，并作用于整个元素**：css-color-4 §3.3 "Opacity can be thought of as a postprocessing operation. Conceptually, after the element (including its descendants) is rendered into an RGBA offscreen image, the opacity setting specifies how to blend the offscreen rendering into the current composite rendering." 以及 "The resulting opacity is applied to the entire element, rather than a particular color." 计算值钳制到 [0,1]。
    来源：https://drafts.csswg.org/css-color-4/#transparency

48. `[P]` **`opacity < 1` 建立 stacking context 从而构成隔离组**：css-color-4 中"opacity 小于 1 时建立 stacking context"的句子位于抓取截断之后未直接读到 `[U]`；但 Compositing-1 §3.2（第 10 条）规定"一切建立 stacking context 的操作都是 isolated group"，且 §3.4.1 示例明确 "the opacity on the <div> element is causing the creation of a stacking context. This causes the creation of a new group" `[P]`。
    来源：https://www.w3.org/TR/compositing-1/#mix-blend-mode ；https://drafts.csswg.org/css-color-4/#transparency

49. `[P]` **`mix-blend-mode` + `isolation`**：见第 15、16 条（Compositing-1）。

50. `[P]` **`contain: paint`**：css-contain-1 §3.3 "Giving an element paint containment makes its principal box a paint containment box and has the following effects: 1. The contents of the element including any ink or scrollable overflow must be clipped to the padding edge of the paint containment box, taking corner clipping into account. … 3. The paint containment box creates a stacking context. 4. The paint containment box establishes an independent formatting context." 另：在 SVG 2 中 `contain` 只适用于"svg elements that have an associated CSS layout box"。
    来源：https://www.w3.org/TR/css-contain-1/#containment-paint ；https://www.w3.org/TR/css-contain-1/#contain-property

---

## 对 gen-paint 的冲突点

> 对照模型：Paint 是页面坐标下的扁平矢量 op 序列；元素可带 opacity；isolated group 先画入透明缓冲再以 opacity/1000 一次性合成；frame 可裁剪（save/path/clip/restore）；文本以字形轮廓重放；SVG 编码器把 isolated group 输出为 `<g opacity>`。

| # | 冲突/需适配点 | 依据 | 对 gen-paint 的含义 |
|---|---|---|---|
| C1 | **Canvas 2D 没有组原语**：`globalAlpha`/`globalCompositeOperation`/`filter` 全部逐绘制操作生效，重叠处会累加 | 第 1、2、6、7、8 条 | Canvas 后端实现 isolated group 必须自建离屏 canvas（Konva `isolated`/Fabric `cache()` 的做法）；不能靠 `globalAlpha`。 |
| C2 | **隔离 ≠ 裁剪**：SVG 中 `clip-path` 不产生隔离（只有 opacity/filter/masking/blending/3D transform 产生）；PDF 非隔离组的初始 backdrop 是父组/页面内容；Canvas `clip()` 只限制绘制区域，子元素的 blend 仍与画布上的一切混合 | 第 11、19、25、34 条 | gen-paint 中"frame 裁剪（save/clip/restore）"不能被当作隔离；若 frame 内元素使用非 normal 混合或 `destination-*`，Canvas 后端必须额外隔离，否则会与 frame 外内容混合。需在 Design/Paint 层明确 frame 的 isolation 是独立属性。 |
| C3 | **opacity < 1 在 SVG/CSS/PDF 中天然意味着隔离**（SVG `opacity` → isolated group；CSS opacity → stacking context；PDF 用 `ca` 作用于组结果） | 第 11、26、47、48 条 | gen-paint 的 `<g opacity>` 输出与 W3C 语义一致（隔离）；但 Canvas 后端若对"带 opacity 的 frame"仍直接 `globalAlpha` 逐子元素绘制，就会与 SVG 输出不一致。规则：元素/组 opacity<1 ⇒ 必须走缓冲。 |
| C4 | **Konva/Fabric 默认组不透明度是逐子元素相乘**（Konva："you can see where the children overlap"；Fabric 无缓存时 `globalAlpha *= opacity`），与 gen-paint 的隔离组模型相反 | 第 29、30、34、36 条 | 若在 Konva/Fabric 上实现预览，必须显式 `isolated: true`（Konva ≥10.7）或强制缓存（Fabric），并注意 Fabric 的语义随 `objectCaching`/子对象阴影而变化。 |
| C5 | **单个对象的 fill 与 stroke 不应互相合成**（PDF："Portions of an object shall not be composited with one another … combined fill and stroke of a path"）；但 Canvas 的 `fill()` 与 `stroke()` 是两次独立的绘制操作，各自 "Multiply the alpha … by global alpha" 后分别合成，重叠处会双重变暗；Konva 为此自动走缓冲（`perfectDrawEnabled`） | 第 4、27、40 条 | gen-paint 元素 opacity<1 且同时有 fill+stroke 时，Canvas 后端需按元素缓冲（或先在不透明缓冲中合成 fill+stroke 再整体以 alpha 合成），以匹配 PDF/SVG `opacity` 语义。注意单个 `fill()` 内自相交子路径按填充规则一次性成图，不会累加。 |
| C6 | **文本以字形轮廓重放时的重叠**：相邻/重叠字形在 `globalAlpha<1` 下会互相合成；PDF 对文本对象有专门的 "text knockout" 处理，并把单个对象视为一个透明度元素 | 第 27 条 | gen-paint 把文本展开为字形轮廓后，在 Canvas 后端会失去"文本是一个对象"的语义；应在 Paint 中保留文本 run 边界，或规定 opacity<1 的文本 run 整体缓冲。 |
| C7 | **裁剪只能求交集、只能 `restore()` 撤销**；祖先裁剪是"累积交集"，后代不能重置 | 第 3、19 条 | gen-paint 的 save/clip/restore 栈模型与 Canvas/CSS 一致；但"后代重置裁剪"在任何系统中都不存在，Design 层不得提供该能力。frame 嵌套裁剪 = 交集。 |
| C8 | **效果顺序固定：filter → clip → mask → opacity** | 第 17 条 | isolated group 的缓冲实现应先画子内容、再施加 frame 裁剪、最后以 opacity 合成；裁剪不应在 opacity 之前作用于背景。 |
| C9 | **非隔离的 destination-* / knockout 语义差异**：隔离组内底层元素使用 destination-* 会得到空结果（Compositing-1 §9.2）；PDF knockout (`/K`) 在 Canvas 中没有等价物，需靠缓冲实现 | 第 14、23 条 | gen-paint 若引入 blend/knockout，需明确隔离组内 `destination-*` 的结果，并在 Paint 层为 knockout 单独建模（不能映射到 `globalCompositeOperation`）。 |
| C10 | **隔离缓冲的反锯齿差异**：Konva 明示"isolation does not promise pixel-identical antialiasing"，缓冲原点移动会改变边缘覆盖 | 第 35 条 | gen-paint 以确定性像素为目标时，需固定缓冲的尺寸/原点/像素比对齐到整数微米网格，并在合规样例中接受边缘像素差异或规定确定性算法。 |
| C11 | **Fabric 的 SVG 导出（`<g opacity>`）与其画布渲染不一致** | 第 33 条 | 作为旁证：gen-paint 不能以 Fabric 画布渲染作为 `<g opacity>` 输出的参照；SVG 对照应以 Compositing-1 的隔离语义为准。 |
| C12 | **Figma 的 group/frame 默认 `PASS_THROUGH`（非隔离）且仅 frame 有 `clipsContent`**；组不透明度语义无官方说明 | 第 43–46 条 | 若从 Figma 导入：frame 的 `clipsContent` ↔ frame 裁剪；`PASS_THROUGH` ↔ 非隔离组；`NORMAL` ↔ 隔离组。组 opacity 的逐层/整体语义在 Figma 文档中未定义，导入时需作为待确认项。 |
| C13 | **`filter` 是逐操作而非逐组**（Canvas）；CSS/SVG 的 filter 作用于元素整体且强制隔离 | 第 8、11、17 条 | gen-paint 目前未提及 filter；一旦支持，Canvas 后端必须按组缓冲实现，不能靠 `ctx.filter`。 |

**未决/未验证项汇总**：WHATWG "裁剪区在设备空间捕获"（第 5 条，全文检索无此明文）；CSS Masking §6（`clipPath`/`clip-rule`/`clipPathUnits`）与 `fill-opacity`/`stroke-opacity` 原文（第 20 条）；Konva Layer opacity 的实现与 `blendFunc`（第 39、42 条）；Figma 组不透明度语义（第 46 条）；ISO 32000-1 条文来自公开转载而非 ISO/Adobe 官方文件（第 21–28 条，建议以付费版或 Adobe PDF Reference 1.7 §7.3 复核）。
