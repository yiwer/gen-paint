# Gen Paint

**0.7.0-draft.1 · 通用平面设计交换规范与 ESM SDK**　Node.js 22.12+。部署无需另装 npm 运行时包，出版入口随包携带 HarfBuzz WASM 和 Unicode 处理代码。

[标准与版本](spec/standard.md) · [单行图文与矢量图案](spec/graphics.md) · [基础类型与 CEL](spec/types-0.2.md) · [数据视图](spec/views.md) · [自适应行与续排](spec/stream.md) · [循环容器](spec/iteration.md) · [绑定清单](spec/bindings.md) · [设计和布局](spec/design.md) · [编辑出版](spec/editorial.md) · [标点和对齐](spec/spacing.md) · [组件与约束](spec/components.md) · [文字](spec/typography.md) · [资源](spec/resources.md) · [路径](spec/path.md) · [绘制](spec/publication.md)

输入设计、数据和已固定的资源字节，输出逐页 SVG、可独立重放的 Paint、版面事实 Facts，以及能定位到原文和组件调用处的 Trace。

![商品目录第二页与销售月报第一页，均为随包模拟数据的实际输出](docs/collections.png)

**0.7 对象与容器**　用 `fields` 从多个来源组装强类型记录，`scope` 处理可空对象，`tracks` 为异构子项分配空间。运行 `node examples/cards.mjs out/cards` 查看中英商品卡的定价与排版。[规范](spec/containers.md) · [案例](examples/cards.mjs)

**0.6 图文与图案**　`inline` 根据塑形所得宽度调整字宽，附件和背景跟随文字。`vector` 将局部路径映射到不同画幅。`pattern` 在有限区域排列装饰。三者均可在组件中使用。[规范与示例](spec/graphics.md)

**0.5 集合与排版**　从定点金额、日期和可空值开始，`views` 负责筛选、投影、稳定排序、分组和汇总。CEL 为单行求值。`repeat` 选择出现项，`stack` 在有限画框内量行，`stream` 支持嵌套分节、表头重现与按行带续排。改变页高不会改动统计。

