# 出版配置 0.2

0.3 继承本页，以[编辑出版配置](editorial.md)为增量。

[标准](standard.md) · [作者 Schema](design-0.2.schema.json) · [绘制 Schema](paint-0.2.schema.json) · [资源](resources.md) · [文字](typography.md) · [路径](path.md)

## 设计增量

`design/0.2` 必须带 `resources`，没有外部资源时给空对象。先快照并验证文档封套和类型，再按资源声明校验全部字节，随后检查节点、作用域和输出依赖。计划复用期间资源不变。换字节必须重新建立计划。`link` 阶段的路径指设计中的资源声明。

`story`、`image` 和 `path` 都是普通节点，有全局唯一 ID 和可选 `when`，可以放在组、背景、重复体和网格内。条件为假仍做静态检查，执行时不求值内部属性。路径原点与填充、图框位置和尺寸、图片 ID、文字和字色均支持相应类型的 CEL 绑定。其余新字段为字面量。输入类型及表达式能力保持 0.1，禁止读资源字节、其他行或当前排版结果。

### 图片

`image` 给出 `asset,x,y,width,height,fit`。引用只能命中清单内的 image。固定 ID 在编译时检查，表达式的结果在求值时检查。目标框在局部坐标内，必须完全位于父盒，Trace 以母画布坐标记 `imageBox`。

| fit | 几何规则 |
|---|---|
| `stretch` | 完全占满目标框 |
| `contain` | 按源像素宽高比取能放入目标框的最大缩放。非约束边向下取整且至少 1 µm |
| `cover` | 保证覆盖目标框的最小缩放。非约束边向上取整，生成一个目标框 clip 包含一条已定位 image |

两轴偏移均为 `floor((目标长度−实际长度)/2)`。单边超过 10000000 µm 拒绝。960 × 1280 的图片放入 10000 µm 正方形，contain 居中得 7500 × 10000，cover 高 13334，顶部偏移 −1667。分窗必须同时平移裁剪框和子图。

## Paint 增量

`paint/0.2` 只有 `version,assets,outlines,pages`。两个资源表必填，键均为至多 128 字符的 ASCII 标识符。绘制端独立校验表内容、引用、几何和总预算。0.1 的矩形、圆、透明组、裁剪和合成顺序保持原义。

- `assets` 存放[已验证的图片字节](resources.md)。`{op:"image",asset,x,y,width,height}` 将完整像素矩形映射到指定边界。禁止再算 fit。采样过滤由输出设备决定。
- `outlines` 存放以字形原点为零的整数路径命令数组。`{op:"outline",ref,x,y,fill}` 将该轮廓平移至原点坐标，按 nonzero 规则填充纯色。轮廓按字体 ID、字号、字形 ID 在调用内共享。操作只引用表内的局部名称，名称本身无跨文档含义。重放无需原始字体、原文或引擎。
- `{op:"path",commands,fill,fillRule,stroke?}` 是[已决路径](path.md)。不同于共享轮廓，所有命令直接给出页坐标。路径及字形均先在母画布定位，分窗只平移操作或路径点。
- SVG 每页独立。每页只写该页操作实际引用的定义。已决图片嵌入 data URI，字形复用路径。重放不接受外链。轮廓文字无法直接搜索，编辑或辅助阅读需保留源与映射。

## 资源与工作预算

继承[基础上限](design.md)和[资源上限](resources.md)。以下数值由同一次 compose 的所有输出共享。

| 计量 | 上限 |
|---|---|
| 单个 story 的 UTF-16 单元 | 64000 |
| 塑形 | 输入原文长度加每次送入引擎的选中长度及返回字形数，累计 500000 |
| 尝试的行带 | 50000，含被遮挡的带 |
| 绘制操作 | 50000，含容器及分窗副本 |
| 路径命令 | 200000，含普通路径各副本和各唯一轮廓。布局试排过的唯一轮廓也扣预算。每条路径 2 至 8192 |
| 轮廓表 | 最多 50000 项。只交付用到的轮廓 |
| SDK 导出 SVG | 每次编码的页所引用的图片 base64 长度与轮廓命令数 × 64 之和最多 96 Mi，页内去重。该值是预估成本。见[长书分批导出](editorial.md#长书导出) |

超限分别报 `TEXT_LIMIT / SHAPE_LIMIT / LINE_LIMIT / OP_LIMIT / PATH_LIMIT / PAINT_LIMIT / SVG_LIMIT`。Paint 表或操作的引用不成立报 `PAINT_REFERENCE`。文件还需符合[传输解码边界](decode.md)。字体表的结构预检不替代宿主对不可信二进制的隔离。

## 验证

从项目根运行，输出目录须没有同名文件。

```sh
npm test
node examples/publication.mjs out/folio
python -B conformance/verify-publication.py out/folio
python -B conformance/verify-publication.py out/folio --schemas --chrome
uv run --with uharfbuzz==0.57.0 python -B conformance/verify-shaping.py
```

第三步只需 Python 标准库。第四步另需 jsonschema、Playwright 和 Chrome。最后一步使用独立的原生 HarfBuzz 绑定，针对同一份字体比较 2 种字号、4 种方向或脚本组合的 108 个字形。它验证簇、字形、偏移及舍入，未独立重写 HarfBuzz。Chrome 检查指定区间与采样点，无法推出任意浏览器或印版完全相同。

[《山海之间》](../examples/folio.design.json)从[期号 Map](../examples/folio.data.json)选择数据。双栏正文共 690 个 UTF-16 单元，首行避开图框后宽 67 mm，原文位置 428 转入第二框。海报使用相同照片，结合中文横竖排、阿语与数字，整幅定位后切为两个 158 mm 窗口，中间保留 4 mm 缝。正文可变时应以内容连续和不侵入图框为判据，禁止把这些样例数字固化为布局规则。

[向量](../conformance/publication-vectors.json)的 failures 每行依次指定目标文件、替换位置、替换值、期望阶段、错误码、错误位置。每次基于全新样例，路径均为 JSON Pointer。正例对照 expected。运行器见[出版测试](../test/publication.test.mjs)。
