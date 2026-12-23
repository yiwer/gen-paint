# 0.4 循环容器

[`design/0.4`](design-0.4.schema.json) 的节点 `repeat` 和输出级 `grid` 使用同一种循环描述符。循环先确定哪些项参与布局，容器再决定每项占多少空间。以下是可直接放入输出 `body` 的节点。输入根为字符串列表。

```json
{
  "kind":"repeat", "id":"bands",
  "repeat":{
    "list":{"cel":"root"}, "as":"item", "key":{"cel":"item"},
    "where":{"cel":"item != 'skip'"}, "meta":"pos"
  },
  "layout":{"kind":"stack","axis":"x","gap":2},
  "body":{
    "kind":"rect", "id":"mark", "when":{"cel":"item != 'hide'"},
    "x":0, "y":0, "width":{"cel":"box.width"}, "height":{"cel":"box.height"},
    "fill":{"cel":"pos.last ? '#ED5737' : '#1A234B'"}
  },
  "empty":{
    "kind":"rect", "id":"placeholder", "x":0, "y":0,
    "width":{"cel":"box.width"}, "height":{"cel":"box.height"}, "fill":"#BCD0DB"
  }
}
```

宽 23 µm 时，输入 `["A","skip","hide","B"]` 得到宽 7、6、6 的三个槽。`skip` 被过滤，`hide` 占用第二槽但不绘制。B 的起点为 17，`pos` 为 `{sourceIndex:3,index:2,count:3,first:false,last:true}`。空列表或全部被过滤时，备用矩形填满父盒。

0.5 延续以下循环描述符，输出作用域另含 `views`。字典可先经[数据视图](views.md)变为有序列表。新增的 `stack.size:"content"`、`stream`、`section` 与 `row` 按[自适应行与跨页循环](stream.md)执行。

## 选项与身份

描述符必填 `list, as, key`，可选 `where, meta`。`as` 与 `meta` 各占一个词法名称，禁用保留名和已有名，同一作用域最多可见 64 个名称。内层可读外层已命名项及其元数据。[CEL](cel-0.2.md) 静态检查覆盖所有分支。运行按以下顺序执行。

1. 在父作用域求一次 `list`，必须是返回 List 的 `{"cel":…}`。Map 只能查找。需多次引用同一实体时，以有序列表记录每次出现的键和被引用实体的 ID。立即从共享实例预算扣除源列表长度。
2. 按源序绑定 `as`，对每行求 `key`，必须是返回 string 或名义 ID 的 `{"cel":…}`。长度为 1 至 128 个 UTF-16 码元。同一父实例的同一循环内不得重复。不同父实例可复用相同键。`Trace.keys` 从外到内逐层追加键，位置不参与身份。
3. 全部键检查通过后，按源序求布尔绑定 `where`，缺省为真。它与 `key` 均可读父作用域和当前项，均不能读本层元数据。过滤不改变相对次序，不能掩盖重复键。
4. 若给出 `meta`，为每个保留项绑定一个记录。`sourceIndex` 和 `index` 分别为源序和保留序的零基整数，`count` 是全部保留项数，`first` 和 `last` 分别表示保留序的首尾项。跨页不重置。仅该项的 `stack.size` 和 `body` 可读本层元数据。
5. 节点无保留项时，在父作用域、父盒和原键路径上执行一次可选 `empty`。此时不求布局动态属性，不执行 `body`。循环节点自身 `when:false` 则跳过整段，连 `list` 也不求值。

## 节点内布局

`layout.kind` 和 `axis` 为字面量，轴取 `x` 或 `y`。所有数字接受 int 字面量或 CEL 绑定。`gap` 每项为 0 至 10000000 µm，`step` 和 `size` 为 1 至 10000000 µm。除 `size` 外，动态布局属性均在父作用域求一次。按保留序先解全部已占槽，再逐项求 `body.when` 和绘制。

