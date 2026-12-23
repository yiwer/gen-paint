# 画布系统的坐标系与变换：已核实事实（01-transforms）

调研日期：2026-12-22。每条事实附来源 URL；引号为原文逐字摘录（英文）。标注说明：

- **[已核验]** 本次会话中读取了页面/源码原文。
- **[部分核验]** 规范页面过大、抓取被截断，只读到相关章节的 IDL/摘要或由官方实现代码佐证；具体差距在条目中注明。
- **[unverified]** 仅见于二级来源或搜索摘要，未读到一手原文。

缩写：Fabric 源码均指 GitHub tag `v691`（Fabric 6.9.1，`master` 已变为 v7 monorepo，`src/` 路径不存在）；Konva 指 `konvajs/konva` 的 `master`。

---

## A. Fabric.js 6.9.1：origin / 位置 / 旋转缩放中心 / 翻转

1. **[已核验]** `originX`/`originY` 默认值为 `'left'`/`'top'`；允许值 `TOriginX = 'left' | 'center' | 'right'`，`TOriginY = 'top' | 'center' | 'bottom'`；源码中标记为 `@deprecated please use 'center' as value in new projects`。
   来源：https://github.com/fabricjs/fabric.js/blob/v691/src/shapes/Object/defaultValues.ts ；https://github.com/fabricjs/fabric.js/blob/v691/src/shapes/Object/ObjectGeometry.ts
   引文：`originX: LEFT, originY: TOP`；`@param {TOriginX} [originX] Horizontal origin: 'left', 'center' or 'right'`。

2. **[已核验]** `left`/`top` 的含义是「按 `originX`/`originY` 解释的点在**父级**坐标平面中的位置」；`originX/Y` 只决定 `left/top` 指向对象的哪一个点，**不**改变旋转/缩放中心。
   来源：ObjectGeometry.ts（同上）
   引文：`getRelativeX()` — "x position according to object's {@link FabricObject#originX} property in parent's coordinate plane if parent is canvas then this property is identical to {@link getX}"；`getRelativeXY() { return new Point(this.left, this.top); }`；`getXY()` 在有 group 时用 `this.group.calcTransformMatrix()` 变换。

3. **[已核验]** 对象自身矩阵总是**绕对象中心**构建：`calcOwnMatrix()` 以 `getRelativeCenterPoint()` 作为 `translateX/Y` 调用 `composeMatrix`；与 `originX/Y` 无关。
   来源：ObjectGeometry.ts
   引文：`const center = this.getRelativeCenterPoint(), options = { angle, translateX: center.x, translateY: center.y, scaleX, scaleY, skewX, skewY, flipX, flipY }, value = composeMatrix(options);`

4. **[已核验]** `rotate(angle)` 的 "centeredRotation" 含义：设角度时临时把 origin 切到 center 再切回，因此 `centeredRotation=true` 时 `rotate()` 总是绕中心旋转。
   来源：https://github.com/fabricjs/fabric.js/blob/v691/src/shapes/Object/Object.ts
   引文："Sets "angle" of an instance with centered rotation" — `if (centeredRotation) { const { x, y } = this.getRelativeCenterPoint(); this.originX = CENTER; this.originY = CENTER; this.left = x; this.top = y; } this.set('angle', angle); ...`

5. **[已核验]** 交互变换时的锚点：`centeredRotation` 默认 `true`，`centeredScaling` 默认 `false`。按住 `centeredKey`（Alt）会**反转**是否居中；非居中时缩放锚点是被拖拽控制点的**对角/对边**。
   来源：https://github.com/fabricjs/fabric.js/blob/v691/src/canvas/SelectableCanvas.ts ；defaultValues.ts；https://github.com/fabricjs/fabric.js/blob/v691/src/controls/scale.ts
   引文：`_shouldCenterTransform` — `centerTransform = this.centeredScaling || target.centeredScaling`（scale 类动作）/ `this.centeredRotation || target.centeredRotation`（rotate）；`return centerTransform ? !modifierKeyPressed : modifierKeyPressed;`；`_getOriginFromCorner`：拖 `ml/tl/bl` 时 `origin.x = RIGHT`，拖 `tl/mt/tr` 时 `origin.y = BOTTOM`；scale.ts："if we are scaling by center, we need to double the scale" `scaleX *= 2`。

6. **[已核验]** `flipX`/`flipY` 是独立布尔值（默认 `false`），作为负号并入缩放矩阵；`scaleX/scaleY` 被保持为非负：设置负的 scale 会翻转 flip 并取正值。
   来源：Object.ts；https://github.com/fabricjs/fabric.js/blob/v691/src/util/misc/matrix.ts
   引文：`_set` — `if (key === SCALE_X && value < 0) { this.flipX = !this.flipX; value *= -1; }`；`createScaleMatrix(flipX ? -scaleX : scaleX, flipY ? -scaleY : scaleY)`。

## B. Fabric.js：矩阵合成顺序、分解、Group

