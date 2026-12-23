# 外部资源与离线重放 · 0.2

[标准](standard.md) · [绘制文档](paint.md) · [资源边界测试](../test/resources.test.mjs)

## 声明与绑定

Design 的 `resources` 按逻辑 ID 声明资源。在 `gen-paint/publish` 中调用 `preparePublication(design, bytes)`，只有绑定成功才会得到可复用计划。下例是 `design.resources` 的完整值，宿主以 `bytes.coast` 提供 960 × 1280 px 的[样例照片](../examples/assets/coast.jpg)。

```json
{
  "coast": {
    "kind": "image",
    "mediaType": "image/jpeg",
    "uri": "assets/coast.jpg",
    "sha256": "15aef62c926954fe84777e8dc7cb9b91dbf756632149899713289e8ffd867b40"
  }
}
```

- 逻辑 ID 长度上限为 128，匹配 `[A-Za-z_][A-Za-z0-9_]*`。每条声明只含上述四个必填字段。`kind` 和 `mediaType` 的合法组合见下表。
- `uri` 是交给宿主的定位提示，允许相对路径和自定义协议。长度为 1 至 2048 个 UTF-16 单元，要求合法 Unicode，排除 ECMAScript 空白、C0、DEL 和 C1 控制符。相对路径基址、访问权限、网络、重试、缓存与许可证均由宿主负责。SDK 不解释 URI，不按声明访问网络、磁盘或宿主字体库。
- 宿主按相同 ID 提供 `Uint8Array` 字节字典。两个字典均只允许普通对象或空原型对象，成员必须是自有、可枚举的数据属性。按 ID 升序逐件复制视图范围、验证 SHA-256 小写十六进制摘要与格式。拒绝共享内存、缺件、多给和不匹配，未使用的资源同样验证。摘要确定内容，不证明来源可信或获准使用。
- 字节绑定先于对数据求值。相同 URI 的字节改变必须更新摘要、重新绑定。重复引用不重新加载。同一内容用不同 ID 声明时，预算按声明逐项累加。禁止将 CEL 的字符串直接用作 URI 加载。

## 支持范围

只接受以下子集。其他图像应由宿主先应用方向、色彩和像素比例转换，输出合规静态文件，再按最终字节计算摘要。

| kind | mediaType | 文件约束 |
|---|---|---|
| `font` | `font/ttf`、`font/otf` | 单个原始 [OpenType sfnt](https://learn.microsoft.com/en-us/typography/opentype/spec/otff)，分别为 TrueType 和 CFF 或 CFF2 轮廓。要求 8 个公用表，目录按标签升序，表四字节对齐且范围无重叠。校验字头、横向度量容量和 TrueType 字形偏移。排除 TTC、WOFF、WOFF2 |
| `image` | `image/png` | [PNG](https://www.w3.org/TR/png-3/) 8 位非交错灰度、灰度加 alpha、RGB 或 RGBA，最多 4096 个块。除 IHDR、连续 IDAT、IEND 外，只允许 IDAT 前各一次的 sRGB、标准 sRGB 的 gAMA 与 cHRM、方形像素 pHYs。检查 CRC、限量解压后的行长度和过滤器。无调色板、动画、EXIF 或 ICC |
| `image` | `image/jpeg` | [JFIF](https://www.w3.org/Graphics/JPEG/jfif3.pdf) 1.00 至 1.02，[基线 JPEG](https://www.w3.org/Graphics/JPEG/itu-t81.pdf) 8 位单扫描，灰度或 YCbCr，方形像素。仅 SOI、无缩略图 APP0、DQT、DHT、SOF0、SOS、EOI，表标识不可重定义。按分量 1 至 3 排列，亮度采样每轴 1 或 2，色度均 1。检查霍夫曼编码和块计数。无渐进、重启标记、EXIF、ICC 或 CMYK |

这些预检不能保证每个字形可用、字体内部所有表都有效或不同设备解出的像素完全相同。像素宽高用于求取纵横比，物理尺寸由布局决定。

## 预算与独立重放

| 范围 | 上限 |
|---|---|
| Design 资源 | 64 项，每项大于 0 且至多 32 MiB，合计 40 MiB |
| 图片 | 每边 1 至 16384 px，单张至多 16777216 px，合计 67108864 px |
| Paint 图片 | 64 项，原始字节合计 32 MiB，仍受单件和像素上限约束 |

Paint 的 `assets` 按 ID 保存 `{mediaType,sha256,width,height,base64}`。使用 [RFC 4648](https://www.rfc-editor.org/rfc/rfc4648.html#section-4) 标准字母表、必要的等号填充、无换行且尾部未使用位为零。重放时独立解码并复核摘要、格式和像素宽高。不得携带 URI。文字使用已决轮廓，重放不加载字体。

绑定失败的阶段是 `link`，路径指向 `/resources/{id}` 或其字段。重放资源失败属于 `paint`，路径指向 `/assets/{id}` 或其字段。常用错误码包括 `RESOURCE_MISSING`、`RESOURCE_EXTRA`、`RESOURCE_HASH`、`RESOURCE_LIMIT`、`FONT_FORMAT`、`IMAGE_FORMAT`、`IMAGE_LIMIT`、`IMAGE_BASE64` 和 `IMAGE_DIMENSIONS`。任一失败即拒绝本次结果，禁止静默替换或留白。
