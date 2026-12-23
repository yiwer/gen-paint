# 主流 Canvas 冲突梳理 · 坐标、合成、场景图与编辑

状态为 0.7 之后的设计评审稿，与[画布内核建模提案](canvas-model.md)配套。本文只记录 gen-paint 与主流画布系统之间的建模差异与适配结论，不修改 0.7 的兼容行为。

对照对象：Canvas 2D（WHATWG HTML 标准 2026-12 副本）、Fabric.js 6.9.1、Konva 10.x（含 10.7 的 `isolated`）、SVG 2 / CSS、Figma Plugin API 与帮助中心，以及 PDF 1.7 透明度（印刷对照）。每条事实附一手来源；Chrome 实测见[00-experiments.md](../.scratch/canvas-conflicts/00-experiments.md)，六份主源笔记见[.scratch/canvas-conflicts](../.scratch/canvas-conflicts/README.md)。

## 1　冲突的四种类型

| 类型 | 含义 | 处理位置 |
|---|---|---|
| 表示冲突 | 同一概念不同表示：分解变换与矩阵、中心与左上原点、px 与 µm | 编辑器适配层转换，不进 Design |
| 默认语义冲突 | 同名不同义：`visible`、`opacity`、`clip`、Group | Paint 显式写出语义，后端复现，不借库默认值 |
| 能力缺口 | 一方有、一方无：命中检测、混合模式、效果、布局 | 按[内核设计](architecture.md)的「新增原语须给出不能由现有组合表达的反例」决定是否入规范 |
| 架构错位 | 直接操作场景图与派生布局的区别：缩放即改尺寸、撤销存属性 | 编辑器只在 Design 上落补丁，禁止从 Paint 反推意图（[ADR 0001](adr/0001-portable-contracts.md)） |

## 2　坐标、原点与变换

