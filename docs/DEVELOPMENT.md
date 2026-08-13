# 开发说明

## 1. 环境和命令

- Node.js：`>=22.13.0`
- 包管理器：npm
- 前端：React 19 + vinext + Vite
- 推理：onnxruntime-web
- 生产运行环境：Cloudflare Workers；模型由任意支持跨域静态访问的对象存储或 CDN 提供。

```powershell
npm ci
npm run dev
```

开发服务器固定监听 `http://localhost:3003`。开发模式只启动 vinext/Vite；生产编译使用 Cloudflare Worker 输出。

```powershell
npm run lint
npm test
npm run test:ocr-sample
```

## 2. 交给 AI 助手部署

部署者必须拥有 Cloudflare 账号，以及一个已添加到该账号、DNS 状态正常的可用域名。将以下一句话发送给具备 GitHub 与 Cloudflare 操作权限的 AI 助手：

```text
请将 https://github.com/SheenHalo/browser-ocr.git 这个 Browser OCR 项目部署到我的 Cloudflare Workers。我已有 Cloudflare 账号和一个已在 Cloudflare 托管、可用的域名；请使用该账户中的自定义域名和 R2 模型存储，按仓库 README 配置模型 CORS 并完成页面与 OCR 实测；不要把域名、密钥或本地部署配置提交回 GitHub。
```

AI 应从 `deployment.config.json.example` 生成本地配置，运行 `npm run deploy`，并验证页面、模型请求 CORS 和一次图片识别。用户只需在 AI 询问时确认 Cloudflare 账户、已托管的页面域名和模型存储位置。

## 3. 本地部署配置

个人 Worker、自定义域名和模型 CDN 地址都放在根目录的 `deployment.config.json`，该文件被 Git 忽略。先复制模板：

```powershell
Copy-Item deployment.config.json.example deployment.config.json
```

填写以下字段：

```json
{
  "workerName": "browser-ocr",
  "siteDomain": "ocr.example.com",
  "modelBaseUrl": "https://models.example.com/ppocrv6",
  "ortBaseUrl": "https://models.example.com/ort/"
}
```

运行 `npm run configure:deployment` 后，脚本会生成两个同样被忽略的文件：

- `wrangler.jsonc`：Worker 名称和自定义域名，供 Vite 与 Wrangler 使用。
- `public/models/manifest.json`：浏览器加载模型和 ONNX Runtime 的 URL。

`npm run deploy` 会先执行该生成步骤；配置缺失或 URL 格式不正确时会停止发布。没有本地配置时，`npm run build` 使用 `wrangler.example.jsonc` 编译，便于检查公开仓库代码，但不能用于生产发布。

## 4. 模型资源接入

模型目录为 `public/models/ppocrv6/{tiny|small|medium}/v1/`。每个目录包含 `det.onnx`、`rec.onnx`、`charset.json` 和官方 `inference.json`/`inference.yml` 元数据。`.onnx` 文件仅供本地开发，已由 `.gitignore` 排除。

资源来自 PaddlePaddle 官方 Hugging Face ONNX 仓库，模型卡标注 Apache-2.0。Tiny 的字符集长度为 6906，Small 和 Medium 为 18710；字符集必须和识别模型来自同一次导出。

生产端必须同时发布：

```text
ppocrv6/{tiny|small|medium}/v1/{det.onnx,rec.onnx,charset.json}
ort/{runtime-loader.mjs,runtime.wasm}
```

实际文件名以 `onnxruntime-web` 当前版本的产物为准。运行时 `.mjs` 与 `.wasm` 必须成套；缺少加载器会导致浏览器动态导入失败。

模型清单从 `/models/manifest.json` 读取。也可在编译环境设置 `NEXT_PUBLIC_OCR_MODEL_BASE_URL`，页面会从该地址的 `manifest.json` 读取清单，并以该根地址解析模型资源。未设置外部运行时地址时，本地开发由 Vite 解析 `onnxruntime-web` 的 WASM 资源。

如果重新准备模型，必须：

