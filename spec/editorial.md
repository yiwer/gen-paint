# 编辑出版配置 0.3

[标准](standard.md) · [作者 Schema](design-0.3.schema.json) · [标点与对齐](spacing.md) · [组件与约束](components.md) · [向量](../conformance/editorial-vectors.json)

`design/0.3` 继承[出版配置 0.2](publication.md)。本页及上述两份分规范只规定增量。`types/0.1`、`cel-core/0.1`、`paint/0.2` 维持原语义。`preparePublication(design,bytes)` 一次链接，随后可重复 `compose(data)`。对所有 0.3 节点，Trace 另记分配的 `box={width,height}`，进入组件后以 `instances` 记调用路径。

## 文字框和页

`story.frames` 新增 `"box"`，等价于当前获配矩形内的单框 `[0,0,box.width,box.height]`。固定画面继续在框耗尽时报错。只有输出选择 `layout.kind="flow"` 时才自动续页。以下是一个布局字段的完整示例。

```json
{
  "kind":"flow", "orphans":2, "widows":2, "maxPages":48, "pageMultiple":4,
  "firstFrames":[[12000,56000,96000,100000]],
  "evenFrames":[[12000,16000,45000,140000],[63000,16000,45000,140000]]
}
```

- 每个 flow 有且仅有一个无 `when` 的正文 `story`，禁止输出级 `repeat`。正文的文字、颜色只求一次。页宽高对整个输出固定。页数不参与自身求值，后继输出通过 `after` 和 `facts` 读取最终结果。
- 仅背景和正文 `figures` 增加 `page` 词法变量。`number` 为输出内从 1 起的整数，`label` 为不补零十进制字符串，`first` 与 `even` 为布尔值。组件通过实参接收页码。`Trace.page` 仍从 0 起，输出按声明顺序串接。
- 首页优先用 `firstFrames`，偶数页优先用 `evenFrames`，未配置时及其余页面用正文 `frames`。覆盖表各为 1 至 64 个显式矩形，**替换**整张框表，顺序即阅读顺序。先绘制背景，再绘制可见图框并按实际位置与四边留距生成避让区，最后排正文。框和障碍使用当前页坐标。分带和断行沿用[文字规则](typography.md)，挤压在断点选择时计入，两端对齐在断点确定后进行。
- `pageMultiple` 为 1 至 32，默认 1。`contentPages` 计正文页数，`pages` 向上补到倍数。补白页没有任何绘制或 Trace。`maxPages` 为 1 至 512，默认 512，包括补白。空字符串保留一张正文页，仍绘制背景和可见图框。

## 段落的分割规则

以 LF 分段，空段占一行，末尾 LF 会产生末尾空段。`orphans` 和 `widows` 各为 1 至 16，默认 1。按**文字框**检查，换栏与换页同等处理。跨框段落的首片至少留 `orphans` 行，末片至少有 `widows` 行，中间每片至少有两者的较大值。完整放在一框内的段落不受最少行数限制。

1. 从当前框剩余行带开始，以真实宽度和墨迹逐行试排，保留各行之后的原文游标。余文能合格地排完就全部放入，否则依次尝试由长至短的合格前缀，在下一框重排余文，最后尝试空过，即本段在这一框不放任何行。禁止空过整张无正文的页。被遮住的行带不计行数。
2. 按上述次序深度优先试排，选择首个能把本段排完的方案。再次试到同一框时，若余文起点相同，本页在此之前有无正文也相同，就不再重试。只有本段可回退，不改写已提交的段落，也不组合其他行内断词方案。
3. 空过可用框的走法例外，要先搁置，附近的其他走法都排不完才恢复。可用框是尚无正文、且本段曾在其中试排出合格一片的框。余文在框内提前排完而不足 `widows` 行时，改看这一框的行带总数是否达到 `widows`。一经可用，对本段始终可用。被遮满、太窄或行数不足的框，以及已有正文的框余下的部分，空过时不搁置。
4. 设搁置时本段已放下 n 片。先试完已放下至少 n−4 片时的其余走法，即只收短此前最近的 4 片，仍排不完才恢复。待恢复期间又要搁置时，若本段已放下不超过 n+4 片，就归入最近的一处，n 不变，同一处按搁置先后逐一恢复。否则另起一处，自有其 n，并先于较早的各处恢复。
5. 成功后按阅读顺序提交正文。每个正文实例的 `slice=[start,end]` 是全文 UTF-16 半开区间。行的 `end` 截止于可见文字，`consumedTo` 还包含已消耗的行末空格和段末 LF。各页首尾相接，首端为 0，末端为全文长。页上只有末尾空段时允许 `[length,length]`。
6. 回退只恢复排版游标。绘制、查值、候选塑形及访问过的页和行带均受预算限制。丢弃试排页、未提交正文与其独占资源。试排中出现的输入、字形、墨迹错误直接失败。不得用略过内容的方式修复。