| 编号 | 冲突 | 主流做法 | gen-paint 现状与处理 |
|---|---|---|---|
| C-01 | 位置指向对象的哪一点 | Fabric `left/top` 由 `originX/Y` 解释，默认 left/top，但自身矩阵恒绕中心构建、`centeredRotation` 默认 true；Konva `x/y` 对 Rect 是左上、对 Circle/Star 是中心（`_centroid`），`offset` 是旋转点；Figma `x` 恒等于 `relativeTransform[0][2]`，旋转相对左上 | 槽位 XY 与元素局部原点均为左上，默认枢轴左上、可选中心（[建模提案](canvas-model.md) §5）。导入时按来源形状换算；编辑器 UI 可显示「中心」，但存储只在矩阵中 |
| C-02 | 仿射矩阵的存放方式 | Fabric/Konva 只存分解参数（`angle, scaleX, scaleY, skewX, skewY, flip`），且合成顺序不同：Fabric 为 `R×S×SkewX×SkewY`，Konva 为 `R×Skew×S`；两者分解都强制 `skewY=0`、把翻转折进负缩放；Fabric 6 没有可赋值的 `transformMatrix`，只能经 `qrDecompose` 写回属性；Figma 存单位轴矩阵并另存 `rotation` | 提案的 `A` 是通用可逆仿射矩阵。需规定：**存储矩阵，分解只用于 UI**；导入按来源顺序重建 `A`；导出到 Fabric/Konva 接受 `skewY→0` 的折叠损失并拒绝不成立的分解 |
| C-03 | 父级链与 Group 是否为坐标父 | Fabric/Konva 为 `parent × local`；Figma 的 `relativeTransform` 跳过 Group/Boolean，以「容器父级」为参照 | 提案为 `parentToPage × T(slot) × T(offset+pivot) × A × T(−pivot)`，与 Fabric/Konva 一致；导入 Figma 需把组的变换并入子节点 |
| C-04 | 视口坐标与场景坐标 | Fabric 用独立 `viewportTransform`，场景 `aCoords` 不随 zoom 变；但 Fabric 5 的 `getBoundingRect()` 默认返回含视口的坐标，v6 才移除该参数。Konva 响应式推荐「固定虚拟尺寸 + Stage 缩放」，并明确「不要存缩放后的坐标」 | 与提案的「相机只进视图」一致。相机逆矩阵只用于命中；`getBoundingRect` 一类 API 只能包在适配层内，不能透出到编辑器业务代码 |
| C-05 | 单位、取整与设备像素比 | Canvas/CSS/Fabric/Konva 均为 CSS px 浮点；Fabric `enableRetinaScaling`、Konva `pixelRatio` 把设备像素比纳入后端；指针坐标要除以 Retina、再乘 CSS 缩放比 | 布局与 Paint 为整数 µm；`devicePoint = backingScale × camera × localToPage × localPoint`，设备变换只在后端出现。1 px ≈ 264.58 µm，屏幕上的边缘必然落在分数像素上，**取整只能在相机层做**（像素对齐是视图特性） |
| C-06 | 描边是否随缩放 | Canvas 的 `lineWidth` 随 CTM 缩放，实测 `scale(2,1)` 下水平线 10 px、竖线 20 px；Fabric `strokeUniform` 只抵消**对象**缩放（画布 zoom 仍放大描边）；Konva `strokeScaleEnabled=false` 把 CTM 重置为仅含像素比；SVG `vector-effect:non-scaling-stroke` 保持设备空间线宽；Figma Scale 工具会烘焙描边与模糊 | Paint 的描边是页面 µm 几何（[path 规范](../spec/path.md)），随相机缩放。非均匀缩放的描边不能用单一宽度表达（[建模提案](canvas-model.md) §5 已列）；相似变换可在生成 Paint 时把宽度乘进几何，非相似变换需转轮廓填充或拒绝。「非缩放描边」只属于编辑器的选框/手柄叠加层 |
| C-07 | 效果所在的坐标空间 | Canvas 的 `shadowOffsetX/Y`、`shadowBlur` 不受 CTM 影响（实测 `scale(1)` 与 `scale(4)` 外延同为 12 px）；Fabric、Konva 都手动把 zoom×retina×scale 乘进阴影参数 | 当前无阴影/滤镜。若增加，必须在规范中定义效果单位（页面 µm 还是设备像素）；Canvas 后端要显式换算，SVG 后端天然随用户单位缩放，两者行为不同 |
| C-08 | 变换是否改变布局 | CSS `transform` 不影响布局（只影响溢出）；Figma Scale 工具破坏性地缩放；Konva Transformer 改 `scaleX/scaleY`、不改 `width/height` | 提案的「旋转、等比缩放写局部视觉变换，不写回字号与约束」与 CSS/Konva 一致，与 Figma 的 Scale 工具相反。编辑器需区分「视觉缩放」与「改尺寸重排」两种手势 |
| C-09 | 裁剪的发生时刻与空间 | Canvas `clip()` 只与已有裁剪区求交、只能 `save/restore` 恢复；实测裁剪区在调用时固定，之后的 `translate` 不移动它；CSS Masking 的 `clip-path` 作用于元素及全部后代（累积交集）；SVG/Fabric 的裁剪是每对象的蒙版 | Paint 的 `clip` 是页坐标矩形、嵌套交集、离开子序列即恢复（[paint 规范](../spec/paint.md)），与 Canvas 语义一致；Canvas 后端须在**构建裁剪路径时**施加当时完整的 CTM |

## 3　合成、透明度与裁剪

