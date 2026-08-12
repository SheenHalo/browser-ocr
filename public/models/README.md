# OCR 模型资源

本目录保存公开的模型元数据、字符集和部署模板；ONNX 权重与实际模型域名不提交到 Git。

## 目录约定

生产模型资源应发布为：

```text
https://models.example.com/ppocrv6/{tiny|small|medium}/v1/
  det.onnx
  rec.onnx
  charset.json

https://models.example.com/ort/
  ort-wasm-simd-threaded.jsep.mjs
  *.wasm
```

每个模型目录包含：

- `det.onnx`：文本检测模型。
- `rec.onnx`：文本识别模型。
- `charset.json`：`blank`、官方 `character_dict` 和空格类别。
- `*-inference.json`、`*-inference.yml`：官方模型元数据，用于核对输入、输出和字符集。

`ort/` 中的 `.mjs` 和 `.wasm` 必须来自同一版本的 ONNX Runtime 并成套发布；缺少 `.mjs` 时，浏览器无法动态导入运行时。

## 来源与兼容性

模型来源是 PaddlePaddle 官方 Hugging Face 仓库，模型卡标注 Apache-2.0：

- [PP-OCRv6_tiny_det_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv6_tiny_det_onnx) / [PP-OCRv6_tiny_rec_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv6_tiny_rec_onnx)
- [PP-OCRv6_small_det_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx) / [PP-OCRv6_small_rec_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx)
- [PP-OCRv6_medium_det_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_det_onnx) / [PP-OCRv6_medium_rec_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_rec_onnx)

字符集长度必须与识别模型输出类别数一致：Tiny 为 6906，Small 和 Medium 为 18710。模型与字符集必须来自同一导出版本。

## 本地部署清单

`manifest.example.json` 是可提交的模板。复制根目录的 `deployment.config.json.example` 为本地配置后，运行：

```powershell
npm run configure:deployment
```

脚本会生成 `manifest.json`，其中写入你自己的 `modelBaseUrl` 和 `ortBaseUrl`。生成文件已被 `.gitignore` 排除。模型 CDN 需要允许页面域名和 `http://localhost:3003` 的跨域 `GET`、`HEAD` 请求。
