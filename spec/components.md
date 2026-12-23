# design/0.3 组件与约束

组件负责复用设计，约束负责分配矩形。以下文档可直接交给 `preparePublication`。右色块先画，横向位置依赖后声明的左色块。两个色块共用一份组件定义。

```json
{
  "version":"design/0.3", "expression":"cel-core/0.1", "resources":{},
  "schema":{"version":"types/0.1","root":{"record":{}}},
  "components":{
    "Swatch":{
      "params":{"ink":"string"},
      "body":{"id":"plate","kind":"rect","x":0,"y":0,
              "width":{"cel":"box.width"},"height":{"cel":"box.height"},"fill":{"cel":"props.ink"}}
    }
  },
  "outputs":[{
    "id":"pair","width":120000,"height":40000,"layout":{"kind":"single"},
    "body":{"id":"layout","kind":"constraints","children":[
      {"horizontal":{"after":"left","start":6000,"end":4000},"vertical":{"size":20000,"end":4000},
       "body":{"id":"right","kind":"use","component":"Swatch","args":{"ink":"#184B66"}}},
      {"horizontal":{"start":4000,"size":{"cel":"box.width / 3"}},"vertical":{"start":4000,"end":4000},
       "body":{"id":"left","kind":"use","component":"Swatch","args":{"ink":"#FF8158"}}}
    ]}
  }]
}
```

## 调用与身份

- 可选 `components` 是最多 64 项的 Name 字典。每项必须有 `params` 和 `body`。`params` 是最多 32 项的 Name 字典，值为 `int | bool | string`。0.4 将参数扩展到[完整值类型](bindings.md)，作用域仍封闭。`use.component` 是静态定义名。`args` 必填且与参数逐项对应，在调用方作用域按参数名排序求值，接受字面量与同类型 CEL。
- 被调用者只接收 `props` 参数记录与已分配的 `box`。调用方需显式传递数据、重复项或前置输出事实。所有定义都接受编译检查，引用须存在。禁止递归，包括未调用或隐藏分支。任一调用链最多 16 个定义。一次合成中所有实例共享展开、表达式和绘制预算。
- 全文源节点 ID 唯一。`use` 自身记录调用处，进入组件体时把该 `use.id` 追加到 `instances`。`keys` 独立保留重复项身份。上例两次 `plate` 的调用栈分别为 `["right"]` 和 `["left"]`。参数出错定位调用处，组件体出错定位定义处并附调用栈。

## 每轴独立求解

`constraints.children` 含 1 至 256 个 `{horizontal,vertical,body}`。两个轴均从 `start,end,size` 恰选两项。`start/end` 是距父盒起止边的非负间距，`size` 是正长度，单位为整数微米，上限 10000000。均可绑定 CEL，读取父盒尺寸。可选 `after` 必须与 `start` 同现，引用同级 `body.id`，把起点基准改为被引用盒在该轴的末端。`end` 始终相对父盒。

给定父长 `L` 和起点基准 `b`（未引用时为 0），仅按给出的两项解 `p=b+start`、`q=L-end`、`q-p=size`。必须满足 `0≤p<q≤L`，叠加重复位移后仍须在已分配的父盒内。先横后纵，各自按依赖顺序求解，禁止同轴成环。两轴全部完成后按声明顺序绘制，允许重叠。每个子项获得独立原点和 `box`。即使 `body.when` 为假，仍保留该项位置。上例右色块原点为 (50000,16000)，尺寸为 66000 × 20000 µm。

缺失引用、循环、超深和约束不完整在编译期拒绝（`COMPONENT_REF / COMPONENT_CYCLE / COMPONENT_DEPTH / CONSTRAINT_REF / CONSTRAINT_CYCLE / CONSTRAINT_AXIS`）。运行时无合法区间以 `layout / CONSTRAINT_BOUNDS` 指向具体轴。[可执行测试](../test/components.test.mjs)覆盖上述文档与失败路径。