| 编号 | 冲突 | 主流做法 | gen-paint 现状与处理 |
|---|---|---|---|
| C-10 | 组透明度 | Canvas 2D 没有组原语：`globalAlpha` 作用于每次绘制，实测逐元素 0.5 在重叠区为 192，离屏合成一次为 128；SVG `<g opacity>`、CSS `opacity`、PDF isolated group 都是隔离合成（PDF 的 `I` 标志默认 false，需显式置真）；Fabric 组在不缓存时逐子元素乘 alpha；Konva 10.7 起用 `isolated:true` 显式隔离，默认仍逐子元素；Figma 用 Pass through/Normal 控制 | Paint 的 `layer` 就是隔离组（[paint 规范](../spec/paint.md) §3）。Canvas 后端必须为每个 `layer` 建透明离屏缓冲、整体合成一次；缓冲范围取经变换与描边扩展的墨迹包围盒，并计入像素预算。SVG 的 `style="isolation:isolate"` 与 PDF 的 `I=true` 语义相同 |
| C-11 | 元素级填充与描边的合成 | Canvas 的 `fill()` 与 `stroke()` 是两次独立绘制，各乘一次 `globalAlpha`；PDF 规定同一对象的部分「不得彼此合成」，填充与描边是一个整体 | 当前 Paint 没有元素级 opacity（只有 `layer`），所以 0.7 不受影响。若按提案给元素加 `opacity`，**填充+描边必须先进元素缓冲**，否则半透明描边压在半透明填充上会双重变暗；Canvas 后端不能直接用两次 `globalAlpha` 绘制 |
| C-12 | 混合模式与背景隔离 | Canvas 的 `globalCompositeOperation` 与整张画布的背景混合（无组隔断）；SVG/CSS 用 `isolation` 隔断；PDF 用隔离组；Konva 默认子元素的混合会穿透到整个 Layer | 当前无混合模式。若引入，必须显式区分「隔离」与「穿透」两种组（PDF 的 `isolated` 与 `knockout` 是独立标志），并规定 `destination-*` 在离屏缓冲上的初始底板为全透明 |
| C-13 | 裁剪框是否同时是隔离边界 | Canvas 的 `clip()` 只裁剪、**不**隔离（子元素的混合仍穿透到外部）；CSS `contain:paint` 裁剪到 padding edge 的同时建立 stacking context（即隔离）；SVG 的 `clip-path` 只裁剪 | 保留两个独立属性：`clip` 与 `isolation`。编辑器不能因为用户「加了个裁剪框」就顺手隔离；反之亦然 |
| C-14 | 显示、隐藏与折叠 | CSS：`display:none` 移出盒树，`visibility:hidden` 保留布局但不绘制、不可聚焦，`opacity:0` 保留布局、仍响应指针与焦点；Konva：`visible=false` 不命中、`opacity=0` 仍命中；Figma：`visible` 与 `locked` 独立 | 提案已分三态：折叠槽（不参与布局、无间距）、隐藏元素（保留槽位、不绘制）、`opacity:0`（保留几何、仍生成透明组）。需补充：**隐藏元素不进入命中**（与 CSS/Konva 一致）、Paint 不为隐藏元素生成操作、Trace 仍记录几何 |

## 4　场景图语义与编辑模型

