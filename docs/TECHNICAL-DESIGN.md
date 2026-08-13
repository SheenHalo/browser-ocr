# 浏览器端 OCR 技术设计

## 1. 设计原则

1. 图片数据只在浏览器侧流转。
2. 模型和运行时作为静态资源交付。
3. 模型版本、字符集和后处理配置必须成套发布。
4. Tiny、Small、Medium 通过适配器区分，不能只替换 ONNX 文件名。
5. 个人部署的域名只保存在本地配置，不写入公开仓库。

## 2. 总体架构

```text
Browser
  ├── React UI
  ├── Image File / ImageBitmap / Canvas
  ├── onnxruntime-web
  ├── Model Registry
  └── OCR Adapter
        ├── Tiny: DBNet + CTC
        ├── Small: DBNet + CTC
        └── Medium: DBNet + CTC

Cloudflare Workers
  └── HTML, JS, CSS, manifest

Cloudflare R2 or another object storage/CDN
  └── ONNX, charset, ONNX Runtime loaders and WASM
```

Worker 只处理页面静态资源和应用入口。ONNX 模型、字符集和运行时由浏览器从静态资源域名请求；Worker 不保存或处理用户图片。

## 3. 部署配置与资源组织

公开仓库只提交以下模板：

```text
deployment.config.json.example
wrangler.example.jsonc
public/models/manifest.example.json
```

部署者复制 `deployment.config.json.example` 为 `deployment.config.json`，填入自己的 Worker 名称、页面域名和模型资源域名：

```json
{
  "workerName": "browser-ocr",
  "siteDomain": "ocr.example.com",
  "modelBaseUrl": "https://models.example.com/ppocrv6",
  "ortBaseUrl": "https://models.example.com/ort/"
}
```

`scripts/sync-deployment-config.mjs` 验证字段后生成 `wrangler.jsonc` 和 `public/models/manifest.json`。三个包含真实地址的文件均由 `.gitignore` 排除。`npm run deploy` 始终先运行该脚本，避免将示例域名用于发布。

README 提供一条 AI 部署指令。部署者必须拥有 Cloudflare 账号和已在该账号托管的可用域名；具备 GitHub 和 Cloudflare 权限的 AI 助手应使用该指令完成本地配置、模型 CORS、发布和实测。真实域名、密钥与生成文件不得提交。

浏览器默认读取 `/models/manifest.json`。清单中的模型路径相对 `baseUrl` 解析；也支持使用 `NEXT_PUBLIC_OCR_MODEL_BASE_URL` 覆盖清单来源。

```text
ppocrv6/
├── tiny/v1/{det.onnx,rec.onnx,charset.json}
├── small/v1/{det.onnx,rec.onnx,charset.json}
├── medium/v1/{det.onnx,rec.onnx,charset.json}
└── ../ort/{runtime-loader.mjs,runtime.wasm}
```

清单至少包含模型 ID、显示名称、Det/Rec/字符集相对路径、检测后处理类型、输入尺寸约束、输出类别数和版本号。当前 PP-OCRv6 模型使用 DBNet；Tiny 的识别输出类别数为 6906，Small/Medium 为 18710。

## 4. 浏览器端推理流程

### 4.1 检测

1. 读取图片并按模型约束缩放。
2. 使用 PP-OCR 归一化参数构造 NCHW Float32 张量。
3. 调用 Det Session。
4. 根据模型适配器读取输出张量。
5. 执行阈值、连通域和候选框过滤。
6. 把模型坐标映射回原图坐标。

Det 归一化采用 `scale=1/255`、`mean=[0.485,0.456,0.406]`、`std=[0.229,0.224,0.225]`。模型更换后必须以模型配置和输入签名复核。

### 4.2 识别

