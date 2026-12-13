# 系统与代码地图

工作台以款式目录为输入。Python 执行纸样验证和静态构建，浏览器读取构建结果并运行试穿与平面缝制交互。这样同一份净样可以追到校验报告、网格和纸样下载，成品页面可以直接交给静态托管。

## 输入到页面

1. 从[数据格式](../data-format.md)准备款式配置和净样。CLI 的 `check` 读取净样，输出每条净缝的报告。该命令适用于遵循同一缝边格式的不同衣型。
2. `build` 先验证净样，再读取参考图、人台和面料配置。夹克适配器编译网格、缝点及收口数据，用同份净样生成线稿和 A0 Illustrator 纸样。
3. 构建写入临时目录，完成后替换上一次生成目录。浏览器加载静态页面与项目参数，展示参考图、3D 试穿、分步平面缝制和可下载纸样。

标准款和开襟绗棉款的浏览器模块入口及其静态依赖共用构建生成的版本参数。该参数由生成的脚本内容决定，与纸样和试穿反馈的版本标识独立。

## 代码入口

| 要改的行为 | 入口 |
| --- | --- |
| 命令参数、退出码和构建目录 | [workbench/__main__.py](../../workbench/__main__.py) 的 `main()` 和 `build()` |
| 图片路径、人体参数、格纹和面料预设 | [workbench/config.py](../../workbench/config.py) 的 `load_config(project)` |
| 裁片闭合、缝边方向、对位和吃势 | [workbench/pattern.py](../../workbench/pattern.py) 的 `validate(pattern)` 和 `compare_rails()` |
| 夹克部件、开口和网格边界 | [workbench/mesh.py](../../workbench/mesh.py) 的 `adapter_data(pattern)` 和 `compile_pattern(pattern)` |
| A0 排版、缝份、线稿 | [workbench/printouts.py](../../workbench/printouts.py) 的 `generate_ai()` 和 `generate_pngs()` |
| Illustrator 分层矢量写入 | [workbench/illustrator.py](../../workbench/illustrator.py) 的 `IllustratorSheet` |
| 配置导出、反馈修订号、HTML 和构建清单 | [workbench/site.py](../../workbench/site.py) 的 `build_site()` 和 [templates/](../../templates/) |
| 开襟绗棉版式、上线静态包及离线对照 | [workbench/barn_jacket/](../../workbench/barn_jacket/)、[workbench/offline.py](../../workbench/offline.py) |
| 参考图切换和图片放大 | [site/page.js](../../site/page.js) |
| 试穿交互、侧光、视角及标注落点 | [site/fit/viewer.js](../../site/fit/viewer.js) |
| 按款式和修订号读写标注与历史 | [site/fit/note-store.js](../../site/fit/note-store.js) |
| 肩颈曲面、人台与碰撞轮廓 | [site/fit/body-form.js](../../site/fit/body-form.js)、[site/fit/form-surface.js](../../site/fit/form-surface.js)、[site/fit/mannequin.js](../../site/fit/mannequin.js) |
| 拉链夹克初始装配、布料约束、贴图和领边 | [site/fit/assembly.js](../../site/fit/assembly.js)、[site/fit/cloth.js](../../site/fit/cloth.js)、[site/fit/materials.js](../../site/fit/materials.js)、[site/fit/collar-finish.js](../../site/fit/collar-finish.js) |
| 共用布料步进、人体碰撞和开襟衣身适配 | [site/fit/cloth-solver.js](../../site/fit/cloth-solver.js)、[site/fit/body-collision.js](../../site/fit/body-collision.js)、[site/fit/shell-drape.js](../../site/fit/shell-drape.js) |
| 分步平面缝制图 | [site/fit/sewing-plan.js](../../site/fit/sewing-plan.js) 的 `sewingSteps` |
| 示例输入与回归 | [examples/child-jacket](../../examples/child-jacket)、[tests/](../../tests/) |

## 改造边界

- 换同类夹克的图、尺寸、面料或净样，从独立款式目录开始。当前 3D 装配、打印排版和工序图依赖夹克角色和边名。增加新衣型时，沿用通用净缝校验，并为新部件补齐构建与浏览器映射。开襟款默认按净样、人台尺寸和姿势生成几何试穿预览。袖山沿袖窿装配并过渡到袖筒，袖筒成形后的横截面围长取自袖底两条净缝线之间的纸样宽度。离线对照使用同一网格与缝线，领片和辅件随所选结果的衣身装配。
- 纸样和人台配置用毫米，浏览器中部分人体读数显示为厘米。换算集中在页面边界，便于用纸样坐标回查标注。
- 反馈修订号由网格版本及款式版本、纹理、人体、材料和默认值派生。浏览器在款式和修订号下保存标注。复核反馈时用相应版本的输入重建页面。