| 编号 | 冲突 | 主流做法 | gen-paint 现状与处理 |
|---|---|---|---|
| C-15 | Group、Frame、Layer 的语义 | Fabric 的 `Group` 有宽高和默认 `fit-content` 布局：增删、移动、缩放子对象都会重排并重新居中，且向父组冒泡；官方内置策略只有 `fit-content`、`fixed`、`clippath`。Konva 的 `Group` 是纯变换容器，`Layer` 各自独占一张场景 canvas 与一张命中 canvas。Figma 的 `GroupNode` 是语义分组、无填充无裁剪、边界随内容派生，`FrameNode` 才有 `clipsContent`、`fills`、`layoutMode` | 提案的 group（图层合并 + 联合变换 + 可选隔离，无布局）对应 Konva Group 与 Figma Group；frame（布局盒 + 可选裁剪/隔离）对应 Figma Frame。**Fabric Group 是反例**：若用它做编辑器，必须固定布局策略或绕过 LayoutManager，不能默认使用 |
| C-16 | 组是否参与布局与尺寸求解 | Figma 组没有自身约束，约束写在子节点上（`MIN/CENTER/MAX/STRETCH/SCALE`）；`layoutSizingHorizontal/Vertical` 的 `FIXED/HUG/FILL` 与提案的 fixed/content/fr 同义；但切换 `layoutMode` 会破坏性重排且不可逆（「移除自动布局不会恢复子节点原位置」） | 提案的 `HUG/FILL` 对应 `content/fr`，方向正确。差异在于 gen-paint 的布局是**确定性重算**：Layout 结果只读、永不回写子节点坐标，折叠/展开必须是可逆的源码补丁；Figma 的破坏性行为不能照搬 |
| C-17 | 缩放手势写到哪 | Figma `relativeTransform` 恒为单位轴、不用于缩放，尺寸用 `resize()`；Konva Transformer 改 `scaleX/scaleY`；Fabric 改 `scale`/`width` 取决于工具 | 编辑器把缩放手势翻译为「改尺寸请求 / 槽约束」或「局部视觉变换」两种源补丁之一，禁止写 `scale` 到节点属性；`boundBoxFunc` 一类回调只返回预览框 |
| C-18 | 直接操作与布局的关系 | Fabric/Konva 拖拽直接改 `x/y`；Figma 自动布局子节点忽略 `relativeTransform` 的平移分量 | 拖自由元素 → 改槽位；拖轨道内元素 → 改顺序或移到另一槽；拖分隔线 → 改固定值或显式重算比例（[建模提案](canvas-model.md) §5 的表）。编辑器不得把拖拽结果直接写成坐标 |
| C-19 | 身份与选择恢复 | Fabric 用 `toObject(['id'])` 白名单存扁平 id，并警告节点不该成为数据仓库；Konva `id` 全页唯一、`name` 非唯一；Figma `id` 形如 `1:3`，另有 `setPluginData`（私有、≤100 kB） | 三者都只有扁平 id。编辑器必须把（输出 ID、组件调用路径、源节点 ID、出现键路径）四元组存为节点数据，重排后按四元组恢复选择；命中结果先映射到四元组，禁止用绘制操作下标或父内 `zIndex` 反推 |
| C-20 | 撤销与历史 | Konva 官方建议：「历史保存在产生画布的数据模型里」「不要存 Konva 节点实例，存带稳定标识的纯数据」「一次用户动作只记一条」「大文档存可正向/反向应用的补丁」；Fabric 无官方撤销 | 与提案的「撤销保存源补丁」一致。补充：拖拽/缩放只在 `pointerup`/`dragend` 生成一条补丁；预览用临时场景图，提交时重编译或重排，失败回滚 |
| C-21 | 缓存的产物与失效 | Fabric `objectCaching` 默认开，按「对象缩放 × zoom × retina」光栅化，zoom 变即重建，超尺寸上限后降采样变糊；Konva 显式 `cache()`，`pixelRatio` 默认设备比，并提示「不要缓存简单形状」「缓存组而非每个形状」 | Paint 是纯矢量重放。后端可缓存 `Path2D`/轮廓与图像解码结果，**不能把组位图写回 Design 或 Paint**；隔离缓冲是每帧临时产物；若做位图缓存，键必须含（Paint 版本、相机缩放、DPR），且不得用于命中 |
| C-22 | 响应式缩放与描边 | Konva 推荐 Stage 缩放（描边随之变粗）；Figma Scale 工具烘焙描边与效果；CSS 用约束重排而非缩放 | 尺寸变化是 Layout 的输入（改画幅、改槽），重新排版；相机只改视图。需在规范中写明：Layout 重排时描边随声明的长度/比例变化，`contain` 时按较短比例缩放（[graphics 规范](../spec/graphics.md) 已如此）；视口缩放不改变任何 µm |
| C-23 | 序列化与环境依赖 | Fabric `loadFromJSON` 按 URL 取图、失败静默跳过，字体未加载会缓存出错误度量；Konva `toJSON` 只恢复属性，不含图片、函数与缓存；Figma 插件数据与节点树是宿主内部状态 | 与[标准](../spec/standard.md)一致：Paint 自包含（字形为轮廓、图像为内嵌字节、无运行时链接、无字体名）。适配器不得把字体家族名、图片 URL、缓存位图带入 Design/Paint |
| C-24 | 绘制顺序的表达 | Konva `zIndex` 只相对父节点；Figma `children` 是底到顶数组；Fabric 对象数组暗含顺序 | Paint 的层序 = 源树先序遍历的扁平序列。适配器不得把父内 `zIndex` 当全局序；重排要换序源码节点 |

## 5　文字、图像与固有尺寸

