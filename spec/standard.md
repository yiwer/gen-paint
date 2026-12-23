# Gen Paint 平面设计交换规范

**工作草案 0.7**。本文定义配置组合和六项契约。各配置的正文、错误规则及合规向量共同约束实现。下文“必须”“禁止”是兼容要求。推荐先读[六项契约的推导与反例](core-0.1.md)，再读[出版扩展](publication.md)、[编辑出版配置](editorial.md)、[动态绑定](bindings.md)、0.5 的集合与行布局及[单行图文和矢量图案](graphics.md)。

## 1. 交换什么

| 契约 | 归属 | 本版的检验问题 |
|---|---|---|
| Schema | 宿主创作层定义合法值、记录、身份域及关联 | 同一商品能否出现多次。缺报价与零元、日期与文本如何区分 |
| StaticSchema | 发布时冻结成内嵌的 `schema.root`，输入契约独立版本 | 单位、刻度、名义域、可空性和集合上界能否跨宿主保留 |
| 设计 DSL | 作者声明视图、内容、样式、资源、组件和循环身份 | 同一有序行集能否供多处复用。整份与分组小计能否独立重算 |
| CEL | 有界、只读、按位置和类型求值 | 行表达式能否在无页码、无尺寸的情况下求值。混合币种能否在编译期拒绝 |
| 布局 DSL | 负责分配、避让、度量、切片、分页与分窗 | 改变页高能否只改变几何和分片。末行是否携带小计，金额有无重画 |
| 渲染 DSL | 只接收已定位的可见操作及其封闭资源表 | 删除数据、视图、字体和组件后，能否逐页重放 |

**0.7 的对象绑定与布局分离。** 记录投影明确组件输入，scope 收窄可空值，tracks 在父盒内为不同对象分配空间。见[对象与容器规范](containers.md)。

**0.6 的几何只向下传递。** 父盒确定空间，行内附件先占位，塑形后的文字宽度决定背景和附件位置。矢量图形使用局部坐标，空间图案使用格位身份。三者均不扩充输入类型、表达式和 Paint。见[图文规范](graphics.md)。

**0.5 的数据视图归在设计 DSL。** 输入提供事实，视图声明集合运算，CEL 负责每行的值，循环赋予实例身份。布局接收有序行，绝不按分页结果回写统计。[基础类型与表达式](types-0.2.md) → [视图](views.md) → [自适应行与跨页循环](stream.md)。取舍见[决策 0006](../docs/adr/0006-views-and-streams.md)。

**资源链接是一项横跨设计与执行的前置条件。** 字体和照片是字节依赖，正文和图像选择是值依赖。把它们合并为任意 URL 字符串会使同一设计随环境漂移。字体在塑形阶段消耗，图像在重放阶段仍需像素。两者的生命周期不同。

`设计 + 固定字节 → 绑定和检查 → Plan`。随后 `Plan + 数据 → Paint + Facts + Trace`。最终 `Paint → 独立 SVG 页`。失败只返回诊断。只有 Design 与 Paint 是绘图交换文档。Plan 属于本地实现，Facts 和 Trace 是可观察的旁路结果。输入、资源、输出文件应分别留存版本与摘要。

## 2. 严格版本组合

| 设计 | 固定输入与表达式 | 生成 | 官方 JS 入口 |
|---|---|---|---|
| [design/0.1](design.schema.json) | `types/0.1`、`cel-core/0.1` | [paint/0.1](paint.schema.json) | `prepare(document)` |
| [design/0.2](design-0.2.schema.json) | 同上 | [paint/0.2](paint-0.2.schema.json) | `preparePublication(document,bytes)` |
| [design/0.3](design-0.3.schema.json) | 同上 | [paint/0.2](paint-0.2.schema.json) | `preparePublication(document,bytes)` |
| [design/0.4](design-0.4.schema.json) | `types/0.1`、[`cel-core/0.2`](cel-0.2.md) | [paint/0.2](paint-0.2.schema.json) | `preparePublication(document,bytes)` |
| [design/0.5](design-0.5.schema.json) | [`types/0.2`、`cel-core/0.3`](types-0.2.md) | [paint/0.2](paint-0.2.schema.json) | `preparePublication(document,bytes)` |
| [design/0.6](design-0.6.schema.json) | `types/0.2`、`cel-core/0.3` | [paint/0.2](paint-0.2.schema.json) | `preparePublication(document,bytes)` |
| [design/0.7](design-0.7.schema.json) | `types/0.2`、`cel-core/0.3` | [paint/0.2](paint-0.2.schema.json) | `preparePublication(document,bytes)` |

- 0.1 的[原始总则](core-0.1.md)、[字节解码](decode.md)、[输入和 CEL](values.md)、[节点与布局](design.md)、[绘制](paint.md)与[合规](conformance.md)保持原有含义。0.2 继承这些规则，再应用[出版扩展](publication.md)、[资源](resources.md)、[排版](typography.md)与[路径](path.md)的增量条款。0.3 在 0.2 上增加[自动续排与混合竖排](editorial.md)、[标点与对齐](spacing.md)及[组件与约束](components.md)。0.4 增加[绑定](bindings.md)、[循环](iteration.md)和[表达式](cel-0.2.md)规则。冲突时以相应版本的增量为准。
- 不允许探测字段后自动改版本。迁移 0.1 作者文档时显式改版本并添加 `resources:{}`，重新检查预算。从 0.3 升至 0.4 时须同时更新表达式版本，将所有重复描述符中的 `list, key` 包成 `{cel:源码}`，为固定步长加 `kind:"offset"`，重查别名保留字与作用域。从 0.4 升至 0.5 时同时更新设计、输入和表达式版本，改名避开新增的 `views, present, orValue`。原有集合不用改写，视图可选。0.5 迁到 0.6、0.6 迁到 0.7 均仅需改设计版本。记录投影、scope 和 tracks 不可直接降版。使用 inline、vector、pattern 后不可直接降版。旧 `label` 仍是固定字模。直接改成 `story` 会改变度量，必须重验版式。降级若丢失任一图元或资源语义必须拒绝。
- [生成器](../tools/build-schemas.mjs)用 0.1 形状和[路径定义](path.schema.json)生成 0.2 的设计及绘制 Schema 及 0.3 至 0.7 的设计 Schema。结构合法之后仍须验证摘要、引用、表达式类型、字形可用性、几何和全局预算。
- 两个版本的 Paint 可由 `gen-paint/paint` 直接重放。推荐按设计版本、正文数据、资源摘要、排版实现及 Unicode 数据版本共同分区缓存。精确回放历史版本优先保留 Paint。

## 3. 证明范围

合规声明必须列出所支持的版本、角色与向量。0.2 样例覆盖纸面双栏、图框避让、多脚本、中文竖排与跨窗海报。0.3 追加多语言杂志、竖排书籍与数据驱动票证。0.4 再以[城市声景档案](../examples/atlas.design.json)检验跨页、嵌套循环、结构参数与动态属性。0.5 的[商品目录](../examples/catalog.design.json)验证字典转行、分组和可变卡高，[门店月报](../examples/report.design.json)验证跨视图汇总和同步分片。0.7 的[商品卡](../examples/cards.mjs)验证嵌套报价、折叠与空值分支。[双线路样张](../examples/line-board/README.md)验证横纵变幅、图文跟随及重复图案。参见[动态验证](../conformance/README.md)、[出版验证](publication.md#验证)和[编辑出版验证](editorial.md#验证)。各语言后端可以采用不同的内存与缓存策略。重新塑形、读取宿主字体、把缺字替换为空格、把溢出变成截断均违反已决绘制契约。
