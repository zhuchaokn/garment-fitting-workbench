# 参与贡献

## 报告问题

先在 GitHub Issues 搜索是否已有记录。提交问题时，写明复现步骤、预期结果、实际结果，以及使用的工作台版本或提交号。

- 缝边和纸样问题可附上 `check` 输出的错误位置、接缝 ID，以及能复现的最小纸样。
- 3D 试穿问题可粘贴页面复制出的反馈，并补充浏览器版本。反馈里的版型版本、裁片、纸样坐标、姿势和视角可帮助定位。
- 优先用仓库示例复现。发布照片或纸样前，确认可以公开分享。

[GitHub Issues](https://github.com/zhuchaokn/garment-fitting-workbench/issues)

## 提交修改

1. Fork 仓库并创建分支，按[开发与验证](docs/development.md)定位和修改。
2. 从仓库根目录运行 `bash scripts/run_tests.sh`。改动页面或 3D 交互时，复核受影响的[试穿步骤](docs/workflow.md#4-从用户入口复核)。
3. 提交 PR，说明解决的问题、复现或验证方式，以及数据格式有无变化。修改参数或制作流程时同步更新相关文档。

贡献使用项目的 [MIT 许可证](LICENSE)。
