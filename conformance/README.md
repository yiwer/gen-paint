# Gen Paint 合规验证

## 图文、矢量和图案 0.6

[向量](graphics-vectors.json)中 design 使用空输入，tiles 给图案原点，first 与 last 是首尾路径。inline 使用 folio 的 han 字体、10000 高的盒与 [规范中的样例](../spec/graphics.md)。比较自然宽、千分倍率、实际宽度和附件起点。运行 `node --test test/graphics.test.mjs` 及 `npm run test:board`。后者另检验站点数据、重复身份、附件占位与两轴独立缩放。重放和原图几何对照见[站牌说明](../examples/line-board/README.md)。

## 集合与行布局 0.5

在项目根目录运行。使用空输出目录。Python 3.10+ 默认仅需标准库。附加选项分别要求 jsonschema、Playwright 和 Chrome。

```sh
node --test test/scalars.test.mjs test/views.test.mjs test/stream.test.mjs test/collections.test.mjs
node examples/collections.mjs out/sets
python -B conformance/verify-collections.py out/sets --schemas --chrome
node conformance/large-view.mjs
```

- [类型向量](scalar-vectors.json)按[值和表达式](../spec/types-0.2.md)检查编码、类型、成本和拒绝结果。[视图向量](view-vectors.json)按[视图规则](../spec/views.md)检查全量结果、预算和逐处修改的诊断。
- [行流向量](stream-vectors.json)对每个 `layouts` 从原稿替换输出高度，按页核对行的节点、键链、纵坐标和高度。`columns` 给列节点、横坐标与宽度。`failures` 各自从原副本改一处，对照阶段、错误码与路径。
- [目录与报表核验](verify-collections.py)独立以 Decimal 重算模拟数据、对照视图、固定页分布、逐行尺寸、字形引用与采样点。分页核对依赖已知案例，行高核对使用 Trace 断行。另以[贯通测试](../test/collections.test.mjs)验证变高后六列切片和金额唯一性。
- [万行探针](large-view.mjs)只测输入快照、校验与视图求值。含重复金额和负值，按整数分独立核对顺序、64 个组及合计。预热 5 次，采样 30 次，校验时间排除在外。不能据此推算万行文本的排版吞吐量。

## 动态设计 0.4

[CEL 向量](cel-vectors.json)的类型、结果、成本与错误按[表达式规则](../spec/cel-0.2.md)比较。[绑定向量](binding-vectors.json)以 `design,data` 为输入，`expected` 每行依次给出页下标、出现键、横坐标、宽、高和颜色。`failures` 每行独立替换一处，以向量文件根为起点，依次给出 JSON Pointer、替换值、预期阶段、错误码、错误位置及可选的源序号。所有测试从新副本开始。

```sh
node --test test/cel02.test.mjs test/iteration.test.mjs test/bindings.test.mjs
node examples/atlas.mjs out/atlas
python -B conformance/verify-atlas.py out/atlas --schemas --chrome
```

[声景验证器](verify-atlas.py)可单用 Python 标准库核对模拟数据与 Trace、Paint、SVG，包括筛选、嵌套键路径、轨道取整、波形柱与刻度。`--schemas` 另需 jsonschema，`--chrome` 另需 Playwright 和 Chrome。颜色采样只验证指定位置。另有[循环分配测试](../test/iteration.test.mjs)逐微米对照 768 组小尺寸组合。

## 出版配置