7. **[已核验]** 合成顺序（列向量，右侧先作用于点）：`own = T(center) × R(angle) × S(±scaleX, ±scaleY) × SkewX × SkewY`。先缩放后斜切。
   来源：matrix.ts；defaultValues.ts
   引文：`composeMatrix` — `let matrix = createTranslateMatrix(translateX, translateY); if (angle) matrix = multiplyTransformMatrices(matrix, createRotateMatrix({ angle })); const scaleMatrix = calcDimensionsMatrix(options); ... matrix = multiplyTransformMatrices(matrix, scaleMatrix);`；`calcDimensionsMatrix = S × SkewX × SkewY`；defaultValues 注释 "see composeMatrix() to see order of transforms"。

8. **[已核验]** `multiplyTransformMatrices(a, b)` 语义为「a 是外层/父级，b 嵌套在其中」；`calcTransformMatrix()` = `group.calcTransformMatrix() × calcOwnMatrix()`，即 **父在左、子在右**。
   来源：matrix.ts；ObjectGeometry.ts
   引文："Multiply matrix A by matrix B to nest transformations"；`matrix = multiplyTransformMatrices(this.group.calcTransformMatrix(false), matrix);`

9. **[已核验]** `qrDecompose` 把任意 2×3 矩阵分解为 `{angle, scaleX, scaleY, skewX, skewY:0, translateX, translateY}`：`angle = atan2(b, a)`，`scaleX = sqrt(a²+b²)`（恒正），`scaleY = det/scaleX`（可负），`skewX = atan2(ac+bd, a²+b²)`，**`skewY` 恒为 0**。
   来源：matrix.ts
   引文：`skewY: 0 as TDegree`。

10. **[已核验]** Fabric 6 **没有**可赋值的 `transformMatrix` 属性（`ObjectGeometry.ts`、`Object.ts`、`InteractiveObject.ts` 中均无此属性；矩阵总是由属性 `calcOwnMatrix()` 推导）。给对象/组应用任意仿射矩阵的唯一途径是 `util.applyTransformToObject`，它先 `qrDecompose`，再写回 `angle/scaleX/scaleY/skewX/skewY` 并以 CENTER 原点设置位置；负缩放经 `_set` 转成 `flipX/flipY`。
    来源：https://github.com/fabricjs/fabric.js/blob/v691/src/util/misc/objectTransforms.ts
    引文：`const { translateX, translateY, scaleX, scaleY, ...otherOptions } = qrDecompose(transform) ... object.flipX = false; object.flipY = false; Object.assign(object, otherOptions); object.set({ scaleX, scaleY }); object.setPositionByOrigin(center, CENTER, CENTER);`

11. **[已核验]** Group 与子对象的组合是纯矩阵左乘；v6.9.1 的 `Group` 不重写 `calcTransformMatrix`，`LayoutManager` 只改子对象的 `left/top`。对象「进入」组时若 `removeParentTransform` 为真，用 `invert(group) × object` 把对象矩阵重表达到组局部；「退出」时用 `group × object`。组作为整体缓存，子对象通常不再单独缓存。
    来源：https://github.com/fabricjs/fabric.js/blob/v691/src/shapes/Group.ts
    引文：`applyTransformToObject(object, multiplyTransformMatrices(invertTransform(this.calcTransformMatrix()), object.calcTransformMatrix()))`；"Generally you do not cache objects in groups because the group is already cached."

## C. Fabric.js：视口、缩放、Retina、边界框、缓存

12. **[已核验]** `viewportTransform` 是「聚焦视口的 Canvas 2D 变换矩阵」，默认单位阵；`getZoom()` 返回 `viewportTransform[0]`；`setZoom(value)` 等价于 `zoomToPoint(new Point(0,0), value)`，即绕画布原点缩放并调整 `vpt[4]/[5]` 使该点不动；渲染时只调用一次 `ctx.transform(v...)`。
    来源：https://github.com/fabricjs/fabric.js/blob/v691/src/canvas/StaticCanvas.ts ；https://github.com/fabricjs/fabric.js/blob/v691/src/canvas/StaticCanvasOptions.ts
    引文："The transformation (a Canvas 2D API transform matrix) which focuses the viewport"；`zoomToPoint` — "the zoom centered around point meaning that following zoom to point with the same point will have the visual effect of the zoom originating from that point. The point won't move. It has nothing to do with canvas center or visual center of the viewport."；`renderCanvas` — "//apply viewport transform once for all rendering process"；`calcViewportBoundaries` 注释 "we don't support vpt flipping"。

13. **[已核验]** `enableRetinaScaling` 默认 `true`："When true, canvas is scaled by devicePixelRatio for better rendering on retina screens"；后端画布尺寸 = 逻辑尺寸 × `getRetinaScaling()`；指针坐标会除以 retinaScaling 再乘以 `upperCanvasEl.width / bounds.width` 的 CSS 缩放比。
    来源：StaticCanvasOptions.ts；StaticCanvas.ts；SelectableCanvas.ts
    引文：`getRetinaScaling() { return this.enableRetinaScaling ? getDevicePixelRatio() : 1; }`；`getPointer` — `pointer.x /= retinaScaling; ... return pointer.multiply(cssScale);`

