# 示例字体

四份文件均为静态 TrueType 子集，字重 400，默认字宽，1000 单位／em。仅供示例和互操作测试，覆盖范围以各文件的 Unicode cmap 为准。宿主按字节提供字体，无需安装到系统。

| 文件 | 上游 / 许可 | 码点 / 字形 | 选择依据 |
|---|---|---:|---|
| [song.ttf](song.ttf) | [Noto Serif SC](https://github.com/google/fonts/tree/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl/notoserifsc) · [OFL](OFL-song.txt) | 520 / 947 | 三份编辑出版设计和数据中的基本汉字、全角符号及标点 |
| [han.ttf](han.ttf) | [Noto Sans SC](https://github.com/google/fonts/tree/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl/notosanssc) · [OFL](OFL-han.txt) | 2,424 / 2,863 | 2,230 个汉字、全角符号及标点。无 ASCII 字母、数字或空格 |
| [latin.ttf](latin.ttf) | [Noto Sans](https://github.com/google/fonts/tree/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl/notosans) · [OFL](OFL-latin.txt) | 1,129 / 1,585 | 拉丁字母、扩展字、组合重音、数字、空格及常见符号 |
| [arabic.ttf](arabic.ttf) | [Noto Sans Arabic](https://github.com/google/fonts/tree/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl/notosansarabic) · [OFL](OFL-arabic.txt) | 1,268 / 1,415 | 阿拉伯文及扩展、变体、附标、空格和数字 |

字体按 [SIL OFL 1.1](https://openfontlicense.org/open-font-license-official-text/) 随示例分发。子集改名为 Paint Sample Song、Paint Sample Han、Paint Sample Latin、Paint Sample Arabic，保留版权、许可和字形替换及定位表，去除可变轴和 hinting。转发字体时请保留相应的 OFL 文本。汉字选择参考 [Unicode CLDR 47 的简中常用字符](https://www.unicode.org/cldr/charts/47/summary/zh.html)，附 [Unicode 许可](LICENSE-CLDR.txt)。

## 复核

在项目根目录运行以下命令。仅复建字体需要 Python。首次运行从固定版本下载 Google Fonts、CLDR 数据与许可到 `out/font-work/`，校验原件 SHA-256，再逐字节比对随包文件。缓存齐全时无需联网。

```sh
python -m pip install fonttools==4.63.0
python -B conformance/subset-fonts.py
```

[复建脚本](../../../conformance/subset-fonts.py)列出上游版本、摘要和选字范围。调整用字后，显式加 `--install` 更新样例字体和许可，再同步设计中的摘要及合规测试。更换字体版本或字形集时，必须重新塑形与排版，旧字形 ID 不能复用。
