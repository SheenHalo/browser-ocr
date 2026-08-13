# Browser OCR

一个可自行部署的浏览器端 OCR 工作台。用户在页面中选择或拖入图片，文字检测和识别都在浏览器本地执行；图片内容、识别中间结果和导出文件不会发送到应用服务器。

项目使用 PP-OCRv6 ONNX 模型和 `onnxruntime-web`，提供 Tiny、Small、Medium 三档模型，支持文本框标注、逐项/按原图行阅读，以及 TXT、JSON、CSV 导出。

## 功能

- 本地选择或拖入图片，不上传用户图片，也不提供图片上传接口。
- Tiny、Small、Medium 按需下载和推理，支持 WebGPU 与 WASM 回退。
- 显示文本、置信度和原图坐标；可将同一原图行的文字合并阅读。
- 导出 TXT、JSON、CSV。
- 包含固定中英文样本和准确率回归脚本，阈值为 90%。

## 本地运行

需要 Node.js `>=22.13.0`、npm，以及 Python（仅运行 OCR 回归脚本时需要）。

```powershell
npm ci
npm run dev
```

打开 `http://localhost:3003`。开发服务器不运行 Cloudflare Worker；它只提供前端开发体验。

常用检查：

```powershell
npm run lint
npm test
npm run test:ocr-sample
```

`test:ocr-sample` 使用 `examples/ocr-slow-down/snipaste-slow-down.png`，将本次结果写入该目录，并要求归一化字符准确率不低于 90%。

## 让 AI 部署到 Cloudflare

使用前，你必须拥有一个 Cloudflare 账号，以及一个已添加到该 Cloudflare 账号、DNS 状态正常的可用域名。将下面整句话发送给你常用的 AI 助手即可：

```text
请将 https://github.com/SheenHalo/browser-ocr.git 这个 Browser OCR 项目部署到我的 Cloudflare Workers。我已有 Cloudflare 账号和一个已在 Cloudflare 托管、可用的域名；请使用该账户中的自定义域名和 R2 模型存储，按仓库 README 配置模型 CORS 并完成页面与 OCR 实测；不要把域名、密钥或本地部署配置提交回 GitHub。
```

AI 助手需要 GitHub 与 Cloudflare 的操作权限，并会向你询问要使用的页面域名。模型目录、运行时文件和 CORS 规则已在仓库文档中说明；AI 应使用这些说明完成模型发布和验证。没有 Cloudflare 账号或已托管的可用域名时，无法绑定 Workers 自定义域名。

仓库已忽略 `deployment.config.json`、`wrangler.jsonc` 和 `public/models/manifest.json`。它们会保存每个部署实例的域名与模型地址；公开仓库只保留对应的 `*.example` 模板。

如需人工排障或不使用 AI，可参阅 [开发说明](docs/DEVELOPMENT.md#3-本地部署配置) 中的命令行配置方式。

## 配置与隐私

- `deployment.config.json`、`wrangler.jsonc` 和 `public/models/manifest.json` 只保留在本地，适合存放每个部署实例的域名。
- 页面不包含数据库、账号系统、服务端图片转换或 ChatGPT 登录。
- 图片通过浏览器的 `File`、`ImageBitmap`、Canvas 和内存对象处理；模型 CDN 只会收到模型资源请求，不会收到图片内容。
- 模型文件建议使用版本化路径并设置长期缓存；更新模型时更换路径版本，而不是覆盖旧文件。

## 项目结构

```text
app/                 页面与浏览器端 OCR 实现
worker/              Cloudflare Worker 入口
public/models/       模型清单模板、字符集和模型元数据
scripts/             部署配置生成、发布准备和 OCR 回归脚本
examples/            固定 OCR 回归样本
docs/                产品、开发和技术设计文档
```

## 文档

- [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md)：本地开发、模型接入和验证。
- [`docs/TECHNICAL-DESIGN.md`](docs/TECHNICAL-DESIGN.md)：架构、模型适配和部署设计。
- [`docs/PRD.md`](docs/PRD.md)：产品需求和验收标准。
- [`CHANGELOG.md`](CHANGELOG.md)：变更记录。