14. **[已核验]** Fabric 6 的 `getBoundingRect()` **无参数**，始终返回「场景平面」（不含 viewportTransform）的轴对齐框；`aCoords` "never change with zoom or viewport changes"。Fabric 5 的 `getBoundingRect(absolute, calculate)`：`absolute=false`（默认）返回经 `viewportTransform` 变换并加 padding 的**视口坐标**（`lineCoords`），`absolute=true` 才返回不含视口的场景坐标。
    来源：ObjectGeometry.ts；https://github.com/fabricjs/fabric.js/blob/v5.3.1/src/mixins/object_geometry.mixin.js
    引文：v6 `getBoundingRect(): TBBox { return makeBoundingBoxFromPoints(this.getCoords()); }`；v5 "@param {Boolean} [absolute] use coordinates without viewportTransform"；v5 `calcLineCoords` 对 `aCoords` 逐点 `transformPoint(..., vpt)`。

15. **[已核验]** Fabric 明确区分「视口平面」与「场景平面」两种点：`getViewportPoint` 与 `getScenePoint`；指针到场景点用 `sendPointToPlane(pointer, undefined, viewportTransform)`。
    来源：SelectableCanvas.ts；https://github.com/fabricjs/fabric.js/blob/v691/src/canvas/Canvas.ts
    引文：`getViewportPoint` — "point existing in the same plane as the HTMLCanvasElement ... changes to the viewportTransform do not change the values of the point"；`getScenePoint` — "point existing in the scene ... changes to the viewportTransform do not change the values of the point, however, from the viewer's perspective, the point is changed."

16. **[已核验]** `objectCaching` 默认 `true`；`shouldCache()` = `(objectCaching && 父级未缓存) || needsItsOwnCache()`。缓存画布按 `zoomX = getTotalObjectScaling()`（= 对象缩放 × **画布 zoom** × retina）光栅化；zoom 一变 `zoomChanged` 即重新光栅化；超出 `maxCacheSideLimit/perfLimitSizeTotal` 时按比例调低 `zoomX`（变模糊）；绘制缓存时 `ctx.scale(1/zoomX, 1/zoomY)` 再 `drawImage`。
    来源：Object.ts
    引文：`getTotalObjectScaling() { ... return scale.scalarMultiply(zoom * retina); }`；`zoomChanged = this.zoomX !== zoomX || this.zoomY !== zoomY`；`_limitCacheSize` — `dims.zoomX /= width / x;`；`drawCacheOnCanvas` — `ctx.scale(1 / this.zoomX, 1 / this.zoomY);`

17. **[已核验]** 选择用 padding 在命中检测时**除以 zoom**（即屏幕像素恒定）；控制点用 `ctx.setTransform(retinaScaling, 0, 0, retinaScaling, 0, 0)` 绘制，不含 viewport；`oCoords` 存的是视口坐标。
    来源：SelectableCanvas.ts；https://github.com/fabricjs/fabric.js/blob/v691/src/shapes/Object/InteractiveObject.ts
    引文：`const padding = obj.padding / viewportZoom;`；`ctx.setTransform(retinaScaling, 0, 0, retinaScaling, 0, 0);`；`calcOCoords` — `startMatrix = multiplyTransformMatrices(vpt, positionMatrix)`。

18. **[已核验]** 导出 `toCanvasElement(multiplier)` 只放大 viewport（`newZoom = zoom * multiplier`），不改对象坐标。
    来源：StaticCanvas.ts
    引文：`newVp = [newZoom, 0, 0, newZoom, translateX, translateY]`，`translateX = (vp[4] - (left || 0)) * multiplier`。

## D. Fabric.js：`strokeUniform` 与阴影

19. **[已核验]** `strokeUniform` 默认 `false`；为 `true` 时描边**忽略对象自身的缩放**：描边前 `ctx.scale(1/scaling.x, 1/scaling.y)`，其中 `scaling = getObjectScaling()`（**不含画布 zoom**）；尺寸计算中描边改为缩放后加上（`postScalingStrokeValue`）。
    来源：Object.ts；ObjectGeometry.ts；defaultValues.ts
    引文：`_renderStroke` — `if (this.strokeUniform) { const scaling = this.getObjectScaling(); ctx.scale(1 / scaling.x, 1 / scaling.y); }`；`_getTransformedDimensions` — "// stroke is applied before/after transformations are applied according to `strokeUniform`"。

20. **[已核验]** 画布 zoom 下的描边宽度：缓存按 zoom 光栅化（事实 16），`strokeUniform` 只抵消对象缩放，因此**屏幕上的描边宽度 = strokeWidth × zoom**（无论 `strokeUniform` 与否）；zoom 变化触发缓存重绘，在缓存尺寸上限内保持清晰，超限后变糊。
    来源：Object.ts（事实 16、19 的同一代码路径推得）。

21. **[已核验]** Fabric 手动补偿 Canvas 2D 阴影不受 CTM 影响的事实：`shadowOffsetX = offsetX × vpt[0] × retina × objectScale`，`shadowBlur` 同样乘以 zoom×retina。
    来源：Object.ts
    引文：`multX = sx * retinaScaling`（`sx = canvas.viewportTransform[0]`）；`ctx.shadowOffsetX = shadow.offsetX * multX * scaling.x;`

