# 00　Chrome 实测记录

脚本：[canvas_probe.py](experiments/canvas_probe.py)，系统 Chrome 159.0.8154.107（Playwright `channel="chrome"`，与[合规脚本](../../conformance/verify.py)相同）。所有读数通过 `getImageData` 取设备像素，不受当前变换影响。

| 编号 | 试验 | 读数 | 结论 |
|---|---|---|---|
| E1 | 两个不透明黑矩形以 `globalAlpha=0.5` 逐个绘制；对照：先在离屏画布以不透明绘制，再以 `globalAlpha=0.5` 整体 `drawImage` 一次 | 逐个：独占区 128、重叠区 192；离屏一次：128、128 | Canvas 2D 没有组透明度，`layer` 隔离组必须经离屏缓冲合成一次 |
| E2 | 在单位矩阵下 `clip()` 矩形 x∈[10,60)，随后 `translate(40,0)` 再填充 x∈[−60,140) 的矩形 | x=30、55 为 255；x=65、95 为 0 | 裁剪区在 `clip()` 时按设备空间捕获，之后的变换不移动裁剪框；gen-paint 的“裁剪框用页坐标、子序列自由变换”与此一致 |
| E3 | `setTransform(2,0,0,1,0,0)`，`lineWidth=10`，分别画水平线与竖线 | 水平线厚 10 px，竖线厚 20 px | 描边宽度随 CTM 缩放，非均匀缩放产生粗细不匀的描边；Paint 的单一笔宽不能表达这种结果 |
| E4 | `shadowBlur=8` 的 20 px 方块，分别在 `scale(1)` 与 `scale(4)` 下绘制（用户坐标相应缩小） | 模糊外延均为 12 px | 阴影模糊不随 CTM 缩放，效果坐标空间与几何坐标空间不同 |

复现：在仓库根目录运行 `python -B .scratch/canvas-conflicts/experiments/canvas_probe.py`。试验只证明指定 Chrome 版本的指定采样点，不能据此推断所有浏览器或印版一致。
