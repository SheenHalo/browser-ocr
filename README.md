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

## 部署到 Cloudflare Workers

部署由一个本地配置文件驱动。真实域名和模型 CDN 地址不会进入 Git；仓库只包含示例配置。因此，公开仓库可直接分享，而每个部署者只需要填写自己的域名。

### 1. 准备模型静态资源

将 PP-OCRv6 的 `det.onnx`、`rec.onnx`、`charset.json` 上传到你自己的对象存储或 CDN，目录应为：

```text
ppocrv6/{tiny|small|medium}/v1/{det.onnx,rec.onnx,charset.json}
ort/
```

`ort/` 必须同时包含 ONNX Runtime 的 `.mjs` 加载器和匹配的 `.wasm` 文件。模型来源、许可证和文件对应关系见 [`public/models/README.md`](public/models/README.md)。ONNX 权重被 `.gitignore` 排除，不会上传到仓库或 Worker 静态资源包。

如果模型放在 Cloudflare R2，请为模型域名配置 CORS，至少允许页面域名和本地开发地址读取 `GET`、`HEAD`：

```json
[
  {
    "AllowedOrigins": ["https://ocr.example.com", "http://localhost:3003"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"]
  }
]
```

### 2. 填写本地部署配置

复制配置模板；PowerShell 可以直接使用：

```powershell
Copy-Item deployment.config.json.example deployment.config.json
```

编辑新建的 `deployment.config.json`：

```json
{
  "workerName": "browser-ocr",
  "siteDomain": "ocr.example.com",
  "modelBaseUrl": "https://models.example.com/ppocrv6",
  "ortBaseUrl": "https://models.example.com/ort/"
}
```

| 字段 | 含义 |
| --- | --- |
| `workerName` | Cloudflare Worker 名称。 |
| `siteDomain` | 已在 Cloudflare 账户中托管的页面域名；不填协议和路径。 |
| `modelBaseUrl` | 模型 `ppocrv6` 目录的完整 URL。 |
| `ortBaseUrl` | ONNX Runtime 的 `ort/` 目录 URL。 |

生成部署文件：

```powershell
npm run configure:deployment
```

该命令生成 `wrangler.jsonc` 和 `public/models/manifest.json`。二者以及原始配置文件都被 Git 忽略；请不要手工把它们加入提交。仓库中的 `*.example` 文件只提供字段和结构参考。

### 3. 登录并发布

先安装依赖并通过 Wrangler 登录：

```powershell
npm ci
npx wrangler login
npm run deploy
```

`npm run deploy` 会重新生成本地配置、编译 Worker、移除发布目录中重复的 ONNX/WASM 文件，然后调用 `wrangler deploy`。部署前确认 `siteDomain` 已存在于同一个 Cloudflare 账户；部署完成后可用浏览器打开该域名，并用一张图片实际验证模型和 CORS。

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