## E. Konva：位置、offset、变换、边界框、描边与命中

22. **[已核验]** `x`/`y` 是节点相对父级的位置；但**几何原点因形状而异**：`Rect` 的 `_sceneFunc` 画 `context.rect(0, 0, width, height)`（x,y = 左上角）；`Circle` 画 `context.arc(0, 0, radius, ...)` 且 `Circle.prototype._centroid = true`，`Star` 同样 `_centroid = true`（x,y = 中心）。`getSelfRect()` 对 `_centroid` 形状返回 `x: -size.width / 2`。Ellipse 未在本次会话逐字核验。
    来源：https://github.com/konvajs/konva/blob/master/src/Node.ts ；https://github.com/konvajs/konva/blob/master/src/shapes/Rect.ts ；https://github.com/konvajs/konva/blob/master/src/shapes/Circle.ts ；https://github.com/konvajs/konva/blob/master/src/shapes/Star.ts ；https://github.com/konvajs/konva/blob/master/src/Shape.ts
    引文：Node "get/set node position relative to parent"；`getSelfRect` — `x: this._centroid ? -size.width / 2 : 0`。

23. **[已核验]** `offset` 语义："Offsets the default position and rotation point"；局部矩阵 `getTransform()` = `T(x, y) × R(rotation) × Skew(skewX, skewY) × S(scaleX, scaleY) × T(−offsetX, −offsetY)`（每次调用后乘，先斜切后缩放）；`rotation` 单位为度。
    来源：Node.ts；https://github.com/konvajs/konva/blob/master/src/Util.ts
    引文：`_getTransform` — `m.translate(x, y); m.rotate(rotation); m.skew(skewX, skewY); m.scale(scaleX, scaleY); m.translate(-1 * offsetX, -1 * offsetY);`；`Transform.multiply` — `this.m = this.m × matrix.m`。

24. **[已核验]** `getAbsoluteTransform(top)` = `parentAbs × local`（父在左），`top` 用于排除 `top` 及其祖先的变换；结果带缓存并在变换变更时失效。`getAbsoluteScale(top)` 通过 `transform.decompose()` 取 `scaleX/scaleY`；`getAbsolutePosition(top) = getAbsoluteTransform(top).point(this.offset())`。
    来源：Node.ts
    引文：`_getAbsoluteTransform` — `this.parent.getAbsoluteTransform(top).copyInto(at); return this._multiplyOwnTransform(at);`；`at.multiply(this.getTransform());`

25. **[已核验]** `Transform.decompose()`（QR 类）：`rotation = ±acos(a/r)`，`scaleX = r = sqrt(a²+b²)`，`scaleY = det/r`，`skewX = (ac+bd)/det`，`skewY = 0`。
    来源：Util.ts
    引文：`result.skewX = delta && (a * c + b * d) / delta; result.skewY = 0;`

26. **[已核验]** `getClientRect(config)`："Return client rectangle {x, y, width, height} of node. This rectangle also include all styling (strokes, shadows, etc). The purpose of the method is similar to getBoundingClientRect API of the DOM." 参数：`skipTransform`（不施加变换）、`skipShadow`、`skipStroke`、`relativeTo`（相对任一祖先节点）。示例：strokeWidth 4、offsetX 50、scaleY 2 的 100×100 矩形，`skipTransform` 得 `{x:-2, y:-2, width:104, height:104}`，默认得 `{x:-2, y:46, width:104, height:208}`。非缩放描边的 padding 会从「绘制它的画布」换算到目标坐标空间。
    来源：Node.ts；Shape.ts
    引文："Non-scaling stroke padding is converted from its drawing canvas to the requested coordinates. Cached strokes use the cache's coordinates; their pixels scale with the cached bitmap."

27. **[已核验]** `strokeScaleEnabled` 默认 `true`（"Text and TextPath always scale their stroke"）。为 `false` 时 `SceneContext._stroke` 在描边前执行 `setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)`——把 CTM 重置为仅含像素比，靠「路径在构建时已固定在画布空间」实现设备空间恒定线宽。
    来源：Shape.ts；https://github.com/konvajs/konva/blob/master/src/Context.ts
    引文：`if (!strokeScaleEnabled) { const pixelRatio = this.getCanvas().getPixelRatio(); this.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0); }`

28. **[已核验]** `strokeHitEnabled`（默认 `true`）已弃用，映射到 `hitStrokeWidth`：`true → 'auto'`，`false → 0`；关闭后描边不进入 hit canvas，命中区域缩小 `lineWidth / 2`，非闭合线条将不再响应事件。`hitStrokeWidth` 默认 `'auto'`（等于 `strokeWidth`），可设数值。
    来源：Shape.ts；Context.ts
    引文："**deprecated, use hitStrokeWidth instead!** ... In this case stroke will be no draw on hit canvas, so hit area of shape will be decreased (by lineWidth / 2)."；`HitContext._stroke` — `const strokeWidth = hitStrokeWidth === 'auto' ? shape.strokeWidth() : hitStrokeWidth;`

