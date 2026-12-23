# 04 · 文本 / 图像 / 固有尺寸 —— 主流画布系统已核实事实

> 调研日期：2026-12-22。本文件由 lead 直接串行调研（并发代理多次触发限流，本课题两次中止后改为内联完成）。
> 事实来源：MDN（逐字转载 WHATWG/CSS 规范）、fabricjs.com API、konvajs.org API、W3C css-sizing-3、Fabric/Konva/Chromium/Mozilla 一手源码与文档。每条附 URL，`[U]` 表示未在一手来源逐字核对。

## 一、Canvas 2D 文本

1. `measureText()` 返回 `TextMetrics`：`width`（CSS 像素，计入当前字体）、`actualBoundingBoxLeft/Right`（对齐点到包围盒左右，Left 为正表示向左）、`actualBoundingBoxAscent/Descent`（实际墨迹上/下伸）、`fontBoundingBoxAscent/Descent`（所用字体全部包围盒）、`emHeightAscent/Descent`（em 方块上/下伸）、`hangingBaseline`、`alphabeticBaseline`、`ideographicBaseline`。所有距离均相对 `textBaseline` 指示的水平线。来源：https://developer.mozilla.org/en-US/docs/Web/API/TextMetrics
2. `textBaseline` 六值：`top`（em 方块顶）、`hanging`、`middle`、`alphabetic`（默认）、`ideographic`、`bottom`（包围盒底；"differs from the ideographic baseline in that the ideographic baseline doesn't consider descenders"）。来源：https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/textBaseline
3. `letterSpacing` 为 CSS `<length>` 字符串，默认 `0px`，对应 CSS `letter-spacing`；设非法值保持不变（Baseline 2025）。另有 `wordSpacing`。来源：https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/letterSpacing
4. 没有获取字形轮廓的 API：`measureText` 只给度量，`fillText` 只画最终像素；字形数据不可访问。Canvas 文本也不提供断行或段排版，逐行绘制由调用方负责。（由 1–3 的 API 形状归纳，无单独来源页）

## 二、Fabric.js 文本

5. `Textbox` 类注释原文："allows the user to resize the text rectangle and wraps lines automatically. Textboxes have their Y scaling locked, the user can only change width. Height is adjusted automatically based on the wrapping of lines."。来源：https://www.fabricjs.com/api/classes/textbox
6. `Textbox` 默认值：`minWidth: 20`、`dynamicMinWidth: 2`、`lockScalingFlip: true`、`noScaleCache: false`、`_wordJoiners: /[ \t\r]/`、`splitByGrapheme: false`。`dynamicMinWidth` 文档注释："Minimum calculated width of a textbox, in pixels. fixed to 2 so that an empty textbox cannot go to 0 and is still selectable without text."。来源：https://app.unpkg.com/fabric@6.5.3/files/dist/src/shapes/Textbox.mjs ；https://fabric5.fabricjs.com/docs/global.html
7. `Text` 默认 `lineHeight: 1.16`；`Textbox` 的 `caching`："Indicates whether internal text char widths can be cached"，默认 `true`。来源：https://fabric5.fabricjs.com/docs/fabric.Textbox.html
8. `splitByGrapheme`："Use this boolean property in order to split strings that have no white space concept. this is a cheap way to help with chinese/japanese"——无空白语言靠逐字拆分近似。来源：https://fabric5.fabricjs.com/docs/global.html
9. 字体必须先经页面 CSS 加载；官方 demo 警告字体未加载时缓存出错误度量（"wrong bounding boxes issues"），需 `clearFabricFontCache`。来源：https://www.fabricjs.com/demos/loading-custom-fonts/

## 三、Konva 文本

10. `Konva.Text` 参数：`wrap` 为 `"word" | "char" | "none"`（默认 word），`ellipsis` 默认 false 且 "That needs a fixed height or wrap=\"none\""；`width`/`height` 可设 `'auto'`，getter "will return calculated width, and not \"auto\""（高度 "takes into account multi-line text, line heights, and padding"）；`lineHeight` 默认 1；`align` 为 left/center/right/justify；`verticalAlign` 为 top/middle/bottom；`padding`；`fontSize` 以像素计；`fontFamily` 默认 Arial；`direction` 默认 inherit；`letterSpacing` 数字。来源：https://konvajs.org/api/Konva.Text.html
11. word 换行规则原文："In 'word' wrapping any word still can be wrapped if it can't be placed in the required width without breaks. Chinese and Japanese text can wrap between characters, but not before closing punctuation or after opening punctuation."——CJK 靠字符级回退而非 UAX 14。来源：https://konvajs.org/api/Konva.Text.html
12. `charRenderFunc`："The callback is invoked for each grapheme before drawing, except for RTL text… per-character rendering may disable native kerning/ligatures."——逐字变换破坏原生塑形。来源：https://konvajs.org/api/Konva.Text.html
13. `measureSize(text)` 返回 `{width, height}`，"That method can't handle multiline text"；`getTextWidth()` 为"pure text width without padding"。来源：同上

