# design/0.1 作者文档与布局语义

0.2 继承本页的通用规则，另见[出版增量](publication.md)。0.4 改用[统一表达式对象](bindings.md)和[显式循环布局](iteration.md)。

[总规范](standard.md) · [完整结构定义](design.schema.json) · [表达式](values.md) · [绘制](paint.md)

## 1. 最小独立文档

```json
{
  "version":"design/0.1",
  "expression":"cel-core/0.1",
  "schema":{"version":"types/0.1","root":{"record":{}}},
  "outputs":[{
    "id":"poster","width":90000,"height":30000,"layout":{"kind":"single"},
    "body":{"kind":"rect","id":"field","x":0,"y":0,
            "width":{"cel":"box.width"},"height":{"cel":"box.height"},"fill":"#164366"}
  }]
}
```

输出一页 90 × 30 mm 的纯色矩形。作者也可以把两个宽高属性改为常量，不更改身份或布局。所有示例计算使用整数微米，角坐标原点在画布左上，x 向右、y 向下。线格式完全由 [JSON Schema](design.schema.json) 和下述附加规则共同规定。对象均封闭，数组按声明顺序，未明确可选的字段全部必填。

### 值、单位与视野

- `Name` 匹配 ASCII `[A-Za-z_][A-Za-z0-9_]*`。输出 ID 在输出集合内唯一，源节点 ID 在整个文档内唯一，两者是不同命名空间。树以 JSON 嵌套表达，节点由所在父唯一拥有。0.1 不接受动态节点 ID、跨树指针或组件递归。
- 位置为 0..10 000 000 的整数，长度为 1..10 000 000 的整数。所有几何数值按属性决定单位，不能传字符串。透明度为 0..1000 的整数，1000 为完全不透明。表达式给出的 int 在属性入口再次验证。0.1 不隐式转换角度、点、像素和百分比。
- 可绑定属性接受目标类型的字面量或仅含 `{"cel":"源码"}` 的对象。`repeat.list` 与 `repeat.key` 只接受源码字符串。颜色表达式返回 string 后须通过 `#RRGGBB` 格式检查。实色允许大小写。横向渐变只接受固定 `{kind:"linear",x1,x2,from,to}`，`0 ≤ x1 < x2 ≤ 10000000`。禁止从字符串选择资源、函数或代码。
- 语义类型与线格式可不同。一个 ID 虽以字符串编码，却不能直接赋给字符串标签或当成另一键域。输入缺值没有隐式填充。0.1 固定 Record 全必填，不提供 null 和动态 Record 读取。可缺翻译用有类型的 Map 和显式存在性测试。

| 绑定点 | 已知值 | 禁止读取 |
|---|---|---|
| 输出宽高、顶层列表 | `root` 和 `facts` | 当前页面、当前行、当前盒 |
| 顶层行键 | 再加该行别名 | 分栏结果、最终行号 |
| 背景 | 根、facts、画布 `box` | 网格行别名 |
| 主体 | 根、facts、分配的 `box`，网格时加行别名 | 自测宽高、后继对象、隐式兄弟 |
| 嵌套重复 | 列表读外层，键与主体再绑定新的行别名 | 覆盖外层、把实体 ID 当出现序号 |

`box = {width:int,height:int}` 只有继承来的可用空间，父布局先分配它。没有读屏幕尺寸或已绘指令的表达式。别名禁用 `root, facts, box, true, false, null, in` 以及所有已绑定名。静态检查覆盖未执行的表达式。运行只计算命中分支和实际可见节点所需值。

## 2. 多输出依赖与布局事实

一个设计有 1..64 个输出。每项必须给 `id,width,height,layout,body`，可给 `after` 和 `background`。仅 grid 必须给 `repeat`。缺省 after 为空集合。每个名字在 after 内只出现一次，指向一个已声明输出。即使没有读取，也建立依赖。缺失和环均在编译阶段失败。

- 取输出声明次序为根的深度优先遍历，依次求解各自 after 列表，完成的输出只执行一次。计算时先宽后高。依赖结果只按直接声明公开，禁止传递偷读。`facts.other` 的唯一四个字段为 `width, height, contentPages, pages`，均为整数。前两者是原画布尺寸，后两者是补白前后页数。windows 两个页数都等于窗口数。
- 结果页按声明的输出顺序串接。Trace 中的 page 为所属输出内部从 0 起的页号，不能当作全局文件序号。先得到全套有效结果再交给调用者。单一输出、页或格式失败均不产生成功的部分文档。
- 阶段只存在单向信息流。一个输出的完成事实可成为后继输出的普通输入。若总页数必须印在本输出的文字里，首版要求将排版和后续覆印分为另行定义的处理流程。不能靠重试直至页数不变来规避环检测。

## 3. 三种布局

### single

一张画布一页。背景先画，主体后画。两者均以画布左上为原点，以整个画布为盒。无背景即透明。无实际墨迹的页面合法，不能由内核擅自删除。

### grid

`columns=C,rows=R` 各为 1..256。`padding=[L,T,Rt,B]`，`gap=[dx,dy]`，均为非负位置量。先确定宽高，再求轨道。对水平轴，令 `S = width − L − Rt − dx × (C−1)`，须有 `S ≥ C`。竖轴同理。将余量分配给较早的轨道，严格保持总量。

```text
q = floor(S/C), r = S mod C
width(i)  = q + (i < r ? 1 : 0)
origin(i) = L + i × (q+dx) + min(i,r)
page(k)   = floor(k/(C×R))
col(k)    = k mod C
row(k)    = floor(k/C) mod R
```