29. **[已核验]** Konva 命中检测基于颜色键：每个 `Shape` 分配唯一 `colorKey`，hit canvas 用该颜色填充/描边，`intersects(point)` 回读像素 alpha；`globalCompositeOperation` 不影响 hit graph。
    来源：Shape.ts；Node.ts
    引文："globalCompositeOperation DOESN'T affect hit graph of nodes."

30. **[已核验]** Konva 同样手动补偿阴影：`shadowOffsetX = offset.x × getAbsoluteScale().x × pixelRatio`，`shadowBlur × min(|scaleX|, |scaleY|)`。缓存 `cache()` 的 `pixelRatio` 默认为设备像素比。
    来源：Context.ts；Node.ts
    引文：`_applyShadow` — `const scaleX = scale.x * ratio, scaleY = scale.y * ratio; ... this.setAttr('shadowOffsetX', offset.x * scaleX);`

## F. Canvas 2D（WHATWG HTML 标准 + MDN + 官方实现）

31. **[已核验]** `setTransform(a,b,c,d,e,f)` "resets (overrides) the current transformation to the identity matrix, and then invokes a transformation described by the arguments"；`transform(a,b,c,d,e,f)` "multiplies the current transformation with the matrix described by the arguments"（即 `CTM' = CTM × M`，后乘；点为列向量 `(ax+cy+e, bx+dy+f)`）。WHATWG IDL 另有 `setTransform(optional DOMMatrix2DInit transform = {})` 与 `resetTransform()`。
    来源：https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/setTransform ；https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/transform ；https://html.spec.whatwg.org/multipage/canvas.html （IDL 部分）
    引文：MDN setTransform "This transformation matrix gets multiplied on the left of a column vector representing each point being drawn on the canvas"。

32. **[部分核验]** 规范 §4.12.5.1.8 原文（页面过大，本次仅从搜索摘要读到）："The current transformation matrix is applied to coordinates when creating the current default path, and when painting text, shapes, and Path2D objects ... The transformations must be performed in reverse order."
    来源：https://html.spec.whatwg.org/multipage/canvas.html#transformations

33. **[已核验]** 绘制状态包含：当前变换矩阵、当前裁剪区域、`lineWidth`、`shadowOffsetX/Y`、`shadowBlur` 等；位图不属于绘制状态；当前默认路径不属于绘制状态（因此 `restore()` 不恢复路径）。`reset()` 清空位图、清空当前默认路径、清空状态栈并把状态重置为初始值。
    来源：https://html.spec.whatwg.org/dev/canvas.html （§The canvas state）；https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/reset
    引文："Drawing states consist of: The current transformation matrix. The current clipping region. ..."；"To reset the rendering context to its default state: 1. Clear canvas's bitmap to transparent black. 2. Empty the list of subpaths in the context's current default path. 3. Clear the context's drawing state stack. 4. Reset everything that drawing state consists of to their initial values."

34. **[已核验]** `clip()` 只能求交："The previous clipping region, if any, is intersected with the current or given path to create the new clipping region."；"Clip paths cannot be reverted directly. You must save your canvas state using save() before calling clip(), and restore it". WebKit 实现把裁剪记入状态（`hasClip`）。
    来源：https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/clip ；https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/canvas/CanvasRenderingContext2DBase.cpp
    引文：WebKit `clipInternal` — `c->clipPath(path, toWindRule(windingRule)); modifiableState().hasClip = true;`

35. **[已核验]** 路径在构建时即固定于画布坐标空间，之后改变 CTM 不会移动已构建的路径；WebKit 为此在每次 CTM 变化时用旧变换再新逆变换重映射 `m_path`。命中检测 `isPointInPath` 把设备点用 `transform.inverse()` 映射到路径坐标空间再判断。
    来源：CanvasRenderingContext2DBase.cpp（同上）
    引文：`restore()` — `m_path.transform(state().transform); ... m_path.transform(*state.transformInverse);`；`resetTransform()` 同样先 `m_path.transform(state().transform)`；`isPointInPathInternal` — `auto transformedPoint = valueOrDefault(state.transform.inverse()).mapPoint(FloatPoint(x, y));`

36. **[已核验]** `lineWidth`："A number specifying the line width, in coordinate space units. Zero, negative, Infinity, and NaN values are ignored. This value is 1.0 by default." 规范描边算法在路径坐标空间中用长度为 `lineWidth` 的线段沿路径扫掠生成描边轮廓，因此描边随 CTM 缩放（非均匀缩放会扭曲描边）。
    来源：https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/lineWidth ；https://html.spec.whatwg.org/dev/canvas.html （§Line styles 的 trace 算法）
    引文："Create a new path that describes the edge of the areas that would be covered if a straight line of length equal to style's `lineWidth` was swept along each subpath in path"。

37. **[部分核验]** `shadowOffsetX/Y`、`shadowBlur` **不受 CTM 影响**：规范原文 "Their values are in coordinate space units. They are not affected by the current transformation matrix." / "(The units do not map to coordinate space units, and are not affected by the current transformation matrix.)" —— 本次会话 WHATWG 页面在 §4.12.5.1.19 之前被截断，未能直接读取该段；行为由三处官方实现佐证：Fabric `_setShadow`（事实 21）、Konva `_applyShadow`（事实 30）均手动乘以 zoom×retina×scale，WebKit 用 `platformShadowOffset` 单独处理。
    来源：https://html.spec.whatwg.org/multipage/canvas.html#shadows ；实现见事实 21、30。

