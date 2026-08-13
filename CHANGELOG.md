# Changelog

## [Unreleased] - 2026-08-11

### Added

- 建立纯前端 OCR 项目骨架，目标为浏览器本地识别，不上传用户图片。
- 增加 tiny、small、medium 三档模型的选择与按需加载设计。
- 增加左侧原图、右侧识别结果、文本/JSON/CSV 导出需求。
- 增加产品需求、技术设计和开发文档。
- 下载 PaddlePaddle 官方 Hugging Face PP-OCRv6 Tiny、Small、Medium 的六个 ONNX 模型及对应元数据和字符集。
- 增加按原图行显示方式：基于文本框坐标合并同一行片段，并按从左到右顺序显示。
- 增加固定中英文 OCR 样本、基准文本和 90% 准确率门槛回归命令。

### Changed

- AI 部署提示改为直接引用公开 GitHub 仓库地址，并明确要求部署者拥有 Cloudflare 账号和已托管的可用域名。
- README 的首选部署入口改为可直接发送给 AI 助手的 Cloudflare 部署指令；开发文档保留本地配置与验证约束。
- 公开仓库改用本地 `deployment.config.json` 生成 Worker 路由和模型清单；真实页面域名、模型资源地址及其生成文件均不再提交到 Git。
- 重写 README 的项目简介和 Cloudflare Workers 部署步骤，并补充模型资源、CORS 与本地配置说明。
- 将页面发布配置从 Sites 迁移为 Cloudflare Workers：新增 `wrangler.jsonc`、移除 Sites 专属打包钩子，并在 `npm run deploy` 中清除发布目录的 ONNX/WASM 副本。
- 将 ONNX Runtime 的四个 `.mjs` 加载器发布到 R2，与既有 `.wasm` 文件配套，修复生产环境动态导入运行时失败。
- 将页面切换为公开的 Cloudflare Workers 自定义域名，并完成页面、运行时加载器与模型资源的线上读取验证。
- 生产页面从 Cloudflare R2 自定义域名按需加载 ONNX 模型、字符集和 ONNX Runtime WASM，不再把大文件放入页面发布包。
- 记录页面域名和模型域名的用途，并说明预留域名不应被误写为已发布页面。
- 将站点访问方式改为公开，访客无需通过 ChatGPT 登录即可使用 OCR 页面。
- 移除页头右上角“图片不上传”标识；原图区域中央加号可直接打开本地图片选择器。
- 补充 OCR 预处理经验：长文本按比例使用动态输入宽度，检测框裁切保留边距，并以固定样本准确率作为参数调整的验收条件。
- 将站点模板标题和默认页面定位调整为浏览器端 OCR 工作台。
- 将三档 PP-OCRv6 检测模型清单统一标记为 DBNet 后处理，并记录本地模型校验结果。
- 本地开发时不再把 ONNX Runtime WASM 强制指向不存在的 `/ort/` 目录；外部模型资源仍可通过清单或环境变量指定运行时目录。
- 将控制面板改为双列网格，错误状态固定在下一行并支持长 URL 换行，避免挤压识别和清空按钮。
- 将本地开发和生产启动脚本的默认前端端口固定为 `3003`。
- 开发模式不再启动 Miniflare；Cloudflare Worker 插件仅在生产打包期间加载，修复 Windows 本地开发的 `ERR_RUNTIME_FAILURE`。
- 识别阶段改用动态宽度输入、检测框留白和 Softmax 概率置信度，修复长文本压缩、字形截断和 0% 置信度问题。

### Removed

- 移除首页对模板加载骨架的依赖。
- 移除未接入的 D1/Drizzle、ChatGPT 登录、Worker 图片优化、空 Next 配置和默认模板资源；部署与 OCR 运行不再保留这些配置项。