| 编号 | 冲突 | 主流做法 | gen-paint 现状与处理 |
|---|---|---|---|
| C-25 | 活文本与轮廓 | Canvas 2D 用 `fillText`，只能读 `measureText` 的 CSS px 度量（`actualBoundingBox*`、`fontBoundingBox*`、`emHeight*` 三类基准），没有取字形的 API；Fabric/Konva 依赖页面 CSS 字体；Konva `charRenderFunc` 逐字绘制会禁用 kerning/连字 | gen-paint 用随包 HarfBuzz 塑形、Paint 存轮廓（[publication 规范](../spec/publication.md)）。Canvas 后端绝不调 `fillText`；编辑器内的光标、IME、选词由源文本 + Trace 的字形/簇映射提供 |
| C-26 | 基线模型 | Canvas `textBaseline` 六值随字体变化（默认 `alphabetic`）；Fabric/Konva 用倍数 `lineHeight`（默认 1.16 / 1） | gen-paint 的 `lineHeight` 是行带厚度、`baseline` 是行顶到基线的整数 µm（[排版规范](../spec/typography.md)），不依赖字体 hhea/OS2；导入倍数语义时必须带字体换算 |
| C-27 | 自动尺寸与溢出 | Fabric `Textbox` 宽度可拖、Y 缩放锁定、高度随换行自动增长，`splitByGrapheme` 用逐字拆分近似 CJK；Konva `width/height='auto'` 返回计算值，`ellipsis:true` 截断加省略号；CSS 的 min-content/max-content/fit-content 在无限空间下 fallback 到初始包含块 | gen-paint 的 `content` 只返回给定约束下的自然需求，装不下报 `TEXT_OVERFLOW`，不缩字不截断（[排版规范](../spec/typography.md)）。**比 CSS 严格**：可用空间有限、无视口兜底；断裂候选按 UAX 14 且保留簇边界（[typography](../spec/typography.md) §从原文到一行），不复刻 Konva 的标点简化 |
| C-28 | 逐字变换与横向挤压 | Fabric 的 `scaleX/scaleY` 拉伸字形；Konva `charRenderFunc` 可能破坏连字；CSS `letter-spacing` 为 CSS 长度 | gen-paint 的 `inline` 在塑形后做整行水平缩放（`minScale/maxScale` 千分比、下限报 `INLINE_WIDTH`，[graphics 规范](../spec/graphics.md)），不逐字变换；视觉变换只允许相似变换 |
| C-29 | 图像适配与取景 | CSS `object-fit` 五值（含 `none`/`scale-down`）与任意 `object-position`；SVG `preserveAspectRatio` 九种对齐 + `meet/slice`；Canvas `drawImage` 允许负宽高与源矩形子集 | gen-paint 只有 `stretch/contain/cover`，偏移固定为居中向下取整（[publication 规范](../spec/publication.md)），`cover` 由「目标框 clip + 已定位 image」表达。导入 `none`/`scale-down` 或角落对齐时须显式扩展或拒绝 |
| C-30 | 采样过滤与设备差异 | Canvas `imageSmoothingQuality`、Fabric/Konva 滤镜均为运行时参数，跨设备结果不保证一致 | 规范把采样过滤留给输出设备（[publication 规范](../spec/publication.md) §Paint 增量）。跨后端像素向量必须避开图像缩放边缘或用容差；不能用图像采样结果证明几何正确 |
| C-31 | 浏览器文本栈的可变性 | Chromium/Blink 与 Firefox 均用 HarfBuzz 塑形，断行用 ICU；历史上 Chrome 的 Windows 走 Uniscribe、Mac 走 CoreText，后逐步统一 | gen-paint 锁定随包引擎版本（[vendor NOTICE](../src/vendor/NOTICE.txt)），正是为了让断行与字形不随宿主变化。Canvas 后端共享**同一份轮廓**即可跨平台一致——这是「不调 fillText」的根因，不是性能取舍 |

## 6　命中、选择与边界

