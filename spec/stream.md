# 0.5 自适应行与跨页循环

[设计 Schema](design-0.5.schema.json) · [循环键与过滤](iteration.md) · [数据视图](views.md) · [交换向量](../conformance/stream-vectors.json)

宽度先定，内容决定行高，输出决定页界。三者按此顺序各解一次。所有距离使用整数微米，正文断点与[出版排版](typography.md)共用同一套字形、行带和墨迹规则。

## 1. 选择容器

| 场景 | 声明 | 放不下时 |
|---|---|---|
| 同尺寸标签 | 输出 `grid` | 按固定容量翻页 |
| 一篇连续正文 | 输出 `flow` | 依框序和段落规则续排 |
| 价格卡中的若干行 | 节点 `repeat`，布局 `{"kind":"stack","axis":"y","size":"content"}` | 限于父盒，报 `NO_SPACE` |
| 目录、账单、分组清单 | 输出 `stream` | 以整行或同步文字行带翻页 |

两种新增用法共用 `row`。下面是可直接作为 `outputs[0]` 的无字体示例。输入类型为 `{"list":"string","max":100}`，键须唯一。每页可容纳三行，第四行另起一页。

```json
{
  "id":"sheet","width":80,"height":35,
  "layout":{"kind":"stream","padding":[2,1,2,1],"gap":1},
  "repeat":{"list":{"cel":"root"},"as":"key","key":{"cel":"key"}},
  "body":{"kind":"row","id":"band","cells":[
    {"width":{"fr":1},"height":10,"body":{"kind":"rect","id":"mark",
      "x":0,"y":0,"width":{"cel":"box.width"},"height":{"cel":"box.height"},"fill":"#142E29"}}
  ]}
}
```

`content` 仅允许纵向。父级先决定有限盒，`gap` 缺省 0。按保留序量完全部行并检查边界，再从上到下画，余量留在末尾。主体是不可拆的行。无保留项时按普通节点规则执行 `empty`。组件和固定高度单元格都能包含这种循环。

## 2. 嵌套与作用域

- `stream` 必填四项 `padding`（左上右下）和单值 `gap`。输出必填 `repeat` 与 `body`，可有 `background` 和 `empty`。沿用输出宽高和 `after`。先求页宽高、留距和行距，再展开循环。内容区宽高都须为正。页背景先画，独享本输出的 `page` 和整页 `box`。行流可见 `root, views, facts`，不见页码、余高或页盒。
- `body` 是 `row` 或 `section`。后者必填 `kind, id, repeat, body`，可选 `header, footer, empty` 均为行。最多嵌套 8 层 section。每层先在父作用域求列表、核验所有键，再过滤。按保留序深度优先展开。主体追加本层键、项和可选元数据。换页不重置序号。所有行、分节及其节点共用文档节点 ID 空间。
- 表头、表尾和空态属于该循环的父作用域，沿用父级键路径。例如 `shop.rows` 的表头读 `shop.total`，不能读某笔 `tx`。组中没有任何最终行才使用组内 `empty` 一次。仍无行则整个组消失，祖先也按此规则判断。输出自身的 `empty` 也是行。最终无行报 `EMPTY_STREAM`。
- 数据视图的 `where` 影响汇总，`repeat.where` 只改变参与排版的项。行没有 `when`。普通子节点仍可用 `when` 隐藏墨迹并保留占位。循环列表始终为 List，Map 经视图确定遍历顺序。

## 3. 量行

`row` 必填 `kind, id, cells`，可选 `padding`、`gap`、`minHeight`、`background`、`split`。每行 1 至 64 列。留距和间隔缺省 0，范围 0 至 10000000。最小高度缺省 1，显式宽高和最小高度范围 1 至 10000000。上述数字均支持 int 绑定。行使用保留项作用域，有限堆叠还可读父盒。`fr`、模式和分页上限为字面量。

