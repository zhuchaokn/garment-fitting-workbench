# 数据格式

参照 [例款网页配置](../examples/child-jacket/garment.json) 和 [例款净样](../examples/child-jacket/pattern.json)。每个款式目录含两个 UTF-8 JSON 文件。生成文件无需手改。

## garment.json

| 字段 | 单位或类型 | 说明 |
| --- | --- | --- |
| `id` | 小写英文 slug | 浏览器本地标注命名空间，每款独立 |
| `title`、`size`、`description` | 文本 | 页面标题、参考尺码与款式摘要 |
| `version`、`aiName` | 文本 | 可选版本标签和 A0 下载文件名。每轮交付使用新的 `version`，升版后旧点进入历史，本版从空画布开始。缺省为款式 ID 加 `-a0.ai`。旧输入的 `pdfName` 仍可作为文件名来源，自动换成 `.ai` 后缀 |
| `photos[]` | 数组 | 每项给 `image`、`label`、`alt`，可选 `preview`；技术示意可用 `generated` |
| `printHelp`、`neckHelp`、`sewing[]` | 文本 | 打印说明、颈围说明和制作要点 |
| `mannequin` | mm | `height` 身高、`shoulderWidth` 肩宽、`chestSize` 胸围、`waistSize` 腰围、`hipSize` 臀围、`neckSize` 颈围 |
| `mannequinPresets[]` | 数组、mm | 可选人台型号。每项提供唯一 `id`、显示名 `label` 和与 `mannequin` 相同的六项尺寸。`reference` 指向基准人台，由页面生成。 |
| `plaid` | mm、颜色 | `style` 可选 `solid` 或 `plaid`，`width/height` 重复间距，`firstX/firstY` 对格偏移，`baseColor/lineColor` 支持六位十六进制 |
| `plaid.warpGapMm/warpWidthMm` | mm | 经向双线的间距和线宽 |
| `plaid.weftGapMm/weftWidthMm` | mm | 纬向双线的间距和线宽 |
| `defaults` | 枚举、百分比 | `pose` 用 `rest` 或 `lift`，`hemElastic`、`cuffElastic` 以衣片开口为基准 |
| `material` | 对象 | 面料预设和覆盖值 |

示例照片配置。

```json
{"image":"photos/front.jpg","preview":"photos/front-small.webp","label":"正面","alt":"夹克的平铺正面"}
```

面料的最简配置。

```json
{"preset":"soft-woven","name":"薄棉梭织","thicknessMm":1.1}
```

| 面料字段 | 范围 | 用途 |
| --- | --- | --- |
| `preset` | `soft-woven`、`medium-woven`、`structured-woven` | 柔软、中等挺度、挺括 |
| `thicknessMm` | 0.5–8 mm | 默认厚度、衣片与人台间隙 |
| `stiffness` | 0–100 | 默认弯曲挺度滑块 |
| `warp`、`weft`、`bias` | 0.05–1 | 经、纬、斜向的伸长约束强度 |
| `bendMin`、`bendMax` | 0–1 | 滑块对应的弯曲约束范围 |
| `clearanceMm` | 0–20 mm | 衣片碰撞间隙的基础值 |
| `collarSupport` | 0–1 | 双层领与粘衬的近似支撑 |

约束数值越大越接近输入版型与初始弯曲形状。这些是近似模拟系数，不是材料实验室报告中的杨氏模量。

## pattern.json

纸样坐标 `x` 向右，`y` 向下，所有长度用毫米。用净样坐标定义每片的边，缝份单独通过 `seamAllowanceMm` 指定。轮廓有明确的首尾，拼接成闭合多边形。相邻边共用端点。

```json
{
  "points": [[58, 0], [80, 6], [118, 17], [166, 31]],
  "notches": [
    {"id":"shoulder-neck","index":0},
    {"id":"shoulder-arm","index":3}
  ]
}
```

| 字段 | 说明 |
| --- | --- |
| `units` | `mm` |
| `adapter` | 构建示例用 `zip-jacket-v1` |
| `seamAllowanceMm` | 纸样向外生成的缝份，对折边免加 |
| `panels.<id>.edges` | 按轮廓顺序排列的对象。每条边包含 `points` 和 `notches` |
| `panels.<id>.label/role/side` | 面向人显示的名称、夹克角色、左右符号 |
| `seams[]` | ID，A、B 两组缝边引用，计划吃势 `easeMm` 和 `toleranceMm` |
| `openEdges[]` | 保留边的 `panel`、`edge`、`purpose` |
| `accessories[]` | `pocket`、`flap`、`chest`，以左前片坐标填写轮廓。袋盖/装饰袢也提供 `snap` |
| `facings.front/back` | 前后贴边的完整净样多边形 |
| `bands.hem/cuff` | 下摆、袖口的套管净长 `cutMm` 与折好后的宽度 `widthMm` |

缝合引用可用 `reverse` 反转。如果两边各用不止一条边，依实际顺序排列，接头用同名记号连起来。默认 `easeMm=0`，正数表示 B 边比 A 边长，负数表示 A 边预留吃势。网格适配器要求左右镜像件共用纸样坐标，展现在 3D 中时按 `side` 区分。

翻领拉链夹克的固定角色是 `front_left`、`front_right`、`back`、`sleeve_left`、`sleeve_right`、`collar_left` 和 `collar_right`。部件所需边名与顺序以 [适配器清单](../workbench/mesh.py) 和示例文件为准。只调用 `check` 时可使用自定义角色和边名。


## 开襟绗棉夹克输入

复制 [绗棉夹克示例](../examples/barn-jacket/) 后，可在款式目录的 `inputs` 下编辑 JSON。该适配器提供按扣开襟、外张立领、贴袋和包边的固定版式。

| 文件 | 用途 |
| --- | --- |
| `style.json` | 款式 ID、名称、尺码标签、成衣胸围、衣长、袖长、前后领深和领角长度。`shoulderSpanMm` 是净样两侧肩端的横向总宽，`shoulderDropMm` 是肩颈点到肩端的落差，`sleeveCapHeightMm` 是袖山顶到两侧腋点连线的高度，默认分别为 274、26、75 mm。袖山按前后袖窿净长重算。尺寸均用毫米，支持范围见 [版式参数](../workbench/barn_jacket/draft.py)。 |
| `mannequins.json` | 基准人台 `reference` 与可选型号 `presets`。每个人台填写六项毫米尺寸。 |
| `quilting.json` | 斜向菱格的宽度、角度和布面颜色。 |
| `release.json` | 当前 `version` 和可选的历史修订号。 |
| `reference.jpg` | 可选的款式参考图片。 |
| `offline-material.json` | Blender 对照参数。克重使用 g/m²，其余包括拉伸、压缩、剪切、弯曲、摩擦和碰撞间隙。示例为估值。 |

变更尺寸后构建会重新计算净缝线、裁片、排版和试穿网格。不同款式结构通过独立适配器接入。