38. **[已核验]** MDN：阴影只在 `shadowColor` 非全透明且 `shadowBlur`/`shadowOffsetX`/`shadowOffsetY` 至少一项非零时绘制；`Infinity`/`NaN` 被忽略。
    来源：https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/shadowOffsetX

## G. SVG / CSS Transforms

39. **[已核验]** SVG `transform` 属性："defines a list of transform definitions that are applied to an element and the element's children"；SVG 2 允许用于任何元素（含 `<svg>` 根）；作为 presentation attribute，CSS `transform` 属性优先级更高。
    来源：https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/transform

40. **[已核验]** `transform-origin` 的语义就是一对平移包裹："transform-origin: -100% 50%; transform: rotate(45deg)" 等价于 "transform-origin: 0 0; transform: translate(-100%, 50%) rotate(45deg) translate(100%, -50%)"；CSS 盒子默认原点为 center。
    来源：https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/transform-origin
    引文："In effect, this property wraps a pair of translations around the element's other transformations. The first translation moves the transform origin to the true origin at (0,0). Then the other transformations are applied ... Finally, the opposite translation is applied"；"By default, the origin of a transform is center."

41. **[已核验]** `transform-box` 决定 `transform`/`transform-origin` 的参考框：初始值 `view-box`；取值 `content-box`、`border-box`、`fill-box`（"The object bounding box is used as the reference box"）、`stroke-box`（描边包围盒）、`view-box`（最近的 SVG viewport / viewBox 坐标系）。MDN 示例：不设 `fill-box` 时 SVG 元素的旋转原点是「SVG 画布中心」。
    来源：https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/transform-box
    引文："transform-box: fill-box is used to make the transform-origin the center of the bounding box, so the rectangle spins in place. Without it, the transform origin is the center of the SVG canvas"。

42. **[unverified]** SVG 元素（无 CSS 布局盒）的 `transform-origin` 初始使用值为 `0 0`（CSS Transforms Level 1）。W3C TR 页面 https://www.w3.org/TR/css-transforms-1/ 过大未能读取到该段；Blink 的 `html.css` 中亦未找到对应规则。

43. **[已核验]** `vector-effect: non-scaling-stroke`："The element's drawn stroke width will be physically equal in size to its defined stroke width, even if the element has been scaled up or down in size due to transforms of either itself or its coordinate system."；MDN 示例中 `stroke-width=3` 的矩形被 `scale(2.3) rotate(23)` 后表观线宽约 17，开启后仍为 3。`non-scaling-size`、`non-rotation`、`fixed-position` 无实现、at-risk。
    来源：https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/vector-effect

44. **[已核验]** `getScreenCTM()`："represents the matrix that transforms the current element's coordinate system to the coordinate system of the SVG viewport for the SVG document fragment"，返回 `DOMMatrix`（a,b,c,d,e,f）。
    来源：https://developer.mozilla.org/en-US/docs/Web/API/SVGGraphicsElement/getScreenCTM

45. **[unverified]** SVG 描边在非均匀缩放下的行为（SVG2 painting.html 过大未读取）。旁证：Canvas 2D 描边轮廓在用户空间生成后随 CTM 变换（事实 36）；Konva 注释 "Gradient colors follow the inverse-transposed direction. Transforming the endpoints alone distorts them under skew or nonuniform scaling."（Context.ts）。

## H. Figma Plugin API 与帮助中心

46. **[已核验]** `x`："The position of the node. Identical to `relativeTransform[0][2]`."；auto-layout 子节点的 `x`/`y` 自动计算，设置无效。
    来源：https://developers.figma.com/docs/plugins/api/properties/nodes-x/

47. **[已核验]** `relativeTransform`："The position of a node relative to its **containing parent** as a Transform matrix. Not used for scaling, see `width` and `height` instead."；"The transform always has unit axes. That is, `sqrt(m00^2 + m10^2) == sqrt(m01^2 + m11^2) == 1`."；"container parent" 包括 canvas/frame/component/instance，**不包括** group 与 boolean operation；可通过 `m00..m11` 设置 skew，但 UI 不显示；auto-layout 子节点的 `m02/m12` 自动计算。
    来源：https://developers.figma.com/docs/plugins/api/properties/nodes-relativetransform/
    引文："it is **not** relative to its direct parent if the parent is a group or a boolean operation"。

48. **[已核验]** `rotation`："The rotation of the node in degrees. Returns values from -180 to 180. Identical to `Math.atan2(-m10, m00)` in the `relativeTransform` matrix. When setting `rotation`, it will also set `m00`, `m01`, `m10`, `m11`."；"The rotation is with respect to the top-left of the object. Therefore, it is independent from the position of the object. If you want to rotate with respect to the center (or any arbitrary point), you can do so via matrix transformations and `relativeTransform`."
    来源：https://developers.figma.com/docs/plugins/api/properties/nodes-rotation/

