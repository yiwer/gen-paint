# 0.6 单行图文、矢量母版与重复图案

[设计 Schema](design-0.6.schema.json) · [交换向量](../conformance/graphics-vectors.json) · [验证](../test/graphics.test.mjs)

三种新节点都遵循 [id、when 和绑定](bindings.md)，可作为普通节点、组件体、附件或固定盒的内容。父级必须先给定一个完整盒。在平移循环中，非零偏移若仍沿用整个父盒，报 `OVERFLOW`。几何计算不进入 CEL，结果可从 Trace 读取。除局部矢量坐标、倍率和计数外，数字使用整数微米。所有可绑定的尺寸范围为 1 至 10000000，间距和留白允许零。

## inline　一个基线上的图文单元

```json
{
  "kind":"inline","id":"caption","direction":"auto","align":"start",
  "baseline":7000,"minScale":500,"padding":[300,500],
  "spans":[{"text":"山海","fonts":["han"],"size":5000,"language":"zh","fill":"#142536"}],
  "after":{"width":2000,"height":3000,"gap":300,
    "body":{"id":"mark","kind":"rect","x":0,"y":0,
      "width":{"cel":"box.width"},"height":{"cel":"box.height"},"fill":"#E04723"}}
}
```

上述单元使用[样例字体](../examples/assets/fonts/han.ttf)。父盒宽 11100、高 10000，文字自然宽 10000。扣除 800 留白和 2300 附件空间后，倍率为 800‰，文字占 8000，标记从 9100 开始。宽度少 1 微米时，倍率降为 799‰。

| 字段 | 契约 |
|---|---|
| `spans, direction, baseline` | 必填。沿用 [story 横排规则](typography.md)，1 至 256 段，方向 ltr、rtl 或 auto。基线从盒顶起算，行高等于盒高，禁止换行、竖排、绕图和段落两端对齐 |
| `align` | 必填。start、center、end 对齐整个单元，含附件。start 对 RTL 为右端 |
| `minScale, maxScale` | 各自缺省 1000，允许 100 至 4000 的 int 绑定，1000 为原宽。只缩窄可设最小值，允许拉宽再提高最大值。相等表示指定字宽倍率 |
| `textLimit` | 可选的文字宽度上限，int 绑定。用于同列中有无图标都要保持一致的文字边界 |
| `padding, background` | 可选的左右留白绑定，缺省 [0,0]。背景是普通节点，接收文字和留白合成的盒，高度等于父高 |
| `before, after` | 各至多一个逻辑附件，必填 width、height、body。可绑定 gap、when、baseline。gap 缺省 0。附件缺省垂直居中，指定 baseline 时从附件顶到对齐基线的距离为该值，须在 0 至附件高之间 |

1. 求倍率边界、留白、基线和文本样式。低限超过高限报 `INLINE_SCALE`。整行限 4096 个 UTF-16 单元。空串、含 LF 或没有可用宽度的文本报 `INLINE_TEXT`，其他文本错误沿用 story。随后按 before、after 顺序求附件。附件自身 `when:false` 跳过尺寸、间距和子体。只有子体 `when:false` 时仍预留槽。附件定位超高报 `INLINE_ATTACHMENT`。
2. 扣除有效附件宽度、各自间距和左右留白，余量与 textLimit 取小得 A。使用真实字体、字形簇、字距和双向顺序塑形整行。尾部普通空格沿用 story 断行规则。自然宽 N 同时包围逻辑推进与轮廓控制点，含负侧边修正。令 `s = min(maxScale, floor(1000 × A / N))`。若 s 小于 minScale 则报 `INLINE_WIDTH`，不截断、不拆字、不降字号。
3. 使用宽 `ceil(N × s / 1000)`。以文字带左端为基准，游标及字形原点向下取整，相对原点的轮廓 x 向上取整。推进取两个已取整端点之差。y、基线、簇、字号和颜色保持不变。相同轮廓和倍率可复用。这是塑形后的水平几何变换，不选择可变字体的 wdth 轴。压缩会改变竖笔粗细，作者按用途设下限。
4. 根据整行基方向决定左右附件。RTL 使 after 位于左侧。padding 始终按物理左右。居中时左侧余量向下取整。依次绘制背景、左附件、文字、右附件。附件和背景的子体可再使用组件与约束。每个有效 inline 占一个行带，原始轮廓和不同倍率的已决轮廓各按缓存首次构造计入路径预算。

`Trace.inline` 给出 `natural, scale, textBox, occupied`。后两项为绝对 `[x,y,width,height]`，前者只含文字带，后者含留白和附件。`lines` 为调整后的字形位置，`paintRange` 包含装饰和附件。多行正文继续使用 story，跨页明细用 [row](stream.md)。

## vector　有局部坐标的多层图形

必填 `viewBox:[x,y,w,h]`、`fit` 与 `layers`。viewBox 是四个静态整数，起点允许负数，绝对值至多 10000000，宽高为正。1 至 128 层按声明顺序绘制。每层必填 [commands、fill、fillRule](path.md)，可有 stroke 与 when。颜色及显隐可绑定，路径、线宽、接头、端帽固定。用于多个位置时用 [component/use](components.md) 显式传参。

- stretch 占满父盒。contain 比较两轴比例后取小，另一轴取最近整数，半值向上。居中余量向下取整。任一维变为零报 `NO_SPACE`。`Trace.vectorBox` 给出绝对目标盒。
- 局部坐标先减 viewBox 起点，再逐轴乘目标长度除以源长度，四舍五入后加目标起点。曲线控制点采用同样规则。线宽只取两个实际比例中较小者，取最近整数，至少 1。若边缘取整损失余量，限制在控制点包围盒到最近边界距离的 2 倍以内，方端帽为 √2 倍，向下取整。连 1 都放不下报 `VECTOR_BOUNDS`。
- 编译时所有层连描边必须在母版内，隐藏层也检查。运行时每层计一次实例，先求 when，可见才计路径与求颜色，变换后复查边界。非法模式或层数报 `VECTOR_FIT, VECTOR_LAYERS`。输出仍是 Paint path，不需要字体、母版或 SVG 引用。

## pattern　有限的二维装饰

必填 `columns, rows, tileWidth, tileHeight, body`，前四个为 int 绑定。按 rows、columns、tileWidth、tileHeight 求值。每轴 1 至 4096 项，乘积不得超过 4096，超出报 `PATTERN_LIMIT`。可选词法别名 `meta` 仅对子体引入 `{row,column,index,rows,columns}`，前三项零基。按从上到下、每行从左到右绘制。实例键附加单个十进制字符串 `"行,列"`，不参与业务数据汇总。

单轴父长 L、单元长 T、数量 n。须满足 `L − T ≥ n − 1`，否则 `NO_SPACE`。单项居中，向下取整。多项第 i 项起点为 `floor((L − T) × i / (n − 1))`。首尾对齐，各项至少相差 1 微米。允许图案交叠，后一项覆盖前一项。位置直接从累计边界求出。每项创建独立盒，子树仍计入原有全局预算。数据驱动的列表继续使用 [repeat](iteration.md)。

[线路牌](../examples/line-board/README.md)中，一条 48 行图案带取代了 48 次手工定位。图案只产生普通的已决绘制操作，离线重放沿用 paint/0.2。
