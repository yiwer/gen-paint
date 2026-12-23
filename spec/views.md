# 0.5 数据视图

[基础类型](types-0.2.md) · [循环身份](iteration.md) · [完整输入与预期结果](../conformance/view-vectors.json)

`design/0.5` 的顶层 `views` 为可选数组，缺省为空，最多 32 项。在校验全部输入后、求任何输出尺寸前，按声明顺序各求一次，即使未引用也要执行。`plan.evaluateViews(data)` 只做数据校验与视图求值，返回只读记录。`compose(data)` 创建独立的一份，供所有输出共享。换页、重排和重复表头都不会增加销量。

## 职责与示例

数据生产方提供实体、出现键、币种与原始顺序。视图定义一次集合变换，CEL 为单行求值。循环从视图结果选择有序列表和出现键。布局决定槽宽、断行和分页。凡是需要依赖订单号、折扣或日期的排序与统计都放在视图中，依赖剩余页高的选择留给布局。

```json
{
  "as":"sales", "from":{"cel":"root.lines"}, "item":"src",
  "where":{"cel":"src.posted"},
  "select":{"as":"r","fields":{
    "id":{"cel":"src.number"}, "family":{"cel":"src.family"},
    "amount":{"cel":"orValue(src.price, root.prices[src.sku]) * src.units"}
  }},
  "orderBy":[{"value":{"cel":"r.amount"},"direction":"desc"}],
  "groupBy":{"cel":"r.family"},
  "aggregates":{"net":{"op":"sum","value":{"cel":"r.amount"}}}
}
```

以上使用[向量](../conformance/view-vectors.json)的 `root` 和 `input`。按 `views.sales.groups` 循环，每组再按 `group.rows` 循环，组内出现键取 `row.id`。同一 SKU 允许多次出售。首组 Z 净额 26.00，次组 A 净额 1.50，总计 27.50。分组是独立索引，`views.sales.rows` 仍保留全局降序。

## 顺序与类型

每项必填 `as, from, item`，其他字段可选。`as` 是同级唯一 Name。`item` 与 `select.as` 是不同的[词法别名](bindings.md)，另保留 `views, present, orValue`。所有表达式均写成 `{"cel":"…"}`，仅 `where` 也允许 bool 字面量。

1. `from` 只见 `root` 和已完成的 `views` 前缀，不可读当前或后续视图、组件、几何、页码和输出事实。List 沿用输入顺序。Map 先按键的 UTF-16 码元无符号字典序升序展开为 `{key,value}` 行，保留键的名义类型。数字形状的字符串亦按文本排，`"10"` 先于 `"2"`。
2. 按源序逐行处理。`where` 在增加 `item` 后的作用域内求布尔值，缺省为真。假则跳过该行剩余步骤。`select.fields` 含 1 至 32 个 Name 到表达式的映射，按名称升序求值，均读原项，互不可见。后续表达式在原有 `root, views` 上只添加 `select.as` 命名的投影记录。无投影时继续使用 `item`。视图不会保留未投影的字段或自动补键。
3. 每个保留项按 `orderBy` 数组顺序、`groupBy`、`aggregates` 名称升序各求一次。排序项为 1 至 8 个 `{value,direction}`，方向必为 `asc` 或 `desc`。候选值支持 int、定点数、date、string。数值按数学值比较，日期按年月日，文本按上述码元序，不读宿主语言设置。执行稳定多键排序，全部同值保留源序。缺省不重排。
4. 得到 `{rows,total}`。若有 `groupBy`，另有 `groups`，每组是 `{key,rows,total}`。分组键限 int、string、date 或同域 ID，按精确值判等。按排后首次出现确定组序，非相邻同键归一组，组内保留排后相对次序。`rows` 和 `groups` 的 List 上界均继承源集合的 `max`。重复键、空字符串等作为循环键时另受循环约束。源下标需要跨视图保留时，输入须显式带此字段。
5. `total.count` 为 int 行数。`aggregates` 若存在，为 1 至 16 个 Name 到 `{op,value}` 的映射，禁用 `count`。`sum` 只收 int 或定点数，精确累加，最终检查范围，结果同型，空和为同型零。`min, max` 接受可排序类型，始终返回相应 optional，空集为 null。可缺值先显式过滤和解包。先算全局，再按组序分别计算，每次均按名称升序，复用已求出的参数。总和合法不能豁免分组溢出。全空且声明分组时 `groups=[]`。

## 计量与失败

CEL 各自按既有规则扣共享表达式预算。每次调用另有 10000000 个视图预算单位。令 `L(x)` 为字符串表示值的 UTF-16 长度，含日期、ID 和定点数，其他值为 0。`H(n)` 在 n≤1 时为 0，否则为 `ceil(log₂ n)`。以下按前述执行顺序扣除。

| 操作 | 单位 |
|---|---|
| 读取 n 项 | n，Map 另加 `H(n) × Σ(1+L(键))` |
| 保留一行 | 16 + 4 × 投影字段数 + 排序字段数 + 2 × 自定义汇总数。若分组再加 4 |
| 求分组与汇总值 | 分组键耗 L。每个汇总参数耗 L，分组时耗 2L |
| 排序 m 行 | `H(m) × Σ(1+L(排序值))`，遍历全部行的全部排序键。与底层比较次数无关 |
| 建立一个组 | 24 + 4 × 自定义汇总数 |
| 发布一个视图 | 视图名长度，加结果树中每个值 1+L 和每个对象字段名长度。数组下标不计，按完整逻辑树计入共享内容的每次出现 |

编译期 `VIEWS, VIEW_NAME, VIEW_FIELDS, VIEW_SOURCE, VIEW_ORDER, VIEW_ORDER_TYPE, VIEW_GROUP_TYPE, VIEW_AGGREGATE, VIEW_AGGREGATE_TYPE` 分别约束声明数、命名、字段数、集合来源、排序声明与类型、分组类型、聚合操作及其类型。每个已完成视图前缀组成的记录均须满足类型深度与节点预算，超出报 `TYPE_INVALID`。求值超限报 `QUERY_LIMIT`，和溢出报 `INT_RANGE`。行内失败的 `sourceIndex` 为该视图源序的零基下标，Map 在规范展开后计。失败不返回部分结果。

[独立测试](../test/views.test.mjs)按 `expected` 和 `cost` 比对完整值与预算。每个 `failures` 用例从新副本替换一处，依次为指针、替换值、预期阶段、错误码、错误位置与可选源下标。