容量依次为 3、2、2 行且两端最少 2 行时，6 行必须分成 2、2、2，三框各占一页或同在一页都一样。只探查下一框，或先空过后两框再收短首框，都会误判。避不开时仍会留空，例如容量为 2、3 行且两端最少 2 行时，3 行只能整段放进第二框。

`FLOW_BODY` 为编译错误。布局阶段无可用行带报 `FLOW_STALLED`，有可排行而无合法分割报 `FLOW_KEEP`，触及输出页数上限且未找到方案或补白超限报 `FLOW_PAGE_LIMIT`。每个 flow 最多探查 100000 次段落分割状态，超限报 `FLOW_SEARCH_LIMIT`。正文上限为 200000 个 UTF-16 单元，其余 story 仍为 64000。一次合成的塑形总预算提高至 2000000 单元，仍限 50000 行带、50000 操作、512 页及[其余公共预算](publication.md)。输入长度在限额内不保证可以画完。

## 直立、侧排和纵中横

仅 `writingMode:"vertical-rl"` 且 `direction:"auto"` 的 span 可写 `orientation`。缺省或 `upright` 沿用 0.2 的真实竖排字形和度量。`sideways` 接受 1 至 128 个 U+0020 至 U+007E 字符，首尾禁空格。`combine` 接受 1 至 4 个 ASCII 数字。非法模式报 `ORIENTATION`，非法文本报 `SIDEWAYS_TEXT` 或 `COMBINE_TEXT`。两者均按字体栈选首个覆盖整段的字体，无可用字体报 `ORIENTATION_FONT`。整段以 Latn、LTR 水平塑形，内部不拆行、不调距，Trace 的 run 保留 `orientation`。

令 `s` 为字号、`u` 为字体每 em 单位、`a` 为该段字体单位总推进，`S(v)=round(v*s/u)`，`H(v)=round(v*s/max(u,a))`，`c=S((ascender+descender)/2)` 取水平度量。`round` 最近整数，正中向正无穷。下表以竖列基线和该段行内起点为原点，向右、向下为正。`x` 为字形前累计水平推进加 xOffset，`y` 为 yOffset，`X,Y` 为字体轮廓点。

| 模式 | 字形原点 | 轮廓点相对原点 | 行内推进 |
|---|---|---|---|
| 顺时针侧排 | `(S(y)-c, S(x))` | `(S(Y), S(X))` | 累计水平推进取整之差 |
| 纵中横 | `(floor((s-H(a))/2)-round(s/2)+H(x), round(s/2)+c-S(y))` | `(H(X), S(-Y))` | 首字形为 s，其余为 0 |

两种变换都要重新检查墨迹边界。轮廓缓存须区分方向和压缩比例。同一数字在 `12`、`2026` 中可能需要不同轮廓。绘制端只接收已经变换的轮廓和原点。

本配置参考 [CSS 分片](https://www.w3.org/TR/css-break-3/#widows-orphans)、[CSS 纵中横](https://www.w3.org/TR/css-writing-modes-4/#text-combine-upright)和 [Unicode 竖排方向](https://www.unicode.org/reports/tr50/)。作者显式指定方向。未定义自动方向推断、注音、夹注、脚注回流、全书最优分页或约束优先级。

## 长书导出

`gen-paint/paint` 和 `gen-paint` 提供 `encodeSVGRange(paint,start,end)`。先校验两版 Paint 中任意一版的整份文档，再按所有输出串接后的物理页序取非空半开区间 `[start,end)`。参数必须为整数且满足 `0 ≤ start < end ≤ paint.pages.length`，否则报 `paint / SVG_RANGE / /pages`。仅对所选页合计 96 Mi 的 SVG 资源预估预算。页序与字符串逐字节等同于逐页独立编码。批量导出时宿主应在各批全部成功后再发布文件。

[长书测试](../conformance/long-volume.mjs)将《灯塔来信》的第一部分重复 148 次，把输出上限调至 256。34265 个 UTF-16 单元排成 189 页正文，补到 192 页内页，加封面共 193 页。一次编码预估超限，以 32 页、47 页分批分别导出，两次逐页长度和内容的联合摘要必须一致。该测试验证连续性与可重复导出，不评估长篇文学的排版质量。

## 验证

```sh
npm test
node examples/editorial.mjs out/edition
node conformance/long-volume.mjs
python -B conformance/verify-editorial.py out/edition --schemas --chrome
uv run --with uharfbuzz==0.57.0 python -B conformance/verify-vertical.py
```

[三组案例](../examples/editorial.mjs)共同验证稿件、数据、页与组件。[合规说明](../conformance/README.md)区分可独立核对的部分与共享实现。[段落测试](../test/flow.test.mjs)用穷举分割对照有界回退，单框页与同页三框各一组，[数据变更测试](../test/editorial.test.mjs)复用原计划检查扩稿、缩稿、语言回退、调序和画幅变化。
