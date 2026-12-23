# 0.7 对象绑定与容器

[版本矩阵](standard.md) · [设计 Schema](design-0.7.schema.json) · [可执行向量](../conformance/container-vectors.json) · [商品卡](../examples/cards.mjs)

`design/0.7` 继承 0.6。输入仍为 `types/0.2`，表达式为 `cel-core/0.3`，绘制为 `paint/0.2`。没有新增可执行值或隐式字段查找。以下节点可嵌套在普通设计节点位置，不能替换专用的 flow 根、stream 行或自动测高的故事。

## 1. 类型与对象投影

输入的记录描述事实。组件参数描述一个实例需要的值。两者通过 `use.args` 对接。可直接传同型 CEL，也可为**记录参数**提供 `{"fields":{...}}`。后者按目标签名递归构造，仅在调用处存在。例中组件只依赖标题和报价，外部储存方式可改变。

```json
{
  "card": {
    "fields": {
      "title": {"cel":"item.product.name"},
      "subtitle": {"cel":"item.product.zh"},
      "pricing": {"fields":{
        "list": {"cel":"item.product.price"},
        "offer": {"cel":"item.product.offer"}
      }}
    }
  }
}
```

- 每层按声明键的 ASCII 升序求值。字段集合必须相等，少字段报 `REQUIRED`，多字段报 `UNKNOWN_FIELD`。`optional<T>` 的键也必须出现。`fields` 不能与 `cel` 并存。
- 基础字面量限 int、bool、string。其余叶值使用同型 CEL。[类型等价](types-0.2.md)保留 ID 域、金额小数位与单位、可空性、集合上界。不能从字符串推断日期、ID 或金额。类型冲突报 `BINDING_TYPE`，非法字面量报 `LITERAL`。字段名恰为 `cel` 的记录仍须包在 `fields` 下。
- 叶表达式只见调用方，不见同级字段。`describeBinding` 使用叶路径，如 `/outputs/0/body/children/1/body/args/card/fields/pricing/fields/offer`。组件体只继承 `props` 和 `box`。父级隐藏时不求值。每个新记录按 1 加直接字段数扣实例预算，直接传入现有记录无需逐字段构造。

## 2. 单对象作用域

`scope` 具有 `id, value:{cel}, as, body`，可选 `when, empty`。先检查所有分支。`as` 遵守 [let 的别名规则](bindings.md)，禁止遮蔽。运行时先检查 `when`，再对 `value` 求值一次。

| 值 | body 内别名类型 | 执行 |
|---|---|---|
| T | T | body。声明 empty 报 SCOPE_EMPTY |
| optional<T> 且存在 | T | body |
| optional<T> 且为 null | 不引入 | empty，缺省无操作 |

零、false、空串和空集合均存在。缺失 Map 键仍按 CEL 报错。两个分支均继承父盒、循环键和实例链。组件内的 `scope` 不可穿透组件边界。不会自动回收外层槽位。

## 3. 异构轨道容器

`tracks` 具有 `id, axis:x|y, children`，可选 `when, padding:[左,上,右,下], gap`。1 至 256 个槽。每槽必有 `body`，可选 `when`，再二选一。

| 形状 | 保底长度 b | 权重 f |
|---|---:|---:|
| size | size | 0 |
| fr，可选 min | min，默认 1 µm | fr |

全部尺寸为整数微米，允许 CEL。size、min 为 1 至 10000000，fr 为 1 至 1000。padding、gap 默认为零，各值 0 至 10000000。条件为布尔绑定。轴和槽序静态。

1. 先检查全部槽和子树。轴非法报 `AXIS`，数量非法报 `TRACK_CHILDREN`，轨道形式冲突报 `TRACK_SPEC`。动态范围越界报 `PROPERTY_RANGE`。
2. 在父盒求 padding 和 gap，内盒两维必须为正且落在父盒内。按声明顺序先求槽条件，仅参与的槽再求保底、权重。槽条件为假时没有间距、子 Trace 或几何求值。`body.when` 为假时保留轨道和隐藏 Trace。
3. 令主轴内长为 L，参与数 n，余量 R = L − max(0,n−1) × gap − Σb。内盒非法或 R < 0 报 `layout/TRACK_BOUNDS`。不缩小保底值。所有参与槽的参数在第一个子节点执行之前确定。
4. 总权重 F > 0 时，以累计权重 P 计算边界 `floor(R × P / F)`，相邻边界的差加各自 b 得槽长。最大乘积 2.56×10¹²，安全整数可精确表示。F = 0 时尾部留白。交叉轴铺满，原点沿正轴递增，按声明顺序绘制。每个声明槽额外扣 1 实例预算，包括折叠槽。
5. 子树得到局部 `box` 和绝对 Trace 原点。无裁剪、拉伸、反向测量或自动分页。不同内容并排用 tracks，同构项目用 repeat，相对定位用 constraints，内容测高与跨页用 [stream](stream.md)。

向量中 103 µm 减左右边距得 97。无强调色时两槽为 32 和 62，间距 3。有 11 µm 强调色时三槽为 27、11、53，间距共 6。末端均为 99。