49. **[已核验]** `Transform` 类型是 3×3 仿射矩阵的前两行 `[[number, number, number], [number, number, number]]`，单位阵 `[[1,0,0],[0,1,0]]`，平移 `[[1,0,tx],[0,1,ty]]`，旋转 `[[cos, sin, 0], [-sin, cos, 0]]`；可视为三个向量：x 轴 `(t[0][0], t[1][0])`、y 轴 `(t[0][1], t[1][1])`、平移 `(t[0][2], t[1][2])`；`relativeTransform` 用法要求轴向量为单位向量但不必垂直。
    来源：https://developers.figma.com/docs/plugins/api/Transform/

50. **[已核验]** `absoluteBoundingBox`："The bounds of the node that does not include rendered properties like drop shadows or strokes. The x and y inside this property represent the absolute position of the node on the page."；`absoluteRenderBounds`："The actual bounds of a node accounting for drop shadows, thick strokes, and anything else that may fall outside the node's regular bounding box defined in `x`, `y`, `width`, and `height` ... This value will be `null` if the node is invisible."；`absoluteTransform`："The position of a node relative to its **containing page** as a Transform matrix."
    来源：https://developers.figma.com/docs/plugins/api/node-properties/

51. **[已核验]** 帮助中心（Scale 工具，快捷键 K）："Use the scale tool to proportionally resize layers and objects. This tool preserves aspect ratios and ignores constraints of any nested layers in order to scale them proportionally. Any blurs or strokes will scale as well."；缩放锚点由 Scale 面板的 anchor box 决定（"if the anchor point is set to center, the object's center stays put"）。
    来源：https://help.figma.com/hc/en-us/articles/360040451453-Scale-layers-while-maintaining-proportions

52. **[部分核验]** Plugin API `rescale(scale)`："This API function is the equivalent of using the Scale Tool from the toolbar"（搜索摘要，未逐页核验）。Selection/Move 工具（V）通过 `resize()` 改变 `width/height`，描边权重不随尺寸变化——该对比仅见于二级来源（figmachina.com），**[unverified]**；与 API 事实 47（变换不含缩放、`strokeWeight` 独立于 `width/height`）一致。

---

## 对 gen-paint 的冲突点

模型回顾：`localToPage = parentToPage × T(parentPadding + slotXY) × T(offset + pivot) × A × T(−pivot)`，列向量、默认左上 pivot、可选中心 pivot；Layout 为整数 µm 页面坐标；Paint 为页面坐标下的扁平操作序列；相机为仅视图变换，不得改变 µm 值。

1. **旋转/缩放中心默认值各系统不一致。** Fabric 默认绕**中心**旋转（`centeredRotation=true`，自身矩阵恒以中心为基点），Konva/SVG/Figma 默认绕**左上/offset**，CSS 盒子默认 `transform-origin` 为 `center`。gen-paint 默认左上 pivot 与 Konva/Figma 一致，但导入 Fabric 内容时必须把 pivot 映射为中心（或把中心旋转换算成左上 pivot 的 `A`），否则旋转结果错位。（事实 3–5、23、40、48）

2. **"位置"的含义与几何原点绑定方式不同。** Fabric 的 `left/top` 由 `originX/Y` 解释；Konva 的 `x/y` 对 `Rect` 是左上角、对 `Circle/Star` 是中心（`_centroid`）；Figma 的 `x` 恒为 `relativeTransform[0][2]`（盒子左上）。gen-paint 的 `slotXY` 是 frame 左上角，需在导入时按形状类型换算（如 Konva Circle 的 `x,y` 要减去 `radius`），并在 Paint 中始终把「中心」当作几何属性而非位置属性。（事实 2、22、46）

3. **仿射 A 的分解规范不统一，同一组 (scale, skew) 数字在 Fabric 与 Konva 产生不同矩阵。** Fabric 为 `R × S × SkewX × SkewY`（先缩放后斜切），Konva 为 `R × Skew × S`（先斜切后缩放）；两者的 decompose 都只产生 `skewX`（`skewY=0`）且把翻转折叠为负 `scaleY`。gen-paint 若只存通用 `A`，需规定：导入时按来源系统的顺序重建 A；导出到这些系统时按 QR 分解（接受 `skewY→0`、flip→负 scale 的折叠）；Fabric 6 无 `transformMatrix` 属性，只能经 `applyTransformToObject` 分解写入。（事实 7–10、23、25）

4. **父级链的组合顺序一致（父在左），但「组是否为坐标父」不一致。** Fabric/Konva 都是 `parent × local`（与 gen-paint 的 `parentToPage × …` 一致）；Figma 却规定 group/boolean 不是 container parent，其 `relativeTransform` 跳过组。gen-paint 的 frame/slot 层级更接近 Fabric/Konva；导入 Figma 时需把 group 的变换并入子节点。（事实 8、11、24、47）