## 四、CSS 固有尺寸

14. 术语（css-sizing-3）：`max-content size` 为"given infinite available space"下的理想尺寸（inline 轴："the narrowest inline size it could take while fitting around its contents if none of the soft wrap opportunities within the box were taken"）；`min-content size` 为取全部软换行机会后的尺寸；`fit-content` = `clamp(min-content, stretch-fit, max-content)`。来源：https://www.w3.org/TR/css-sizing-3/#auto-box-sizes
15. `definite size`："can be determined without performing layout"；`indefinite` 的 available space "essentially infinite"；百分比按属性表 "relative to width/height of containing block"。来源：https://www.w3.org/TR/css-sizing-3/#terms ；#preferred-size-properties
16. 约束强度："the minimum size constraint is always the strongest constraint. Furthermore, the inner size is always floored at zero."。来源：https://www.w3.org/TR/css-sizing-3/#preferred-size-properties
17. replaced 元素固有尺寸来自"natural dimensions"（css-images-3），盒的 `preferred aspect ratio` "is its natural aspect ratio if it has one and is applied to its content box"。来源：https://www.w3.org/TR/css-sizing-3/#auto-box-sizes ；#constraints
18. Grid 的 fr 求值定义在 css-grid-1 §12.7.1 "Find the Size of an fr"。来源：https://www.w3.org/TR/css-grid-1/#algo-find-an-fr-size [U]（本次未逐字核对）
19. `aspect-ratio` 与 `min-width: auto`（基于内容的自动最小尺寸）分别定义于 css-sizing-4。来源：https://www.w3.org/TR/css-sizing-4/ [U]（本次未逐字核对）

## 五、图像

20. `object-fit` 五值（初始 `fill`）：`contain` 保比例放入（"letterboxed or pillarboxed"）、`cover` 保比例盖满（"the object will be clipped to fit"）、`fill` 不保比例拉伸、`none` 不缩放、`scale-down` 取 none 与 contain 中较小者；对齐用 `object-position`。来源：https://developer.mozilla.org/en-US/docs/Web/CSS/object-fit
21. `drawImage(image, sx, sy, sWidth, sHeight, dx, dy, dWidth, dHeight)`：源子矩形映射到目标矩形；负的 sWidth/sHeight/dWidth/dHeight "grow the sub-rectangle in the opposite direction, but pixels are always processed in the original direction and the image is not flipped"；图像无数据或任一边为零抛 `InvalidStateError`，null 图像抛 `TypeMismatchError`。来源：https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/drawImage
22. gen-paint 的 `<image preserveAspectRatio="none">` + `translate + scale` 编码（见 [src/paint.mjs](../../src/paint.mjs)）与 SVG `none`（"Scale the graphic content… non-uniformly if necessary such that the element's bounding box exactly matches the viewport rectangle"）一致。来源：https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/preserveAspectRatio

## 六、SVG

23. `preserveAspectRatio` = `<align> <meet|slice>`：`meet`（默认）保比例使整个 viewBox 可见；`slice` 保比例盖满 viewport；`none` 不保比例；九种对齐，默认 `xMidYMid`；适用于 `<svg> <symbol> <image> <feImage> <marker> <pattern> <view>`。来源：https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/preserveAspectRatio
24. SVG 无原生文本换行（多行需 `foreignObject` 或 `textLength` 手工换行）；`textLength`/`lengthAdjust` 与 `dominant-baseline` 见 SVG2 text.html。来源：https://www.w3.org/TR/SVG2/text.html [U]（本次未逐字核对）

## 七、浏览器文本栈

25. HarfBuzz 官方 README（gecko-dev 内嵌副本）："HarfBuzz is a text shaping engine. It primarily supports OpenType, but also Apple Advanced Typography. HarfBuzz is used in Android, Chrome, ChromeOS, Firefox, GNOME, GTK+, KDE, Qt, LibreOffice…"。来源：https://github.com/mozilla/gecko-dev/blob/e0e05140777a65b4c719d51fbea8d31e7942857d/gfx/harfbuzz/README.md
26. Chromium 2013 年计划文档："Harfbuzz is used for complex script shaping on Linux, Chrome OS and Android… Windows Chrome relies on Uniscribe for now… Mac Chrome relies on CoreText."；后续以 issue 40347481（"Switch to HarfBuzz for text shaping on Mac"）推进平台统一。来源：https://issues.chromium.org/issues/40331934 ；https://issues.chromium.org/issues/40347481
27. Blink 有 simple/complex 两条文本路径，目标是消除 simple 路径统一走 `hb_shape()`（"Eliminating Simple Text"）。来源：https://new.chromium.org/teams/layout-team/eliminating-simple-text/
28. Firefox 塑形经 `gfxHarfBuzzShaper.cpp`（gfx/thebes），直接读字体表并调用 HarfBuzz。来源：https://raw.githubusercontent.com/mozilla-firefox/firefox/main/gfx/thebes/gfxHarfBuzzShaper.cpp [U]（main 分支路径未逐字核对）