1. 先按留距、列距、最小高度的顺序求值。每列必填 `width,height,body`。从行宽扣左右留距、列距和所有固定宽度，得 R。其余列用 `{"fr":w}`，权重为 1 至 1024 的整数。若权重和为 S，第 i 个弹性列的宽是 `floor(R × Pᵢ / S) − floor(R × Pᵢ₋₁ / S)`，P 为按声明顺序的权重前缀和。R 为负或任一列宽不足 1 报 `NO_SPACE`。没有弹性列时余量留在右侧。
2. 从左到右量列。固定高度为 int 绑定。`"fill"` 等待结果，不贡献高度。两者的主体均为普通节点。`"auto"` 只接收横排 `story`，须 `frames:"box"`，禁止 `when, figures, exclusions`。该故事只见 `box.width`。按实际内宽绑定并断行，空全文为零行，无法放入首个不可拆单元报 `CELL_WIDTH`。
3. `split:"avoid"` 为缺省值。内容高取 1、所有固定高度和各自动列的实际行数乘各自行高的最大值。行高取最小高度与内容高加上下留距的较大者。先画整行背景，再按列序顶端对齐绘制。背景获整行盒，固定列获声明高度，其他列取内高。禁止根据绘制后的墨迹反推行高。
4. `split:"lines"` 只用于流中明细或空态。每列必须为 auto 且解析后的 `lineHeight` 完全相同。取各列行数与 1 的最大值作为同步带数。片段包含 n 带时，高度为 `max(minHeight, 上下留距之和 + n × lineHeight)`。留距、最小高度和背景每片重用。偏短的列耗尽后留空，不重复绘制。

## 4. 分页与追溯

同行流相邻的两行之间恰有一个输出 `gap`，页首尾无额外间隔。前瞻下一条实际明细，确定本行须关闭的分节。预留尚未打开的表头，按从外至内的顺序排列。最后一片须同时放下所有将关闭的表尾，从内向外排列。表头与表尾不可拆。每个有该分节内容的页重画表头，表尾只画一次。

若剩余内容及应收表尾能放下则全部提交。否则对可拆行取当前能容纳的最多完整行带，至少留一带给后页。无法提交任何一带或整行时换页重试。新页仍无法前进报 `ROW_TOO_TALL`。每次提交必消费至少一带或一整行。没有单独的标题页、表尾页或跨页回溯优化。

`maxPages` 为 1 至 512，缺省 512。`pageMultiple` 为 1 至 32，缺省 1。内容完结才补无背景的空白页，物理页数超上限报 `STREAM_PAGE_LIMIT`。`facts.contentPages` 排除补白，`facts.pages` 包含补白。文档共享 512 页总上限。

`Trace.page` 从 0 起。分节在所占的每页记录一次范围。行记录 `fragment:{index,first,last}`，index 在该逻辑行内从 0 起。行键跨片不变。自动列各片的 `slice` 为完整故事中连续的 UTF-16 半开区间，已耗尽列为 `[长度,长度]`。组件内部保留 `instances`。复排检验要按调用路径、节点、键和片号匹配，页号仅定位本次结果。

每次合成共享 50000 个被量单元格，超出报 `CELL_LIMIT`。按行量一次，表头复用量值。每个输出的表头重画仍计实例、行带和绘制操作。分节按页、行按片、自动故事按绘制次数各计一个实例。继承[出版预算](editorial.md)及[循环预算](iteration.md)。非法结构在编译时报 `CONTENT_STACK, SECTION_DEPTH, STREAM_ROW, CELLS, AUTO_STORY, ROW_SPLIT` 等错误。实际行带高度不一致时报 `layout / ROW_LINE_HEIGHT`。量行失败时可带 `page:null`，不返回半份文档。

[目录](../examples/catalog.design.json)将商品图、自动说明和售价组合为整行。[月报](../examples/report.design.json)将六列同步拆分。运行[贯通测试](../test/collections.test.mjs)和[边界测试](../test/stream.test.mjs)可核对数据、布局与 Trace。
