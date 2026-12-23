# 0.2 文字塑形与混排

[总则](standard.md) · [出版配置](publication.md) · [真实样例](../examples/folio.design.json) · [回归测试](../test/publication.test.mjs)

## 一个逻辑故事，多个文字框

以下节点要求已声明 `latin` 和 `han`。坐标与字号均为整数微米。

```json
{
  "id":"article", "kind":"story",
  "frames":[[12000,20000,67000,88000],[85000,20000,67000,88000]],
  "lineHeight":7100, "baseline":4850, "direction":"auto", "align":"start",
  "spans":[
    {"text":"山海之间，","fonts":["han","latin"],"size":4100,"language":"zh-Hans","fill":"#103D38"},
    {"text":"office","fonts":["latin"],"size":3800,"language":"en","fill":"#DC4828"}
  ]
}
```

- `spans` 为 1 至 256 个样式段。`text` 与 `fill` 可为字面量或 CEL 绑定。`size` 为 1 至 1000000。`fonts` 列出 1 至 16 个互异字体 ID。`language` 是最多 63 个字符的简化语言标签，语法见 [Schema](design-0.2.schema.json)，不验证语言注册表。所有字体引用在编译时检查。
- 连接各段原文，不插入分隔符。索引采用 UTF-16 单元的半开区间，保留原文规范化形式。LF 分段，连续或结尾 LF 可产生空行。空原文占零行。禁止其余 C0、C1、DEL、U+2028..202E 与 U+2066..2069。禁止跨段拆开同一字素。相同有序字体列表、语言、字号和求值后颜色的段可连续塑形。
- `frames` 是 1 至 64 个有序局部矩形 `[x,y,width,height]`。位置非负、宽高为正，必须位于父盒内。按列表顺序续排，不按画面位置重排。框可以重叠，互不自动排斥。`lineHeight` 决定行带厚度，`baseline` 在 1 到行厚之间。两者均为整数，最大 10000000。
- 可选 `exclusions` 为最多 64 个静态局部障碍。`figures` 为最多 32 个 `{image,gutter}`，其中 `image` 是完整 image 节点，`gutter` 为非负整数微米的左、上、右、下留白。按声明顺序先定位和绘制图像，扩张其目标框并加入障碍。隐藏的图片不占空间。手工障碍用于已知禁区。
- `writingMode` 缺省 `horizontal-tb`。横排从上向下，`baseline` 从行顶量至基线。竖排 `vertical-rl` 从右向左安排各列，基线从列右缘向左量。每框仅分配完整行带，依次扣除与行带有正面积交集的障碍投影。每带使用最宽连续区间，等宽取最左或最上。完全遮住的带跳过。文字用完即停止，框耗尽后仍有内容必须报 `TEXT_OVERFLOW`，不缩字或截断。

## 从原文到一行

1. 横排每个段落按 `direction` 为 `ltr / rtl / auto` 解析[双向嵌入级别](https://unicode.org/reports/tr9/)。按[扩展字素](https://unicode.org/reports/tr29/)选择第一个整簇有字的字体，U+200B/C/D 不单独要求字形。无字体可用报 `GLYPH_UNAVAILABLE`。字形 ID 为 0 也失败。允许空白和无推进的连接控制符无墨迹，普通可见字无轮廓报 `NO_OUTLINE`。
2. 相同样式、字体、方向级别、兼容脚本构成一个 run。汉字、阿语、拉丁显式标脚本。Common、Inherited 附近从属，同一 run 的其他脚本由引擎推断。每个 run 按语言和方向用 [HarfBuzz](https://github.com/harfbuzz/harfbuzzjs) 默认特性塑形，保留连字、字偶距、组合附标和字形偏移。阿语在样式边界前后各提供至多 16 个 UTF-16 单元的相邻上下文。
3. 首次整段塑形取得簇与累计推进量。候选来自 [Unicode 断行规则](https://unicode.org/reports/tr14/)，仅保留簇边界和段尾。行尾普通空格 U+0020 消耗原文位置且不画。按估宽顺序探查到**第一个超过可用宽度的候选，含该候选**，从后往前按实际边界重新塑形，选首个能容纳的结果。这样能捕获累计取整导致的临界误差。无法容纳完整词或簇时尝试下一行带。
4. 横排按 L2 规则从最高级别向最低奇级反转 run，run 内使用引擎的视觉字形序。数字段仍保持自身方向。`align` 的 `start / end` 依据段落基向，`center` 平分剩余整数，余数留在右或下。整行的使用宽度取推进区间与轮廓控制点包围盒的并集，行首墨迹越出原点时按需内移。墨迹越过行带上下边界报 `INK_OVERFLOW`。
5. 字体以自身 UPEM 塑形。用 `round(v × size / UPEM)` 将累计位置换算为微米，正好一半时向正无穷取整。单字推进量等于相邻累计位置之差。横向原点为行笔位加累计量与 x 偏移的换算结果，纵坐标为基线减换算后的 y 偏移。轮廓独立缩放至整数，翻转字体 y 轴。最终行上的字形同时用于度量和 Paint。

## 中文竖排

`vertical-rl` 只允许 `direction:"auto"`，行内从上至下，Trace 记 `ttb`。0.2 支持直立汉字、U+3000..303F、U+FF01..FF60、破折号和省略号，其他字符报 `VERTICAL_SCRIPT`。须有 `vhea`、`vmtx` 及 `vert` 或 `vrt2`。使用 TTB 塑形取得竖向替代字形与定位，保持轮廓直立。

横向原点取水平推进量的一半向零取整。垂直原点优先用 [VORG](https://learn.microsoft.com/en-us/typography/opentype/spec/vorg)，否则用 [vmtx](https://learn.microsoft.com/en-us/typography/opentype/spec/vmtx) 顶边距加字形上界。将原点与负的竖向推进量交给 HarfBuzz，保留 GPOS 的调整。最终 x 为列基线加横向偏移，y 为行首加换算后的累计向下推进量与负 y 偏移之和。示例字体竖向原点为 880 单位，字级 9000 时距行首 7920 µm。

## 可追踪性与限制

`TraceEntry.spanRanges` 保留全部样式段。每行记录逻辑开始 `start`、排版结束 `end`、计入行末空格及 LF 的 `consumedTo`、框序号、绝对行带、基线、推进与视觉 run。区间必须无缝续接。`run.span` 指逻辑首字符所属段，合并处通过区间映射其他段。每个字形携带原文簇区间、字体内 ID、绝对原点、推进和所在操作数组的下标 `op`。无墨迹时下标为 null。分窗时坐标保留在母画布，操作位置沿用 [Trace 规则](design.md)。

本配置锁定随包字素、断行与双向算法，见[版本清单](../src/vendor/NOTICE.txt)。脚本属性另依赖运行时 Unicode 数据，复现参考环境为 Node 24.12。参考 [中文排版需求](https://www.w3.org/TR/clreq/) 选择验证场景。[0.3 增量](editorial.md)另有定义。0.2 尚未定义两端对齐、词典断词、避头尾标点挤压、孤行寡行、拼音注音、纵中横、彩色 Emoji、混合方向竖排、自动跨页续排。对未验证脚本须先跑目标字体与语料，禁止推断全部 Unicode 排版能力。