## 对 gen-paint 的冲突点

| # | 主流行为 | 冲突 / 适配 |
|---|---|---|
| T1 | Canvas 2D 文本按整串绘制、`measureText` 只给 CSS 像素度量、无字形数据（事实 1–4） | gen-paint 在 Layout 前用随包 HarfBuzz 完成塑形，Paint 以 `outline` 重放；Canvas 后端绝不调 `fillText`，否则度量（fontBoundingBox/actualBoundingBox 的 CSS 像素浮点）与 µm 整数几何不一致 |
| T2 | `textBaseline` 语义与字体相关（ideographic/bottom 差异，事实 2） | gen-paint 的 `baseline` 是行顶到基线的显式整数 µm，不依赖字体 hhea；Canvas 后端只需在正确 y 上画轮廓，无需选择 baseline 枚举 |
| T3 | Fabric `Textbox`：宽度可拖、Y 缩放锁定、高度随换行自动增长；`splitByGrapheme` 用逐字拆分近似 CJK；行度量缓存在 `caching` 里随字体加载时机出错（事实 5–9） | 编辑器手势需转成"改尺寸请求→重排"的源码补丁；CJK 断行必须走 UAX 14（gen-paint 已用 @cto.af/linebreak），不得复刻"cheap way"；字体必须在 Layout 前完成校验与度量 |
| T4 | Fabric `lineHeight` 默认 1.16、Konva 默认 1（倍数语义，事实 7、10） | gen-paint 的 `lineHeight` 是显式行带厚度（整数 µm）+ 行内 `baseline`，两个不同系统；导入倍数语义需换算，无隐式默认 |
| T5 | Konva `ellipsis: true` 静默截断并以 "…" 收尾（事实 10） | gen-paint 禁止静默截断（TEXT_OVERFLOW 报错）；若将来提供溢出指示，必须是显式声明属性而非默认行为 |
| T6 | Konva word 换行对 CJK 是"字符回退 + 收尾标点禁则"，非完整 UAX 14（事实 11） | gen-paint 的断行按 UAX 14 候选 + 簇边界；两者在临界宽度下结果不同，不能用 Konva 做回放验证 |
| T7 | Konva `charRenderFunc` 逐字绘制会禁用 kerning/连字（事实 12） | gen-paint 的 inline 只做整行水平缩放，不做逐字变换；需要逐字姿态时按"整段重新塑形"处理 |
| T8 | CSS max-content/min-content/fit-content/fr 的算法在无限可用空间、fallback（ICB）、strengthened min constraint 上有大量隐式规则（事实 14–19） | gen-paint 的 content/fr 需要显式定义：可用空间必须有限（无 ICB fallback）、最小值来自不可断单元测量、fr 遇未定父轴直接报错——比 CSS 更严格，因为无浏览器可以兜底 |
| T9 | `object-fit` 五值中 `none`/`scale-down` 不缩放、`object-position` 任意对齐（事实 20） | gen-paint 只有 stretch/contain/cover 且偏移固定 floor((目标−实际)/2)；导入 Figma/浏览器设计时需映射或报不兼容 |
| T10 | Canvas `drawImage` 允许负宽高、源矩形越界按规范裁剪（事实 21） | gen-paint 的 image op 只映射"完整像素矩形"，源矩形子集由 cover 的 clip + 已定位 image 表达，两者表达力等价但形态不同 |
| T11 | SVG `preserveAspectRatio` 有九种对齐 + meet/slice（事实 23）；gen-paint 的 vector.fit 只有 stretch/contain（居中） | 居中偏移向下取整的 gen-paint 规则对应 `xMidYMid meet` 的单一情形；导入带角落对齐的 SVG 时需显式扩展 fit 或拒绝 |
| T12 | 浏览器文本栈：HarfBuzz 塑形 + ICU 断行，且历史上有平台差异（Windows Uniscribe、Mac CoreText）（事实 25–28） | gen-paint 锁定随包引擎版本（vendor NOTICE）正是为了不随宿主变化；Canvas 后端共享同一字形轮廓即可跨平台一致，这也是不调 `fillText` 的根因 |