`repeat = {list,as,key}`。一次求值有界列表，按列表顺序依次绑定别名和计算键。键限非空 string 或名义 ID，最长 128 个 UTF-16 代码单元，在同一重复节点的同一父实例下唯一，重复即失败。字典必须经确定的列表选择，不接受裸 Map。全部键校验完成再展开对应主体。顶层空列表报 `EMPTY_GRID`。每行固定占一个单元，即使 `when=false` 也不改变其他实例位置。若希望移除该槽位，应先构造新的有序输入列表。

`contentPages = ceil(length/(C×R))`。可选 `pageMultiple=m` 为 1..32，默认 1。`pages=ceil(contentPages/m)×m`。每个内容页执行一次背景，再按行序执行该页的单元。最终补白页仅包含同尺寸空指令序列，连背景也不复制。这个操作只补齐物理页数，不替印厂重排书帖。

### windows

给定 1..512 个 `[x,y,w,h]` 窗口，原点非负，宽高为正。窗口必须完全位于原画布内，可重叠或有空隙。先在原画布上执行一次背景和主体。再按声明顺序为每个窗口产生独立页面。每个点减去窗口原点，渐变两个横向端点同时减 x。半径与尺寸不变。组递归平移，颜色不变。页面按自身边界裁切。不得重新测量、缩放、压缩窗口间距或令渐变从每块左边缘重新开始。

## 4. 节点怎样降为 Paint

所有节点有 `id,kind`，可有 `when`，默认 true。先判定 when。为假时记录该节点未展示，不求其余属性，不进入后代。`opacity=0` 仍求值、检查和生成透明组。所有叶子的完整外框须在所属画布或网格单元内。超框报 `OVERFLOW`。源几何先求值后定位，只有分窗允许输出端得到负位置。禁止通过改字距、截断或删节点掩盖失败。

| kind | 附加字段 | 规则 |
|---|---|---|
| rect | x, y, width, height, fill | 局部坐标加当前原点，保留宽高 |
| circle | cx, cy, r, fill | 以圆心和半径求外框，完整圆周受检 |
| label | x, y, unit, text, fill | 有限字模标记。按下文展开为实心矩形，Paint 不再含字符或字体 |
| group | children，另可有 opacity | 无 opacity 时串接子序列。显式提供时产生一个独立的 layer，1000 也保留。顺序不变 |
| repeat | repeat, layout, body | `layout={axis:"x"或"y",step:固定正长度}`。第 i 项沿指定轴平移 `i×step`，不改变所属盒边界。绑定规则同 grid。嵌套空列表合法 |

**标记字模。** 这是独立的有限图形原语，仅用于编码、数字和大写拉丁字标。不是自然文字排版器。规范数据为[字模表](lettering.json)中的整数数组。每字符 5 列 7 行，行值从高位 16 到低位 1 表示由左到右是否填色。unit 是正整数格边长。按字符、行、列的顺序把同行每段连续的 1 合并为一个矩形，字间空 1 列，末尾无多余列。n 字符标记占 `(6n−1)×unit` 宽、`7×unit` 高。n 为 1..256，字符全集见表。缺字或空串报 `GLYPH_UNAVAILABLE`。渐变参照当前局部原点，横向端点加原点 x 后须在上限内。一个字模中的所有矩形共享相同的刷子基准。

### Trace 与物理成像的区别

每次进入节点按先序记录 `{output,page,node,keys,visible,origin,paintRange}`。keys 为从外到内的出现键数组，不能拼接成字符串。origin 是当前局部坐标系在画布上的位置，**不是节点的墨迹左上角**。例如票证样例 B-31 的 zone1 原点是 (112600,76000)，色条实际左上角是 (170600,127600)。两个位置均为微米。

`paintRange={groups,from,to}`。从该页 ops 开始，依次对 groups 中的 i 选取 `ops[i].ops`，再取半开区间 `[from,to)`。未执行节点是空区间。windows 的 page 为 null，origin 属于原画布，区间在每个分窗页具有同一结构，不代表在各窗内都可见。Trace 只证明生成与定位，不能证明没有遮挡、能阅读或配色正确。

## 5. 成本与失败

- 源和数据分别至多 200000 个 JSON 值，根深度为 0，最深 64。字段名与字符串总长每份至多 4000000 个 UTF-16 单元。输入为有限普通 JSON，无访问器、稀疏数组和宿主方法。字节入口另见[解码要求](decode.md)。
- 每次 compose 至多 100000 展开单位。进入一个节点含隐藏节点扣 1，每个重复实例在验键前另扣 1。表达式有[独立计量](values.md)。最多 512 页和 200000 条实际输出指令，分窗复制逐份计，组计自身与后代。绘制嵌套深度 32。所有输出共享单次调用配额，跨调用重置。
- 失败返回阶段、稳定错误码和 RFC 6901 路径。compile、evaluate、layout 指源，data 指数据，paint 指已决绘制。节点内失败附 `instance={output,page,node,keys}`。不得产出成功的部分 Paint。多个独立错误同时存在时可多报，单错向量的阶段、位置和错误码必须一致。
- 典型错误分为 compile 的 `UNSUPPORTED_VERSION / UNKNOWN_FIELD / BINDING_TYPE / FACT_UNKNOWN / LAYOUT_CYCLE`，evaluate 的 `DUPLICATE_OCCURRENCE / KEY_SIZE / INSTANCE_LIMIT / PROPERTY_RANGE`，layout 的 `NO_SPACE / EMPTY_GRID / WINDOW_BOUNDS / GRADIENT_RANGE / PAGE_LIMIT / OP_LIMIT`。其余见[合规向量](../conformance/README.md)、值和渲染规则。