1. 准备同一版本的 PP-OCRv6 Tiny/Small/Medium Det 与 Rec 模型。
2. 将模型转换为 ONNX，并记录 opset、输入名、输入形状和输出形状。
3. 从模型元数据或官方词表生成对应字符集 JSON。
4. 更新 `public/models/manifest.example.json` 中与模型适配有关的字段。
5. 使用浏览器实际执行 Tiny，再验证 Small 和 Medium。

## 5. Cloudflare 发布和 CORS

在 Cloudflare 中先将 `siteDomain` 所在域名添加到同一账户。模型如果存放在 R2，应使用模型域名提供静态读取，并允许以下来源：

```json
[
  {
    "AllowedOrigins": ["https://ocr.example.com", "http://localhost:3003"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"]
  }
]
```

将示例中的页面地址替换为 `deployment.config.json` 的 `siteDomain`。模型使用版本路径，例如 `/ppocrv6/small/v1/rec.onnx`，并可设置 `Cache-Control: public, max-age=31536000, immutable`；更新模型时更换版本路径。

发布：

```powershell
npx wrangler login
npm run deploy
```

发布后至少验证：页面返回 200、浏览器可加载 Tiny 模型、模型请求的 CORS 响应头允许页面域名、选择图片后可得到识别结果。

## 6. 坐标结果按行显示

每条 `OcrResultItem` 都包含 `box: [x, y, width, height]`。`app/ocr/line-layout.ts` 使用文本框的垂直重叠比例或中心点距离判断是否属于同一原图行，再按 `x` 坐标从左到右排列。逐项列表继续显示原始文本框；按原图行显示只改变页面阅读方式，不修改 JSON/CSV 的原始坐标数据。

## 7. 固定 OCR 回归样本

`examples/ocr-slow-down/snipaste-slow-down.png` 是固定的中英文回归图片；`expected.txt` 是人工校对文本，`actual.txt` 与 `report.json` 由 `npm run test:ocr-sample` 更新。脚本以归一化字符准确率评估结果，低于 90% 时返回失败。

当前 PP-OCRv6 ONNX 识别模型支持动态宽度。识别阶段会根据文本框宽高比生成宽度不超过 1600 像素的输入，并在检测框周围保留上下与左右边距，避免把长文本压缩到固定小宽度或截断字形。模型输出已包含 Softmax 概率，置信度直接使用每个非空白字符的最大概率。

### 7.1 识别输入的经验与禁止项

- `recMaxWidth` 是最大宽度。实际画布宽度使用 `targetWidth = min(recMaxWidth, ceil(48 * cropWidth / cropHeight))`，不能把每一行都塞进固定宽度画布。
- 长文本过度压缩会混淆细笔画、标点和相邻字符；动态宽度模型应优先保持行内字符比例，再在达到上限时限制宽度。
- 检测框不能原样用于识别裁切。当前实现以文本框高度为基准增加上下 50%、左右 28% 的留白，并在图像边界处截断；留白过小会切掉字形，留白过大会引入无关区域。
- 调整预处理、裁切边距、`recMaxWidth`、模型文件或置信度解码后，必须执行 `npm run test:ocr-sample`。仅当归一化字符准确率不低于 90% 时，改动才能通过。
- 固定样本的 `expected.txt` 根据原图人工校对，不能因为当前识别结果不同而直接覆盖它。

## 8. 文件职责

| 文件 | 职责 |
| --- | --- |
| `app/page.tsx` | OCR 工作台页面和交互状态。 |
| `app/ocr/engine.ts` | onnxruntime-web Session、预处理、推理和解码。 |
| `app/ocr/line-layout.ts` | 根据文本框坐标生成按原图行显示的结果。 |
| `app/ocr/models.ts` | 模型清单解析和资源 URL。 |
| `scripts/sync-deployment-config.mjs` | 从本地部署配置生成 Worker 与模型清单。 |
| `deployment.config.json.example` | 公开的部署配置模板。 |
| `public/models/manifest.example.json` | 公开的模型清单结构和模型适配模板。 |