| 编号 | 冲突 | 主流做法 | gen-paint 现状与处理 |
|---|---|---|---|
| C-32 | 命中容差的单位 | Fabric 把选择 `padding` 除以 `viewportZoom`，屏幕像素恒定；Konva `hitStrokeWidth` 默认等于 `strokeWidth`、`strokeHitEnabled` 已弃用；CSS `pointer-events` 可选 `fill`/`stroke`/`painted`/`bounding-box` | 命中容差与最小可点宽度属于编辑器/相机层（屏幕 px ÷ 相机缩放），不进 Design；Paint 不承载命中字段 |
| C-33 | 边界框有几种 | Konva `getClientRect` 默认含描边与阴影（可 `skipStroke/skipShadow`）；Figma `absoluteBoundingBox` 不含描边阴影、`absoluteRenderBounds` 含；Inkscape 分 geometric 与 visual 两种（本次未核一手页面） | gen-paint 已有三类雏形：布局盒、保守描边边界（[path 规范](../spec/path.md) 的 AABB+半笔宽）、`inkBounds`。规范需固定命名与用途：**布局用保守框、选择用旋转四边形（布局盒四角 × 矩阵）、命中用解析几何、AABB 只作初筛**；`inkBounds: Rect` 不能单独承担旋转对象的选框 |
| C-34 | 旋转对象的选框 | Fabric `calcCoords` 给四角，Konva Transformer 用带 `rotation` 的盒，都不是 AABB | 同 C-33：需要 `quad` 或 `layoutBox × matrix`；bbox 不能拿来做控制点 |
| C-35 | 隐藏/锁定对命中的影响 | Konva `visible=false` 不命中、`opacity=0` 仍命中；Figma `locked` 阻止选择拖动但可见；CSS `visibility:hidden` 不可聚焦 | 隐藏 → 不绘制、不可选；锁定 → 可显示、可选不可拖；`opacity=0` 是否可命中列为编辑器策略，但默认应与 Konva 一致（可命中），并在 Trace 标出 |
| C-36 | 裁剪影响命中 | CSS Masking 明示 clipping affects hit testing；Konva 的 `clipFunc`、Fabric 的 `clipPath` 各自实现 | 命中逆序检查祖先裁剪（[建模提案](canvas-model.md) §5 已写）；裁剪只求交，无「后代重置」 |
| C-37 | 命中对象的身份 | Fabric/Konva 的命中结果直接给场景节点；Konva 用颜色键回读像素 alpha，`globalCompositeOperation` 不影响 hit graph | 扁平 Paint 没有对象索引；选择由 Design + 布局快照重建并按四元组匹配（C-19）。像素命中可用 `Path2D` 的 `isPointInPath/isPointInStroke`，但结果必须映射回四元组 |

## 7　冲突矩阵

对照对象：Canvas 2D / Fabric.js 6 / Konva 10 / SVG·CSS / Figma。✓ 可直接映射；△ 有能力但默认、单位或坐标语义需适配；✗ 缺能力或语义相反，需要缓冲/绕行；— 不适用。只表示建模对照，不表示优劣。

| 维度 | Canvas 2D | Fabric | Konva | SVG·CSS | Figma |
|---|---|---|---|---|---|
| 隔离组透明度 | ✗ 无组原语 | ✗ 默认逐子，缓存时才整体 | △ `isolated` 需显式 | ✓ `opacity`/`<g>` | △ Pass through/Normal |
| Group / Frame 语义 | — | ✗ Group 默认 fit-content 重排 | ✓ Group 纯变换、Layer 分画布 | ✓ `<g>` 与 `contain:paint` | ✓ Group/Frame 分离 |
| 变换存储 | — 只有 CTM | ✗ 分解、无矩阵 | ✗ 分解、无矩阵 | △ 有矩阵但 `transform` 与 `transform-origin` 分开 | △ 单位轴矩阵 + `rotation` |
| 视口与场景分离 | ✓ CTM | ✓ `viewportTransform`（注意 v5 边界框） | ✓ Stage 缩放 | ✓ viewBox | ✓ 画布/页面坐标 |
| 描边随缩放 | ✗ 随 CTM | △ `strokeUniform` 只抵消对象缩放 | △ `strokeScaleEnabled` 可关 | △ `non-scaling-stroke` 可关 | ✗ Scale 工具烘焙描边 |
| 裁剪语义 | △ 只求交、设备空间捕获 | △ `clipPath` 是蒙版且强制缓存 | ✓ `save/clip/restore` | ✓ 累积交集 | ✓ `clipsContent` |
| 显隐三态 | — | △ `visible`/`opacity` | ✓ `visible`/`listening`/`opacity` | ✓ display/visibility/opacity | ✓ `visible`/`locked` |
| 命中容差 | — | △ 屏幕像素 padding | △ `hitStrokeWidth` | △ `pointer-events` 策略 | — |
| 文本：活文本或轮廓 | ✗ `fillText`，无轮廓 API | ✗ CSS 字体、缓存度量 | ✗ `fillText`、CSS 字体 | ✗ 活文本，无原生换行 | ✗ 活文本 |
| 增量重排与回写 | — | ✗ 拖拽即改属性 | ✗ Transformer 改 scale | — | ✗ 自动布局切换不可逆 |
| 缓存产物 | — | ✗ 默认对象缓存按 zoom/retina | △ 显式 `cache()` | — | — 宿主内部 |
| 自包含回放 | △ `drawImage` 需外部图像 | ✗ `loadFromJSON` 依赖 URL/字体 | ✗ `toJSON` 不含图片/函数 | △ 可含外链资源 | ✗ 插件数据属宿主 |