[编辑出版配置 0.3](../spec/editorial.md#验证)的[向量](editorial-vectors.json)给出三组样例的 UTF-16 页末位置或实例统计与数据变更预期。`flow` 向量检查[段落分割](../spec/editorial.md#段落的分割规则)，有 `rule` 的各条写明所查的规则，读法见下。运行器见 [flow.test.mjs](../test/flow.test.mjs) 和 [editorial.test.mjs](../test/editorial.test.mjs)。

- 正文是一段 `characters` 个汉字，核对各框行数 `lines` 或错误码 `error`。`min` 同时作 `orphans` 和 `widows`，两者也可分别给出。
- 只给 `first`、`rest` 时每页一框，分别为首页与其余各页的行数，每行一字，`lines` 逐页列出行数。
- 给出 `columns` 时每页都有同样的一组框，依次列出行数。`widths` 为各框每行字数，缺省为 1。`lines` 逐页列出各框行数。
- `before` 表示正文之前另有一段前文，占去首页首框这么多行。`lines` 计入前文。

[编辑出版验证器](verify-editorial.py)只用 Python 标准库即可检查已生成的页、区域、字形映射、实例与事实。`--schemas` 附加 jsonschema，`--chrome` 附加 Playwright 与 Chrome 采样。字形映射只检查可由 cmap 直接推导的单字符。[竖排对照](verify-vertical.py)另用原生 uharfbuzz 核对两种字号的簇、偏移、推进与轮廓点，和 SDK 共用 HarfBuzz 算法，独立计算坐标及取整。

[出版配置 0.2](../spec/publication.md#验证)包含独立的[向量](publication-vectors.json)、[字形对照](verify-shaping.py)与[图文案例验证](verify-publication.py)。下面的有理数探针仅解释 0.1 指令。

## paint/0.1 独立采样探针

用同一份 Paint JSON 和一组坐标，比较两个实现对这些点的颜色判断。探针仅依赖 Python 3 标准库，可单独复制到离线环境。它直接解释绘制指令，不加载 SDK、JavaScript、字体或系统绘图库。

在本目录运行自检，或给出 UTF-8 文件和至少一对整数坐标。文件名用 `-` 时从标准输入读取。

```sh
python probe.py --self-test
python probe.py path/to/paint.json 0 0 1000 0 -1 -1
```

## 核对一次采样

把下列内容保存为上例的输入文件。第一页有一个半透明组，第二页留空。所有坐标和尺寸均以 µm 为单位。

```json
{
  "version": "paint/0.1",
  "pages": [
    {"width": 1000, "height": 500, "ops": [
      {"op": "layer", "opacity": 500, "ops": [
        {"op": "rect", "x": 0, "y": 0, "width": 1000, "height": 500, "fill": "#FF0080"}
      ]}
    ]},
    {"width": 1000, "height": 500, "ops": []}
  ]
}
```

输出的 `pages[i][j]` 是第 i 页在 `points[j]` 的直通 sRGB RGBA8，两个下标从 0 开始。每页使用相同的页面坐标，嵌套裁剪不会重置原点。第一点命中组，第二点恰好落在页面右边界，第三点在页外。

```json
{"version":"paint/0.1","format":"rgba8","points":[[0,0],[1000,0],[-1,-1]],"pages":[[[255,0,128,128],[0,0,0,0],[0,0,0,0]],[[0,0,0,0],[0,0,0,0],[0,0,0,0]]]}
```

## 判据和边界

- 页面、`rect` 和 `clip` 都包含左边和上边，排除右边和下边。`circle` 包含圆周。裁剪只影响自身的 `ops`，嵌套时取交集。
- `fill` 接受大小写不限的 `#RRGGBB`，或 `{"kind":"linear","x1":0,"x2":1000,"from":"#000000","to":"#FFFFFF"}`。在页面坐标中按 `(x-x1)/(x2-x1)` 插值 sRGB 通道，要求 `x1 < x2`，区间外延用端点色。
- 列表后面的指令盖在前面。探针按从上到下的次序累加每层透过的颜色，得到普通 source-over 合成结果。`layer` 在透明底上完成内部合成，再整体乘一次 `opacity/1000`。计算使用有理数和预乘颜色。输出时解除预乘，按最近整数取整，恰在中间时向上取整。实际 alpha 为零时返回透明黑。
- 自检覆盖透明组重叠区、嵌套裁剪、渐变端点与跨缝壁画。三块 1000 mm 宽面板间留 20 mm 缝。把同一幅 3040 mm 的黑白渐变分别平移 0、−1020、−2040 mm，无遮挡处的左端灰度应为 0、86、171。圆心横坐标 1010 mm、半径 30 mm 的圆沿水平直径在前两块板上各可见 20 mm。自检直接给出平移后的指令，检查页裁剪与采样，不验证上游切板算法。

本工具面向已校验的小型样本。未知操作、非法渐变范围等会以非零状态退出，但它不执行完整 Schema 校验或资源预算检查。通过采样只说明指定点符合预期。文字、抗锯齿、像素覆盖、文件编码和印刷效果均不在验证范围内。

## 跨阶段一致性向量

[vectors.json](vectors.json) 的 `design-vectors/0.1` 可供其他语言实现直接读取。每项 `id` 唯一，`rule` 说明检查目标。要复验参考实现，在包根目录运行 `node --test test/vectors.test.mjs`。

1. 按 `fixture` 选择 `fixtures` 中的一对文件，路径相对向量文件。每例从独立的 `{"design": …, "data": …}` 副本开始。依序执行 `patch` 中的 JSON Patch 子集 `add`、`replace`、`remove`。`path` 使用 JSON Pointer，数组从 0 起，`~1` 表示斜杠，`~0` 表示波浪号。补丁本身失败说明样例不匹配。
2. 编译 `design`，用 `data` 排版。把成功产出的 `paint` 单独序列化并重新解析。若给出 `paintPatch`，用同样规则对该绘制文档执行修改，再独立校验、重放。此时路径从绘制文档根开始，不再执行表达式和布局。
3. 成功例逐项比对 `expect.facts` 的完整输出摘要、`expect.pages` 的合计页数与 `expect.paintAt` 各指针所指的 JSON 值。对象成员次序无关，数组次序必须一致。失败例核对首个错误的 `phase`、`code` 和 `path`。数据错误相对数据根，绘制错误相对绘制文档根，其余相对源文档根。

这些向量约束阶段交接、指定绘制指令及拒绝行为。颜色合成可另用上方的独立采样探针核对。

## 0.7 对象与容器

运行 `node --test test/containers.test.mjs`，再用 `node examples/cards.mjs out/cards` 输出商品卡。按 [0.7 规范](../spec/containers.md) 对[向量](container-vectors.json)中每个输入使用同一计划，校验矩形的 x、宽度或指定错误。促销价为零时仍显示促销行，空值收回 6300 µm。另运行 `npm run test:board` 检查两行服务信息与站序图文。