**0.4 动态设计**　循环先校验出现键，再按 `where` 过滤、分配盒子、执行 `when`。`let` 为子体绑定局部值。组件可显式接收完整的列表、记录、字典和 ID。编辑器可通过 `plan.bindingPaths` 和 `plan.describeBinding(path)` 查询表达式类型与可见变量。[迁移规则](spec/standard.md#2-严格版本组合)

| 设计 / 数据 | 验证什么 |
|---|---|
| [双线路牌](examples/line-board/README.md) · [模拟线路](examples/line-board/demo.data.json) | 同一模板独立调整宽高 ±20%，圆体线路号、两种中文字体粗细、地铁图标随行、48 个矢量箭头。运行 `npm run test:board` 检查 |
| [日用设计目录](examples/catalog.design.json) · [商品](examples/catalog.data.json) | 字典中 11 款选 10 款，按类别和顺位排成 3 页。图形组件嵌套色板，双语说明撑开卡片，各类列出实际价格区间 |
| [销售月报](examples/report.design.json) · [流水](examples/report.data.json) | 27 笔筛为 25 笔，含退款。3 个门店按小计降序，合计 4,512.10 元。页高从 246 mm 改为 176 mm，3 页变 6 页，明细金额各画一次 |
| [《城市声景档案》](examples/atlas.design.json) · [模拟数据](examples/atlas.data.json) | 9 条记录筛成 8 张卡片，波形组件再过滤出 279 个采样柱。改变语言、列数和阈值，检查重复键、翻译回退、空态和分页 |
| [《潮间带》](examples/magazine.design.json) · [稿件](examples/magazine.data.json) | 中、英、法、阿四种文字跨栏续排，首页绕图，偶数页换框。将首段输入重复十次，正文从 2 页增至 5 页 |
| [《灯塔来信》](examples/volume.design.json) · [稿件](examples/volume.data.json) | 直立汉字、侧排英文与纵中横数字混排。缩稿后正文 5 页变 3 页，补白后 8 页变 4 页，封面随书脊收窄 0.32 mm |
| [PORT / 08](examples/festival.design.json) · [场次](examples/festival.data.json) | 9 个场次引用 6 个活动，嵌套组件与双轴约束。重排场次、切换语言和修改画幅分别验证身份、回退与定位 |

另见[声景档案实图](docs/atlas.png)、[杂志两页](docs/magazine.png)、[书封与艺术节票证](docs/editions.png)、[多脚本双栏](docs/folio.png)、[跨缝海报](docs/diptych.png)和[书封、壁画与票证](docs/preview.png)。

## 直接运行

源码目录已有排版引擎和示例资源。运行时无需网络或系统字体。示例写入目录时遇到已有同名文件会停止。

```sh
node examples/line-board/render.mjs out/board
node examples/collections.mjs out/sets
node examples/atlas.mjs out/atlas
node examples/editorial.mjs out/edition
node examples/publication.mjs out/folio
node examples/run.mjs out/basic
npm test
```

## 安装与调用

在源码根运行 `npm pack`，把生成的包放到消费项目，执行 `npm install --offline --ignore-scripts --no-audit --no-fund ./gen-paint-0.7.0-draft.1.tgz`。尚未发布到公共注册表。

| 入口 | 职责 |
|---|---|
| `gen-paint/publish` | `preparePublication(design, bytes)` 绑定并检查 0.2 至 0.7 文档。按资源 ID 提供 Uint8Array，URI 由宿主负责解析。可使用字体、图片、连续文本与路径 |
| `gen-paint` | `prepare(design)` 为 0.1 创建计划。`render(design,data)` 可一步输出旧版 SVG。此入口不加载排版 WASM |
| `gen-paint/decode` | `decodeJSON(textOrBytes)` 严格检查字节、重复键、整数和 Unicode。接收外部文档时先[解码](spec/decode.md) |
| `gen-paint/paint` | `validatePaint(paint)` 与 `encodeSVG(paint)` 支持两版。长书可用 [`encodeSVGRange(paint,start,end)`](spec/editorial.md#长书导出) 分批导出。独立重放无需字体、数据或 CEL |

0.5 可用 `plan.evaluateViews(data)` 单独检查冻结的视图结果。[目录与月报调用代码](examples/collections.mjs)同时导出这些结果供复核。正常绘制只调用 `compose` 即可。

两种计划都同步执行 `plan.compose(data)`，返回 `{paint,facts,trace}`。准备阶段捕获私有快照，重复调用不共享输入或预算。失败抛出 `DesignError`，含阶段、错误码、JSON Pointer、详情和可选实例。出版计划只保留字体字节，排版引擎在每次调用中打开字体、返回前关闭，用完的计划直接丢弃即可。引擎内存不足时抛出 `RangeError`。大文档宜使用 Worker 调度。外部文件的读取授权、二进制隔离、许可和交付事务由宿主管理。

下面的 0.1 最小示例无需资源，可直接保存为 `demo.mjs`。0.4 见[嵌套数据绑定](examples/atlas.mjs)，0.3 请从[编辑出版示例](examples/editorial.mjs)开始，0.2 见[出版示例](examples/publication.mjs)。

```js
import { prepare, encodeSVG } from 'gen-paint'
import { writeFileSync } from 'node:fs'

const plan = prepare({
  version: 'design/0.1',
  expression: 'cel-core/0.1',
  schema: {version:'types/0.1', root:{record:{ink:'string'}}},
  outputs: [{
    id:'poster', width:90000, height:30000, layout:{kind:'single'},
    body:{id:'block', kind:'rect', x:0, y:0,
          width:{cel:'box.width'}, height:{cel:'box.height'}, fill:{cel:'root.ink'}}
  }]
})
for (const ink of ['#164366', '#FF805E']) {
  const { paint } = plan.compose({ ink })
  writeFileSync(ink.slice(1) + '.svg', encodeSVG(paint)[0])
}
```

## 维护和验证

- `npm ci` 后运行 `npm run test:types`。使用 `npm run build:engine` 从锁定依赖及[对象释放修正](tools/hb-lifetime.mjs)重建随包[引擎与许可](src/vendor/NOTICE.txt)，`npm run build:schemas` 更新 0.2 至 0.7 的 JSON Schema。生成物可离线使用。
- [基础合规](spec/conformance.md)、[出版合规](spec/publication.md#验证)、[编辑出版合规](spec/editorial.md#验证)与[动态合规](conformance/README.md)解释 Python、浏览器与原生塑形验证。`node conformance/bench.mjs` 在独立进程对十个案例测量首次及预热后的准备、合成和 SVG 编码。`node conformance/large-view.mjs` 单测一万行数据视图。
- `npm run test:links` 检查全部 Markdown 链接：只允许相对路径，目标须是仓库内的文件，带锚点时标题必须存在。
- 设计依据见[术语表](GLOSSARY.md)、[内核架构](docs/architecture.md)与[契约审查](docs/review.md)。0.7 之后的画布内核建模方向见[画布内核建模提案](docs/canvas-model.md)，与主流画布系统的差异见[冲突梳理](docs/canvas-conflicts.md)，工单流程见[本地工单](docs/agents/issue-tracker.md)。

**边界**　0.7 是工作草案。单个视图按一个标量分组，支持 count、sum、min、max。自动高度限已知列宽的横排故事，按行带拆分要求各列同一行高。每个 flow 有一个连续正文，在段内回退。约束为有向无环的双轴定位。混合竖排需显式标注，侧排使用可打印 ASCII，纵中横限 1 至 4 个数字。支持限定的 OpenType、PNG 与基线 JPEG。未覆盖全书优化、注音与脚注、完整 Unicode 和 Google CEL、可搜索文字 PDF、ICC、专色或 PDF/X。
