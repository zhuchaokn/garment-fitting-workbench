# Garment Fitting Workbench · 样衣试穿工作台

把参考照片、人体尺寸、面料参数和净样做成一个可分享的静态试穿页面。版师可以在打样前检查缝边和剪口，在同一页对照样衣、旋转试穿模型、逐步查看缝制工序，并下载可编辑的 A0 Illustrator 纸样（`.ai`）。

An open-source workbench for validating sewing patterns and building a static fitting page with a 3D preview, flat sewing diagrams, and full-scale editable Illustrator patterns.

[![CI](https://github.com/zhuchaokn/garment-fitting-workbench/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/zhuchaokn/garment-fitting-workbench/actions/workflows/verify.yml)
[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[发布版本](https://github.com/zhuchaokn/garment-fitting-workbench/releases) · [使用文档](docs/README.md) · [反馈问题](https://github.com/zhuchaokn/garment-fitting-workbench/issues) · [参与贡献](CONTRIBUTING.md)

## 在线演示

**[打开轻页演示 · 格纹拉链夹克 100 码](https://lightpage.hqdx.store/p/24hb19dn/)**

在线演示由轻页 LightPage 托管，可以查看样衣、旋转 3D 试穿模型并下载纸样。下方截图来自仓库自带的童装夹克示例，用于展示当前工作台的界面。

**3D 试穿** · 轻抬臂姿势、格纹布面和人台设置。

![3D 试穿界面，格纹夹克穿在轻抬臂的人台上，右侧是姿势与灯光设置](docs/images/fitting.webp)

**分步缝制** · 双层翻领的外缘车缝、留口和翻出示意。

![平面缝制界面，第五步双层翻领展示外缘车缝和翻出后的领片](docs/images/sewing.webp)

## 功能

- **参考图与 3D 试穿**。同页查看参考图和试穿效果，调整人台尺寸、姿势和面料挺度，按版型修订保存与复制试穿标注。
- **缝边校验**。检查净缝长度与吃势、对位点顺序、裁片轮廓以及漏缝和重复缝合，可导出报告。
- **纸样与制作**。逐步查看平面缝制示意，下载线稿和含缝份的 A0 原寸 `.ai`。

当前 3D 装配、A0 排版与缝制示意支持翻领拉链夹克。通用缝边检查可单独用于符合数据格式的其他衣型。合体性与面料表现仍需用样布试缝确认。

## 五分钟跑通

需要 Python 3.10+ 和支持 WebGL 的浏览器。以下命令适用于 macOS 和 Linux。Windows 可在 PowerShell 中用 `.venv\Scripts\Activate.ps1` 启用虚拟环境。

```sh
git clone https://github.com/zhuchaokn/garment-fitting-workbench.git
cd garment-fitting-workbench
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m workbench build examples/child-jacket --out dist
python -m http.server 8791 --bind 127.0.0.1 --directory dist
```

在浏览器打开 [http://127.0.0.1:8791/](http://127.0.0.1:8791/) 查看自带的童装夹克示例。同一次构建会在 `dist` 生成网页、分层 `.ai` 和构建清单。页面可直接下载纸样。轻页托管使用 `--text-assets` 构建，浏览器下载名仍为 `.ai`。[自动化调用与发布](docs/workflow.md#6-脚本与-agent-调用) · [轻页官网](https://lightpage.hqdx.store/)

## 制作自己的样衣

1. 复制[示例目录](examples/child-jacket)，在 `garment.json` 设置款式 ID、照片、人体尺寸、面料和纹理。
2. 在 `pattern.json` 填写毫米净样、缝边方向、剪口对位和保留的开口。
3. 用 `check` 校验缝边，再用 `build` 生成试穿页面。在浏览器复查、下载纸样并试缝。

```sh
python -m workbench check examples/child-jacket/pattern.json --report seam-report.json
```

将示例纸样路径替换为自己的文件即可。检查失败时命令返回非零退出码，报告会标明对应裁片、边或接缝。[完整制作流程](docs/workflow.md) · [数据格式](docs/data-format.md) · [缝边检查说明](docs/seam-validation.md)

## 开发与贡献

装好 Python 依赖和 Node.js 20+ 后，运行与 CI 相同的检查。

```sh
bash scripts/run_tests.sh
```

[贡献指南](CONTRIBUTING.md) · [开发与验证](docs/development.md) · [代码地图](docs/architecture/overview.md)

## 许可证

项目源码采用 MIT 许可证。内置 Three.js r160 保留其版权和 MIT 许可。示例参考图由程序生成，自行提供的照片、纸样和纹理依其原有权利管理。[项目许可证](LICENSE) · [Three.js 许可证](site/fit/three-license.txt)