1. 识别裁切前，在检测框四周增加余量：上下各 `max(2, round(box.height * 0.5))`，左右各 `max(2, round(box.height * 0.28))`。
2. 高度缩放到 48 像素，宽度按比例计算：`targetWidth = min(recMaxWidth, ceil(48 * cropWidth / cropHeight))`。
3. 用 `targetWidth` 创建实际输入画布，构造 `[1, 3, 48, targetWidth]` 识别输入。
4. 调用 Rec Session。
5. 对 `[1, T, C]` 输出做 CTC 贪心解码：去 blank、合并连续重复、映射字符集。
6. 当前模型输出已包含 Softmax，行级置信度使用每个非空白字符的最大概率。
7. 返回文本、置信度和原图坐标。

### 4.3 长文本与裁切

- 不要把任意文本行压缩到固定小宽度。动态宽度模型应保持比例，直到 `recMaxWidth` 上限。
- 不要直接使用检测框作为识别裁切边界。边距过小会截断字形，边距过大则引入无关区域。
- 不要用最大宽度创建固定画布再拉伸短行或长行。画布宽度应等于计算出的 `targetWidth`。
- 更换模型、输入尺寸、预处理或裁切参数后，必须运行固定样本回归，准确率不得低于 90%。

### 4.4 本地图片选择

- 页面使用一个 `accept="image/*"` 的隐藏文件输入框。
- 工具栏“选择图片”、原图区域中央加号和“浏览文件”按钮都触发该输入框；拖拽图片到原图区域仍可直接选择文件。
- 选择后的图片通过浏览器 `File` 和 Object URL 在本地预览和识别，不发送图片请求。

## 5. 模型加载策略

- 默认加载 Tiny。
- Small 和 Medium 按用户选择懒加载。
- 同一模型加载成功后缓存 `InferenceSession`。
- 切换模型时保留原图，但清空旧结果并重新识别。
- 模型加载失败不影响重新选择图片或切换其他模型。
- 模型文件使用带版本号的路径或内容哈希文件名，避免 CDN 缓存旧文件。

## 6. Cloudflare 发布

`wrangler.jsonc` 由本地部署配置生成。编译时 Vite 优先使用该文件；公开仓库或 CI 中没有本地配置时，使用 `wrangler.example.jsonc`，因此不会引用任何真实域名。

发布命令：

```powershell
npm run deploy
```

该命令依次生成本地配置、编译 Worker、移除发布目录中重复的 ONNX/WASM 文件，再调用 Wrangler。页面域名必须已存在于当前 Cloudflare 账户中。

模型如使用 R2，应为模型资源配置 CORS，允许 `https://<siteDomain>` 与 `http://localhost:3003` 通过 `GET`、`HEAD` 读取。ONNX Runtime 的 `.mjs` 加载器和 `.wasm` 运行时必须位于同一资源域名并允许跨域读取。

建议模型版本路径使用：

```text
/ppocrv6/small/v1/det.onnx
/ppocrv6/small/v1/rec.onnx
```

建议响应头：

```text
Cache-Control: public, max-age=31536000, immutable
Content-Type: application/octet-stream
```

更新模型时改变版本路径，不依赖手工清缓存。

## 7. 隐私与安全

- 不使用 `fetch`、XHR、表单或 Worker 上传图片。
- 允许请求的 CDN 资源只包含 JS、WASM、ONNX、JSON 和 CSS。
- 识别结果默认只存在 React state 和浏览器内存，不写入服务端。
- CDN 可以看到模型请求、IP 和访问时间，但不会收到图片内容。
- 真实部署地址只存在于被忽略的配置文件中，不应通过提交、截图或日志公开。

## 8. 导出格式

```json
{
  "model": "tiny",
  "createdAt": "2026-08-11T00:00:00.000Z",
  "image": { "width": 0, "height": 0 },
  "items": [
    { "index": 1, "text": "示例", "confidence": 0.98, "box": [0, 0, 100, 32] }
  ]
}
```

TXT 输出按阅读顺序拼接的文本。CSV 输出 `index,text,confidence,x,y,width,height`。