5. **视图变换必须与场景坐标彻底分离。** Fabric 用独立 `viewportTransform` 只在渲染时 `ctx.transform` 一次，场景 `aCoords` 不随 zoom 改变；但 v5 `getBoundingRect()` 默认返回**视口坐标**（v6 才移除参数），是典型陷阱。gen-paint 相机应是单独的 page→screen 矩阵，所有命中/量测先用相机逆矩阵把指针变回页面坐标（Fabric `sendPointToPlane(pointer, undefined, viewportTransform)`、Konva `_checkTarget` 同理），Layout/Paint 永不写入相机。（事实 12、14、15）

6. **zoom 下的缩放锚点语义。** Fabric `setZoom` 绕画布原点缩放，`zoomToPoint` 保持指定点不动；导出 `toCanvasElement(multiplier)` 只放大 viewport。gen-paint 相机若支持「绕指针缩放」，需按 `zoomToPoint` 方式同时调整平移分量，且不得触碰 µm。（事实 12、18）

7. **Retina/像素比与指针换算。** Fabric 后端画布 = 逻辑尺寸 × devicePixelRatio，指针除以 retina 再乘 CSS 缩放比；Konva 用 `pixelRatio`。gen-paint Canvas 2D 后端应把 `devicePixelRatio × 相机` 一并放进 CTM，并把 `lineWidth` 等以页面单位定义的量保持不变。（事实 13、23、30）

8. **描边是否随缩放变化需显式建模。** Canvas 2D `lineWidth` 随 CTM 缩放（非均匀缩放扭曲）；Fabric `strokeUniform` 只抵消对象缩放、zoom 仍放大描边；Konva `strokeScaleEnabled=false` 与 SVG `non-scaling-stroke` 则保持**设备空间**恒定线宽；Figma Scale 工具会缩放描边与模糊。gen-paint 是印刷导向，Paint 中描边应以页面 µm 定义并随相机缩放（与 Fabric 默认一致）；编辑器的选框/控制点等「非缩放描边」必须在屏幕空间单独绘制，不能复用 Paint 操作。（事实 19、20、27、36、43、51）

9. **缓存与清晰度。** Fabric `objectCaching` 按「对象缩放 × zoom × retina」光栅化并在 zoom 变化时重绘，超限后降采样变糊；Konva 缓存需显式 `cache()` 并可设 `pixelRatio`。gen-paint 若在编辑器中缓存组/帧的位图，应以相机缩放为缓存分辨率并在 zoom 变化时失效，缓存只是视图层产物，不得写回 Paint。（事实 16、26）

10. **阴影不受 CTM 影响。** Canvas 2D 的 `shadowOffset/Blur` 不随 CTM 变换，Fabric/Konva 都手动乘以 zoom×retina×scale 补偿。gen-paint 若将来增加阴影/效果，应在页面单位中定义，Canvas 2D 后端需按相机缩放手动换算；SVG 后端则天然随用户单位缩放。（事实 21、30、37）

11. **裁剪只能求交且不可撤销。** Canvas 2D `clip()` 与已有裁剪区求交，只能靠 `save/restore` 恢复；裁剪区属于绘制状态。gen-paint 的 isolated group（离屏缓冲）与 Canvas 2D 的 `save → 离屏绘制 → restore` 模式对应；若引入 frame 裁剪，需接受「嵌套裁剪=交集」语义，反转/替换裁剪只能通过合成（如 Fabric `inverted` 用 `destination-out`）实现。（事实 33、34）

12. **路径在构建时固定，CTM 变化不移动已构建路径。** 这是 Konva 非缩放描边（重置 CTM 后描边）可行的前提，也意味着 Canvas 2D 后端回放 Paint 操作时，必须在「构建路径时」就施加完整的 `localToPage × 相机`，而不是先建路径再变换。（事实 32、35、27）

13. **`reset()` 会清空位图、路径与状态栈。** 后端若复用上下文重绘一帧，可用 `reset()`，但要重新设置相机、像素比与所有样式；`save/restore` 不恢复当前路径。（事实 33）

14. **transform-origin 的包裹形式与 gen-paint 的 `T(offset+pivot) × A × T(−pivot)` 同构**（MDN 明示等价于 `translate(pivot) ... translate(−pivot)`），但 CSS 的参考框由 `transform-box` 决定（`view-box`/`fill-box`/`stroke-box`）。gen-paint 的 pivot 以 frame 盒为参考（相当于 `fill-box`+左上），导入 SVG/CSS 时要把 `transform-origin` 百分比按对应参考框换算为页面 µm。（事实 40、41、42）

15. **命中模型需决定容差单位。** Fabric 把选择 padding 除以 zoom（屏幕像素恒定），控制点不含 viewport 绘制；Konva 的 `hitStrokeWidth`/`strokeHitEnabled` 允许命中描边与可见描边分离，并用颜色键回读像素。gen-paint 目前无命中模型：应规定命中区域以页面 µm 定义（随 zoom 缩放）还是屏幕像素（需除以相机缩放），并为细线提供最小可命中宽度（类似 `hitStrokeWidth`）。（事实 17、28、29）

16. **文本以字形轮廓回放 vs 字体依赖。** Fabric/Konva 用 `fillText` 依赖运行时字体，Konva 还规定 "Text and TextPath always scale their stroke"；gen-paint 把文本回放为字形轮廓，与这些系统的描边/命中规则不直接对应，交换时需先轮廓化。（事实 27）
