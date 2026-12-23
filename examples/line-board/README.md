# 竖式线路牌 · Gen Paint 0.7

从 download-line1.png 识别的 M148 模板和虚构的 M326 样张。两份数据使用同一份 [Template DSL](board.design.json)。未核实当前运营情况，不能作为出行或投产依据。

## 复现

Node.js 22.12+。在 gen-paint 源码的本目录下可直接执行。独立 ZIP 解压后先在解压目录运行 `npm install --offline --ignore-scripts --no-audit --no-fund --no-save --package-lock=false ./gen-paint-0.7.0-draft.1.tgz`。输出请使用新目录，同名结果会被覆盖。

```sh
node render.mjs out
node check.mjs
node render.mjs custom demo.data.json 156000 1104000
```

第一条生成两份 SVG、Paint、Facts、Trace、视图和模拟线路九种画幅。第三条输入实际数据文件，末两项可一起省略以采用文件中的微米值。输出为 custom/custom.svg 等。需要 PNG 时，在装有 Python Playwright 和 Chrome 的环境中执行 `python raster.py out` 或 `python raster.py custom`。Chrome 只按 120 像素每英寸取整栅格化 SDK 的 SVG。以 SVG 标注的毫米尺寸为准。可选 `python measure.py 原图路径 out` 用 Pillow 和 NumPy 复测像素位置，渲染不需要原图。

## 数据契约

[输入 JSON Schema](input.schema.json)约束外部数据形状与本版范围。[StaticSchema](static-schema.json)原样内嵌在 Design 中，含名义 ID 域与集合上限。[运行前检查](contract.mjs)补上引用完整性、唯一性、字数与画幅检查。使用 [render(data)](render.mjs) 进入这套完整检查。单独使用 SDK 的 compose 只执行通用契约。

| 输入层 | 归属及关系 |
|---|---|
| `network.lines[Line]` | 线路实体。本版线路号取 M 和 100 至 999 的整数 |
| `network.stops[Stop]` | 站点名称、道路、地铁标志。原图按名称与道路组合归并，分配示例 ID，不代表已核实的物理站台 |
| `network.patterns[Pattern]` | 引用 lineId，持有 2 至 36 次停靠 visits。每次含 id、seq 和 stopId。id 在模式内唯一，seq 正整数、唯一、可不连续。两次到达同一站允许共用 stopId |
| `operations.byPattern[Pattern]` | 每套行驶模式独立配置首末班展示时间 HH:mm、整元单一票价。hotline 为运营层共用的五位号码 |
| `installation` | 选择模式和 visitId，再提供行政区、朝向、分片号及总数。分片号仅用于图签 |
| `format` | 独立的整数微米宽高。宽 156000 至 234000，高 736000 至 1104000，含边界 |

[参考输入](reference.data.json)含 23 个站点、28 次停靠，v11 是安托山九路，地铁标记在第 3、6、17、19、23 行。[模拟输入](demo.data.json)有 20 个站点、24 次停靠。滨海图书馆位于第 8 和 14 行，只有 v14 高亮。只改 `installation.visitId` 为 `v08` 可让高亮回到首次到达。

视图 calls 关联站点并按 seq 排序，anchor 从 calls 选出唯一的本站。终点取排后末站，图签取本站。循环以 visitId 为键，颜色以 seq 与本站次序比较。字典插入顺序、数组存储顺序、画幅均不改变这些结果。视图不读几何。换乘标记属于站点，若需区分站台应分配不同 Stop。

## 设计目标

以 921 × 4346 像素为测量坐标。图签 195x920 按毫米解释。左上为原点。表中是基准位置，完整参数和 CEL 见 [可编辑源](build.mjs)。

| 图层或节点 | 基准与行为 |
|---|---|
| paper、proof | 白底，图签始于约 (20,20)。动态拼合区、站、路、朝向、实际宽高与分片 |
| number | 线路号居中，参考外接框 (110,127) 至 (811,370)，蓝 #0154A4，Quicksand Medium，整行共用基线和横向缩放 |
| toward | 约 y 436–536，单行加粗字，按塑形后的自然宽与标题可用宽调节倍率 |
| hours、price | 左边界约 100，灰 #777777。纵向 tracks 等分两行，Service 组件接收 info.label、info.value 与字号，显示服务时间和票价 |
| rule、field、stripe | y 730–740 黄线，740–4196 蓝色站序区，其下黄底 #FFF000。共用相邻边界避免白缝 |
| direction、tip | 左侧 x 90，青色 #00A2EA 圆端竖条，13 字逐行排列，白色向下箭头 |
| itinerary | y 772 起，3392 高度按实际停靠数纵向等分。站名从 x 190 起。括号含道路，合计最多 18 个字符 |
| name | 单行 inline，按实际塑形宽和可用宽求倍率，保留字高。已过 #008DD6、本站 #0154A4、后续白色 |
| highlight | 本站黄底始于 x 180，宽度随标签推进量变化。基准图约 503 × 65，恰有一处 |
| Metro | 多层灰白矢量列车标识跟随站名末端，本站额外避开黄色底板。仅标记为真时出现 |
| Chevron | 右侧 x 827，48 个 #006DB8 向下符号，一个 pattern 均布，取消原图中部的间距突变 |
| hotline | 底部居中，深色文字、放大加粗数字 24 和热线。服务字样沿用图稿 |

横纵位置分别按画幅宽高求解，等比图标取两个缩放率中的较小值。路线号同时受宽和高限制。行高按站数重分，文字、图标不依赖原图位图。没有对成稿做非等比拉伸。原图已过站的低对比度配色予以保留，现场可读性需另验。

## 资源与复验

`node build.mjs` 从模块和随附字体生成静态契约、输入 JSON Schema 和设计文件。换站名时若出现缺字，补齐字库后再运行构建。中文来自 Noto Sans SC 常规与加粗子集，许可见 [OFL](assets/OFL.txt)。[字体脚本](fonts.py)以本目录 *.data.json 字符并集和固定文字取子集，需要 fontTools 4.63.0 与指定 SHA-256 的 Noto Sans SC 可变字体源文件，运行 `python fonts.py 字体路径`。原始可变字库不随案例分发。

线路号由 `'M' + string(line.number)` 绑定到一个 `inline`。`route.ttf` 是 [Quicksand](https://github.com/google/fonts/tree/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl/quicksand) 的 500 字重子集，按 [OFL](assets/OFL-route.txt) 更名为 GP Route Medium。执行 `python route-font.py "Quicksand[wght].ttf"` 可重建。模板保留文本，离线 Paint 与 SVG 保存塑形后的轮廓。[矢量母版](art.mjs)只定义箭头和地铁标记。字体重建不是渲染前提。原始商业字库和标志源文件未知，本例以几何与配色为复原目标。

[测试](check.mjs)覆盖两份输入各 9×9 组画幅、非整毫米、两次经过同站、模式切换、36 次长站名全部换乘、边界越界及错误引用。检查单页、顺序、分色、唯一高亮、文字与图标间隔、行带边界、视图稳定性及 Paint 重放。测试仅覆盖指定数据和测点，其他文字可能触发缺字或溢出拒绝。
