# 0.4 属性绑定与作用域

[版本矩阵](standard.md) · [设计 Schema](design-0.4.schema.json) · [表达式](cel-0.2.md) · [循环](iteration.md) · [合规向量](../conformance/binding-vectors.json)

`design/0.4` 继承[编辑出版配置](editorial.md)，固定配对 `types/0.1` 与 `cel-core/0.2`，交付 `paint/0.2`。本页和循环、表达式两份分规范优先于旧版同名条款。

0.5 继承下表，另见[类型与 CEL](types-0.2.md)、[视图绑定](views.md)和[行布局属性](stream.md)。输出作用域增加只读 `views`，组件仍须显式传参。新增保留名 `views, present, orValue`。date、decimal、optional 参数只能通过同型表达式传入。视图内的表达式也可用 `describeBinding` 检查。

0.6 的新增绑定、附件作用域与图案索引见[单行图文与矢量图案](graphics.md)。

0.7 为记录参数增加显式字段投影，作用域和槽位见[对象与容器](containers.md)。下文“只能用表达式传入”对 0.7 的记录参数有此例外。

## 1. 绑定的形状

`Expression` 只含一个字符串字段 `cel`。`Binding<T>` 接受 T 的合法字面量，或静态结果类型为 T 的 Expression。字符串始终是原文。`"root.title"` 显示字面内容，`{"cel":"root.title"}` 读取字段。不存在双花括号替换、二次执行或自动类型转换。

- `repeat.list`、`repeat.key`、`let.bindings[].value` 必须写 Expression，禁止裸源码。普通属性按下表接收标量绑定。渐变、矩形、留距数组等结构保持固定，只有列出的叶属性可绑定。
- 组件参数声明可使用任意[输入类型](values.md)。签名最多 32 项，整体按 record 检查深度和节点数。`int/string/bool` 可用字面量，ID、Record、Map、List 只能用表达式传入。必须精确同型，包括名义域和集合上界。即使当前只有一行，`List<T,12>` 也不能传给 `List<T,10>`。
- 未列出的字段一律静态，包括节点种类和 ID、组件引用、资源声明与摘要、字体栈、书写方向、路径命令、框表、轴名称、`after`、分页倍数和分段阈值。表达式不能生成可执行节点或更改依赖图。

## 2. 属性清单

距离为整数微米。P 为 0 至 10000000，D 为 1 至 10000000。颜色为 `#RRGGBB` 字符串。括号内是额外限制。所有受支持的绑定按实际读取次序列在各行。

| 位置 | 可绑定的值 | 何时读取 |
|---|---|---|
| 输出 | `width, height` D | 每输出一次，只见 `root, facts` |
| 输出网格 | `columns, rows` int 1..256，`padding` 四项、`gap` 两项 P | 有保留项时一次，作用域同宽高 |
| 节点 | `when` bool | 每次进入先求，缺省 true。false 不求内部属性或子体 |
| group | `opacity` int 0..1000 | 绘制子体前一次。0 仍执行子体 |
| repeat | `list, key, where`，子布局 `columns, gap, step, size` | 见[循环求值顺序](iteration.md)。仅 `size` 能读本层保留项，分配前读父盒 |
| let / use | `bindings[].value` / `args.*` | 前者按声明顺序，后者按参数名字典序，每次进入各求一次 |
| constraints | 每个轴指定的 `start, end` P、`size` D | 先横后纵，按依赖解父盒。几何全部完成再按声明顺序画子体 |
| rect / circle / label | `x,y` 或 `cx,cy` P，`width,height` 或 `r` 或 `unit` D，`fill`，label 另读 `text` string | 顺序求尺寸和画刷，再处理形状或字模 |
| 渐变 fill | `x1` P、`x2` D、`from,to` 颜色 | 先检查 `x1 < x2` 及平移后上限，再求颜色。整个 fill 表达式只可返回实色 |
| path | `x,y` P，`fill` 颜色或有描边时的 `none`，`stroke.color` 颜色、`stroke.width` D | 定位后按实际描边重验边界 |
| image | `x,y` P、`width,height` D、`asset` string | 目标框有效后查已链接的图片 ID。固定引用在编译时也要存在 |
| story | `lineHeight, baseline` D，每个 span 的 `text, fill, size` 分别为 string、颜色、int 1..1000000 | `baseline ≤ lineHeight`。按 span 顺序求值。flow 正文全篇只绑定一次 |
| story.figures | `image` 同上，`gutter` 四项 P | 每个候选页求图框，仅可见时求左上右下留距 |

