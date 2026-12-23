# 表达式配置 cel-core/0.2

`design/0.4` 显式选择 `cel-core/0.2`。沿用 [0.1 的值域、词法、类型相等、计量和错误](values.md)，以下文法与规则优先。旧设计继续使用 `cel-core/0.1`，禁止通过探测源码切换版本。两版都只求值，不开放 I/O、宿主方法或修改数据的接口。

## 语法和类型

扫描器按最长匹配新增 `!`、`&&`、`||`、`<`、`<=`、`>`、`>=`、`%`。单独 `&`、`|`、`=` 非法，`!=` 仍为一个词元。`string` 和 `size` 仅在作为函数名且后接左括号时有特殊含义。`Name`、`Variable`、`Integer`、`String` 及转义沿用 0.1。

```ebnf
Expr    = Or [ "?" Expr ":" Expr ] ;
Or      = And { "||" And } ;
And     = Compare { "&&" Compare } ;
Compare = Sum { ("==" | "!=" | "in" | "<" | "<=" | ">" | ">=") Sum } ;
Sum     = Product { ("+" | "-") Product } ;
Product = Unary { ("*" | "/" | "%") Unary } ;
Unary   = ("-" | "!") Unary | Primary { "." Name | "[" Expr "]" } ;
Primary = Variable | Integer | String | "true" | "false"
        | "(" Expr ")" | ("size" | "string") "(" Expr ")" ;
```

重复的二元运算左结合，条件右结合。`a < b < c` 会尝试比较 bool 和 int，必须改写为 `a < b && b < c`。每个分支均静态检查，禁止隐式转换。整棵表达式的源码最多 4096 字节 UTF-8，树高最多 64，未执行的分支也计入。

| 新增形式 | 类型与结果 |
|---|---|
| `!p`、`p && q`、`p \|\| q` | 各操作数必须为 bool，结果为 bool |
| `a < b`、`a <= b`、`a > b`、`a >= b` | 仅允许两个 int，按数学值比较，返回 bool |
| `a % b` | 仅允许两个 int，返回 int。余数等于 `a - trunc(a / b) * b`，非零时与被除数同号。零除报 `DIV_ZERO` |
| `xs[i]` | `xs` 为 `List<T>`，`i` 必须为 int，从 0 起。按实际长度检查 `0 ≤ i < size(xs)`，越界报 `LIST_INDEX`。返回 T，保留 ID 域及嵌套集合上界。Map 的索引和 `in` 规则不变 |
| `string(v)` | 仅允许 int 或 bool。使用不带组分隔符和前导零的 ASCII 十进制，负数前加 `-`，负零写 `0`。布尔值写 `true` 或 `false`。拒绝 ID、字符串和容器 |

## 错误、短路与成本

操作数按从左到右求值，遇错立即终止。`p && q` 在 p 为假时跳过 q，`p || q` 在 p 为真时跳过 q。`?:` 仅选择一支。例如 `size(refs) > 0 && refs[0] in labels ? labels[refs[0]] : '—'` 可以安全处理空列表及缺键。`refs` 为有序 ID 列表，`labels` 为同域 ID 到字符串的字典。

**兼容边界**　[标准 CEL 的逻辑算子](https://github.com/cel-expr/cel-spec/blob/master/doc/langdef.md#logical-operators)允许一侧确定结果时屏蔽另一侧的求值错误。本配置明确规定 `false && 1 / 0 == 0` 得到 false，`1 / 0 == 0 && false` 报 `DIV_ZERO`。不得交换操作数或提前计算被跳过的部分。第三方求值器需同时匹配安全整数、名义 ID、可用函数、错误和计量规则。

每个实际进入的运算、调用、索引或叶节点扣 1，分组括号也扣 1。`string(v)` 另扣输出的 UTF-16 码元数。整数比较、余数和列表定位无附加费用。逻辑短路跳过的子树扣 0。`string(-42)` 共扣 6，`false && 1 / 0 == 0` 只扣 2。所有循环和组件共享本次合成的 10000000 单位预算。

未知词元或不合法的调用形式报 `compile / EXPR_SYNTAX`，操作数类型错误报 `compile / EXPR_TYPE`。越界、零除、预算不足在 `evaluate` 阶段失败。诊断的 `path` 指向整个表达式源码所在字段的 JSON Pointer，属性绑定指向 `/cel` 子字段。属性接收类型与取值范围由各属性的契约另行检查。

## 互操作检查

[向量](../conformance/cel-vectors.json)中 `types` 和 `bindings` 分别是环境声明和已检查的值。用例可覆盖顶层 `expression`。每条从空缓存独立编译和求值，`path` 为错误位置。正例检查 `type`、`value`、`cost`，预算少 1 必须报 `EXPR_BUDGET`。失败例按 `error=[阶段,错误码]` 断言。在包根运行 `node --test test/cel02.test.mjs test/values.test.mjs`。