| 布局 | 分配 |
|---|---|
| `stack` | 必填 `axis`。可选 `gap` 缺省 0。沿该轴依次分配，横截面取父盒全长。未指定 `size` 时等分。指定时在每个保留项上求 `size`，可读该项、元数据和父盒。靠起点排，未用空间留在末尾 |
| `grid` | 必填 `columns` 和 `gap:[dx,dy]`，按列数、dx、dy 的顺序求值。列数 C 为 1 至 256，即使保留项少于 C 也不缩减。行数为 `ceil(count/C)`。两轴各自等分，先从左至右，再从上至下。尾格留空，节点内部不分页 |
| `offset` | 必填 `axis, step`。第 i 项沿该轴平移 `i × step`，沿用父盒尺寸和边界，允许重叠。旧版固定步长布局迁移时增加 `kind:"offset"`，并把 `list, key` 的源码字符串各包入 `{"cel":…}` |

等分时，长度 L、间隔 g、轨道数 n 给出 `S=L−g×(n−1)`，必须满足 `S≥n`。前 `S mod n` 个轨道各长 `floor(S/n)+1`，其余各长 `floor(S/n)`。`stack` 和 `grid` 的子体获得以槽左上角为原点的独立 `box`。叠加外层平移后，已占槽仍须全部位于父盒内。`body.when:false` 不能消除分配错误。

## 输出级分页网格

输出级 `layout.kind:"grid"` 必填 `columns, rows, padding, gap`。列行各 1 至 256，`padding` 为左上右下四项，`gap` 为水平和垂直两项，均按[绑定清单](bindings.md)检查。输出宽高先求，列表、键和过滤条件随后求。以上位置只有 `root, facts`，求键和过滤时追加本层项。不得从尚未分配的 `box`、`page` 或本层保留序号反推布局。

- 有保留项时求网格参数。扣除内边距后用与节点相同的轨道算法，先列后行。每页容量 `C×R`，第 i 项的页、列、行依次为 `floor(i/(C×R))`、`i mod C`、`floor(i/C) mod R`。尾页不重分配。每个内容页先执行背景，随后按序画卡片。背景得到页盒，主体得到格盒。两处均可读 `page`，只有主体可读本层项和元数据。
- 无保留项时跳过网格参数求值。若输出未声明 `empty`，报 `layout / EMPTY_GRID`。否则生成一张内容页，按顺序执行背景和 `empty`，二者使用页盒、原键路径和 `page`。即使 `empty.when` 为假仍保留此页。节点内 repeat 缺失 empty 时直接不画。
- `pageMultiple` 仍为 1 至 32 的字面量。补页发生在内容页数确定之后，补白页不执行任何节点。`page.number` 从 1 起，`Trace.page` 从 0 起。
- 键唯一性只在本次同一父实例下验证。运行时不自动拼接位置。作者应使用持久的出现键。把父盒宽度、外层序号、页码或标题拼入键会使同一条目在改版后改变身份。SDK 无法从一次输入证明跨次稳定。

[完整向量](../conformance/binding-vectors.json)给出 203 µm 宽的双列示例。左右各留 1、列距 2，列宽依次为 100 和 99。过滤第二项后，第三项的 `sourceIndex` 为 2，`index` 为 1。第四项转入第二页，`index` 仍为 2。

## 诊断

`EXPECTED_LIST`、`KEY_TYPE` 和 `SCOPE` 在编译时报告。`KEY_SIZE` 和 `DUPLICATE_OCCURRENCE` 在求值时指向 `repeat/key`。轨道或显式尺寸放不下报 `layout / NO_SPACE`，平移后已占槽越界报 `layout / OVERFLOW`，都指向循环节点的 `layout`。已知出错行时 `DesignError.sourceIndex` 给出最内层对应的源序号。主体执行前的节点错误保留父级键路径，进入子体后才追加该行键。参见[可执行测试](../test/iteration.test.mjs)。
