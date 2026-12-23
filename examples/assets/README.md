# 示例资产

[coast.jpg](coast.jpg) 取自 Jon Sullivan 的公有领域照片 [Big sur ocean coastlines](https://commons.wikimedia.org/wiki/File:Big_sur_ocean_coastlines.jpg)。保留 960 × 1280 像素，重新编码为基线 JPEG 并移除元数据。实际字节摘要见 [folio.design.json](../folio.design.json)。

[四套示例字体](fonts/README.md)来自 Google Fonts 的 Noto 系列，随附 OFL 许可和选字说明。它们是示例子集。真实稿件应提供覆盖目标文字的字体。

样例程序只读取明确指定的本地文件。接入自己的资产库时，将已获准使用的文件读为 Uint8Array，按资源 ID 提供。远程资产可由宿主先获取并缓存，示例不会主动访问清单里的 URI。