## 8　处理原则

1. **Paint 不变。** 扁平、页面 µm、有序、自包含、文字为轮廓。任何后端都是消费者，不能反向要求 Paint 保存场景树、字体名或 URL。
2. **Canvas 2D 后端要重建对象边界。** 每个 `layer` 一个透明离屏缓冲；元素进缓冲后再整体合成；`clip` 用 `save → 路径 → clip → restore` 且必须在调用时固定；相机与 DPR 只并进一次 CTM；路径在构建时就施加完整的 `localToPage × camera`；绝不调用 `fillText`。
3. **编辑器层承接差异。** 相机、命中容差、细线最小可点宽度、选框叠层、位图缓存、四元组身份、撤销补丁、手势到源补丁的翻译，全部在编辑器，不进 Paint。
4. **规范补丁要版本化。** 近期：明确的 transform 子树（仿射矩阵 + 精度 + 裁剪/描边规则）；显式 `hidden`/`locked` 语义；描边在重排与缩放中的规则。远期：混合模式时区分隔离与穿透；元素级 opacity 需元素缓冲；效果需定义坐标空间；`clip` 与 `isolation` 始终分开。
5. **验证向量至少覆盖：** 组透明 128/128（Chrome 已实测 192/128 反例）；裁剪在调用后被平移不变；非均匀缩放描边被拒绝或已转轮廓；轮廓文字与 `fillText` 在度量临界宽度下不同；重排后四元组命中稳定；不可逆矩阵拒绝交互变换。

## 9　证据与来源

主源笔记（每条含 URL 与逐字引文）：

- [00 实测](../.scratch/canvas-conflicts/00-experiments.md)：Chrome 159 四项试验，脚本 [canvas_probe.py](../.scratch/canvas-conflicts/experiments/canvas_probe.py)。
- [01 坐标与变换](../.scratch/canvas-conflicts/01-transforms.md)：Fabric 6.9.1 与 Konva master 源码、WHATWG/MDN、SVG/CSS、Figma（52 条）。
- [02 合成与裁剪](../.scratch/canvas-conflicts/02-compositing.md)：WHATWG、Compositing-1、CSS Masking/Contain、PDF 1.7、Fabric/Konva/Figma（50 条）。
- [03 命中与选择](../.scratch/canvas-conflicts/03-hit-testing.md)：Fabric/Konva/SVG/Figma（含两条未核项）。
- [04 文字与图像](../.scratch/canvas-conflicts/04-text-images-sizing.md)：MDN、Fabric/Konva API、CSS Sizing、HarfBuzz/Chromium（28 条）。
- [05 场景图](../.scratch/canvas-conflicts/05-scenegraph.md)：Fabric/Konva/Figma、CSS Display/Transforms/Contain（48 条）。

代表来源：[WHATWG Canvas 绘制模型](https://html.spec.whatwg.org/multipage/canvas.html#drawing-model)、[Compositing and Blending 1](https://www.w3.org/TR/compositing-1/)、[CSS Masking](https://drafts.fxtf.org/css-masking/)、[CSS Sizing 3](https://www.w3.org/TR/css-sizing-3/)、[Fabric Group 源码](https://github.com/fabricjs/fabric.js/blob/v691/src/shapes/Group.ts)、[Konva Isolated Groups](https://konvajs.org/docs/groups_and_layers/Isolated_Groups.html)、[Konva 撤销与重做](https://konvajs.org/docs/posts/canvas-undo-redo.html)、[Figma GroupNode](https://developers.figma.com/docs/plugins/api/GroupNode/)、[Figma FrameNode](https://developers.figma.com/docs/plugins/api/FrameNode/)、[Figma 节点属性](https://developers.figma.com/docs/plugins/api/node-properties/)。

局限：04 与 03 因并发代理触发配额，由本会话内联完成并按已读页面标注；03 的 Fabric `perPixelTargetFind`、Inkscape/Illustrator 容差设置未读到一手原文，均标为未核。试验只证明 Chrome 159 的指定采样点。本文是设计评审材料，不构成 0.7 兼容承诺；对现有规范的影响以 0.7 之后另行版本化的提案为准。