`facts` 仅包含显式前置输出。`box` 是当前获配的宽高，子体获配后覆盖父盒。`page` 在分页网格的背景、主体和空态，以及 flow 的背景和正文图框可见，字段见[页规则](editorial.md)。普通单页、分窗、flow 正文样式和文字均无此变量。组件内部从 `props, box` 重新开始，外层名称和页码须显式传参。重复键、调用路径、求值预算随实例传递，不会变成 CEL 变量。

## 3. 局部值与可见性

`let` 是无几何效果的作用域节点。`bindings` 为 1 至 32 个有序声明。当前声明可读外层和此前声明，不能读自己或后面的名称。值类型由 CEL 推断。即使未被引用也求一次。节点自身 `when` 只见外层。子体退出后局部名称失效，兄弟互不可见。

```json
{
  "id":"resolve","kind":"let",
  "bindings":[
    {"as":"title","value":{"cel":"root.lang in root.names ? root.names[root.lang] : root.names['en']"}},
    {"as":"large","value":{"cel":"size(title) <= 14"}}
  ],
  "body":{"id":"heading","kind":"story","frames":"box",
    "lineHeight":12000,"baseline":8500,"align":"start","direction":"auto",
    "spans":[{"text":{"cel":"title"},"fill":"#132536",
      "fonts":["latin"],"size":{"cel":"large ? 6500 : 4500"},"language":"en"}]}
}
```

`let.bindings[].as`、`repeat.as` 和 `repeat.meta` 使用 Name。禁止遮蔽已绑定的名字，保留 `root facts box page props true false null in size string`。每处可见的顶层名称最多 64 个，包含内建作用域变量，不含记录字段。所有分支在编译时均检查，包括未调用组件与空态。每次 compose 共享[表达式预算](values.md#计量与共享)，引用已求出的局部值只收读取成本。

## 4. 失败与编辑器查询

| 问题 | 阶段及代码 | JSON Pointer |
|---|---|---|
| 标量字面量非法、表达式结果类型不符 | `compile / LITERAL, BINDING_TYPE` | 属性 |
| 名称冲突、可见名称太多、局部声明数非法 | `compile / SCOPE, SCOPE_LIMIT, LET_BINDINGS` | `as`、`meta` 或 `bindings` |
| CEL 文法、操作数、越界、缺键、计量错误 | [CEL 诊断](cel-0.2.md) | 属性下的 `/cel` |
| 动态标量超范围或颜色格式不合法 | `evaluate / PROPERTY_RANGE` | 属性 |
| 基线、渐变相对关系不成立 | `BASELINE_RANGE, GRADIENT_RANGE` | `baseline` 或 `x2`。双方均为字面量时编译拒绝，运行时关系或平移超界在布局阶段拒绝 |

只返回错误，不提交部分结果。实例错误另见[循环诊断](iteration.md#诊断)。JSON Schema 检查文档形状，完整编译检查作用域、类型和依赖，compose 负责具体值与几何。字段在结构上可填表达式不保证任何表达式都合法。

0.4 的 `preparePublication` 返回只读的 `plan.bindingPaths`，按 UTF-16 字典序列出设计内所有表达式对象的 JSON Pointer，不含 `/cel`。`plan.describeBinding(path)` 返回 `{source,type,scope}` 的独立副本，未绑定的位置返回 `undefined`。scope 列出该位置可见的名称及类型，不表示实际读取过的依赖。查询不需要 Dataset，不求表达式值，不消耗合成预算。

[城市声景档案](../examples/atlas.design.json)中，`/outputs/0/repeat/key` 只见 `root, facts, take`。`/outputs/0/body/bindings/1/value` 还能读 `box, page, pos, place`。`/components/Wave/body/repeat/list` 只见 `props, box`。运行[回归测试](../test/bindings.test.mjs)复核类型隔离、空态、数据变更与错误路径。
