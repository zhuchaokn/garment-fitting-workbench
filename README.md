# Garment Fitting Workbench · 样衣试穿工作台

用照片、人体尺寸、面料参数和纸样净边生成一个可分享的静态页面。页面包括参考图、可旋转的 3D 试穿、位置标注、分步平面缝制演示、线稿与 A0 原寸纸样。

仓库附有一个数据合成的童装夹克示例。当前页面的 3D 装配、A0 排版和工序图接入了翻领拉链夹克；缝边检查器也可独立检查遵循同一格式的其他裁片。

## 五分钟跑通

需要 Python 3.10+。Node.js 20+ 仅用于运行 3D 自动测试；打开生成后的页面只需要普通静态 HTTP 服务和支持 WebGL 的浏览器。

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m workbench build examples/child-jacket --out dist
python -m http.server 8791 --bind 127.0.0.1 --directory dist
```

在浏览器打开 [http://127.0.0.1:8791/](http://127.0.0.1:8791/)。构建产物可部署到任意静态托管。A0 下载嵌入页面，托管端无需支持独立 PDF 文件上传。

## 把自己的样衣做进去

1. 复制 [示例目录](examples/child-jacket)，给新款设置独立的 `id`。在 `garment.json` 中填参考图、人体尺寸、纹理和面料预设。
2. 用 `pattern.json` 填各裁片的净样轮廓、命名缝边、对位点、配对方向和需要保留的开口。
3. 先运行 `check`。修复对位、方向、长度或轮廓错误，再运行 `build`。
4. 在浏览器复查穿着轮廓和分步缝制，下载纸样。剪样布试穿，按实物复核松量、肩线、袖长和过手量。

[完整制作流程](docs/workflow.md) · [字段与坐标约定](docs/data-format.md) · [缝合自动检查](docs/seam-validation.md)

## 裁缝的自动化测试

```sh
python -m workbench check examples/child-jacket/pattern.json --report seam-report.json
python -m unittest discover -s tests -v
python -m workbench build examples/child-jacket --out dist
npm test
```

`check` 在报表中逐条列出 A、B 侧净缝长、计划吃势和允许误差。长度不符、对位点错序、漏缝、重复缝合或轮廓有缺口时返回非零退出码。构建还会检查三角网格是否完整保留边界，Node 测试会让同一份网格在两种姿势下落稳并检查对应缝点。

**适用范围**。缝边检查能发现基础数据错误。面料手感、真实缝制工艺、整件布料自碰撞和真人合体性仍须验证。

## 许可证

本项目采用 [MIT](LICENSE)；内置的 Three.js r160 保留 [原版权与 MIT 许可](site/fit/three-license.txt)。示例图片由程序生成。项目目录里自行提供的照片和纸样依其原有权利管理。
