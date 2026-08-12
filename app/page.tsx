"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserOcrEngine, type OcrResultItem } from "./ocr/engine";
import { groupOcrItemsByLine } from "./ocr/line-layout";
import {
  FALLBACK_MANIFEST,
  loadModelManifest,
  type ModelId,
  type ModelManifest,
} from "./ocr/models";

const MODEL_IDS: ModelId[] = ["tiny", "small", "medium"];
type ResultView = "items" | "lines";

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片读取失败"));
    image.src = url;
  });
}

function confidenceLevel(value: number) {
  if (value >= 0.8) return "high";
  if (value >= 0.5) return "medium";
  return "low";
}

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

export default function Home() {
  const [manifest, setManifest] = useState<ModelManifest>(FALLBACK_MANIFEST);
  const [selectedModel, setSelectedModel] = useState<ModelId>("tiny");
  const [file, setFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState("");
  const [items, setItems] = useState<OcrResultItem[]>([]);
  const [resultView, setResultView] = useState<ResultView>("items");
  const [status, setStatus] = useState("等待选择图片");
  const [tone, setTone] = useState<"neutral" | "success" | "error">("neutral");
  const [dragging, setDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const imageRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const engineRef = useRef<BrowserOcrEngine | null>(null);
  const resultLines = useMemo(() => groupOcrItemsByLine(items), [items]);

  useEffect(() => {
    loadModelManifest().then(setManifest);
  }, []);

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  const drawBoxes = useCallback(() => {
    const image = imageRef.current;
    const canvas = canvasRef.current;
    if (!image || !canvas || !image.naturalWidth || !image.naturalHeight) return;
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.lineWidth = Math.max(2, image.naturalWidth / 500);
    context.font = `${Math.max(12, image.naturalWidth / 70)}px Arial`;
    items.forEach((item) => {
      const [x, y, width, height] = item.box;
      const color = item.confidence >= 0.8 ? "#0d8b83" : item.confidence >= 0.5 ? "#d69a16" : "#b8414d";
      context.strokeStyle = color;
      context.fillStyle = `${color}22`;
      context.fillRect(x, y, width, height);
      context.strokeRect(x, y, width, height);
      context.fillStyle = color;
      context.fillText(String(item.index), x + 4, Math.max(14, y + 16));
    });
  }, [items]);

  useEffect(() => {
    drawBoxes();
  }, [drawBoxes, imageUrl]);

  function acceptFile(nextFile: File | undefined) {
    if (!nextFile) return;
    if (!nextFile.type.startsWith("image/")) {
      setStatus("请选择图片文件，例如 PNG、JPG 或 WebP");
      setTone("error");
      return;
    }
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    const nextUrl = URL.createObjectURL(nextFile);
    setFile(nextFile);
    setImageUrl(nextUrl);
    setItems([]);
    setElapsedMs(null);
    setStatus("图片已就绪，可以开始识别");
    setTone("success");
  }

  function clearAll() {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    setFile(null);
    setImageUrl("");
    setItems([]);
    setImageSize({ width: 0, height: 0 });
    setElapsedMs(null);
    setStatus("等待选择图片");
    setTone("neutral");
    if (inputRef.current) inputRef.current.value = "";
    const canvas = canvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
  }

  async function recognize() {
    if (!imageUrl) {
      setStatus("请先选择一张图片");
      setTone("error");
      return;
    }
    setRunning(true);
    setTone("neutral");
    setStatus(`${manifest.models[selectedModel].label} 模型准备中…`);
    try {
      const image = await loadImage(imageUrl);
      const current = engineRef.current;
      const engine = current && current.id === selectedModel
        ? current
        : new BrowserOcrEngine(selectedModel, manifest, (nextStatus, nextTone) => {
            setStatus(nextStatus);
            if (nextTone) setTone(nextTone);
          });
      engineRef.current = engine;
      const result = await engine.recognize(image);
      setImageSize(result.image);
      setItems(result.items);
      setElapsedMs(result.elapsedMs);
      setStatus(result.items.length ? `识别完成 · ${result.items.length} 条文本` : "未检测到文本，请尝试更清晰或更正的图片");
      setTone(result.items.length ? "success" : "neutral");
    } catch (error) {
      const message = error instanceof Error ? error.message : "识别失败";
      setStatus(`识别失败：${message}。请检查模型 CDN 或切换到 Tiny。`);
      setTone("error");
    } finally {
      setRunning(false);
    }
  }

  function exportTxt() {
    download("ocr-result.txt", items.map((item) => item.text).join("\n"), "text/plain;charset=utf-8");
  }

  function exportJson() {
    download("ocr-result.json", JSON.stringify({ model: selectedModel, image: imageSize, items }, null, 2), "application/json;charset=utf-8");
  }

  function exportCsv() {
    const lines = ["index,text,confidence,x,y,width,height", ...items.map((item) => {
      const [x, y, width, height] = item.box;
      const text = `"${item.text.replaceAll('"', '""')}"`;
      return [item.index, text, item.confidence.toFixed(4), x, y, width, height].join(",");
    })];
    download("ocr-result.csv", `\ufeff${lines.join("\n")}`, "text/csv;charset=utf-8");
  }

  return (
    <main className="ocr-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">LOCAL OCR / BROWSER WORKBENCH</p>
          <h1>Browser OCR</h1>
          <p className="subtitle">在你的设备上完成文字识别。图片不上传，模型按需加载，结果可以直接导出。</p>
        </div>
      </header>

      <section className="panel control-panel" aria-label="OCR controls">
        <div className="model-picker">
          <span className="model-label">模型</span>
          {MODEL_IDS.map((modelId) => {
            const model = manifest.models[modelId];
            return (
              <button
                key={modelId}
                className="model-button"
                data-active={selectedModel === modelId}
                type="button"
                onClick={() => {
                  setSelectedModel(modelId);
                  setItems([]);
                  setStatus(`${model.label} 已选择，点击识别开始加载`);
                  setTone("neutral");
                }}
              >
                {model.label}
                <small>{model.description}</small>
              </button>
            );
          })}
        </div>
        <div className="toolbar-actions">
          <input ref={inputRef} className="sr-only" type="file" accept="image/*" onChange={(event) => acceptFile(event.target.files?.[0])} />
          <button className="ghost-button" type="button" onClick={() => inputRef.current?.click()}>选择图片</button>
          <button className="primary-button" type="button" disabled={!imageUrl || running} onClick={recognize}>{running ? "识别中…" : "识别图片"}</button>
          <button className="danger-button" type="button" disabled={!imageUrl} onClick={clearAll}>清空</button>
        </div>
        <div className="status-row" data-tone={tone} role="status"><span className="status-pip" />{status}</div>
      </section>

      <section className="workspace">
        <article className="panel workspace-panel">
          <div className="panel-heading">
            <div><h2>原图</h2><p>{file ? `${file.name} · ${imageSize.width || "—"} × ${imageSize.height || "—"}` : "拖拽图片到这里"}</p></div>
            {elapsedMs !== null && <span className="counter">{elapsedMs} ms</span>}
          </div>
          {imageUrl ? (
            <div className="preview-shell">
              <div className="preview-stage">
                <img ref={imageRef} src={imageUrl} alt="待识别原图" onLoad={(event) => { setImageSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }); drawBoxes(); }} />
                <canvas ref={canvasRef} aria-hidden="true" />
              </div>
            </div>
          ) : (
            <div className="dropzone" data-dragging={dragging} onDragEnter={(event) => { event.preventDefault(); setDragging(true); }} onDragOver={(event) => event.preventDefault()} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); acceptFile(event.dataTransfer.files[0]); }}>
              <div className="dropzone-content">
                <button className="drop-icon dropzone-upload-trigger" type="button" aria-label="选择图片" onClick={() => inputRef.current?.click()}>＋</button>
                <h3>把图片拖到这里</h3>
                <p>或点击上方“选择图片”。识别全程在浏览器本地执行。</p>
                <button className="ghost-button" type="button" onClick={() => inputRef.current?.click()}>浏览文件</button>
              </div>
            </div>
          )}
        </article>

        <article className="panel workspace-panel results-panel">
          <div className="panel-heading">
            <div><h2>识别结果</h2><p>{items.length ? `当前使用 ${manifest.models[selectedModel].label} 模型` : "识别后将在这里显示文本"}</p></div>
            <span className="counter">{resultView === "lines" ? `${resultLines.length} 行` : `${items.length} 条`}</span>
          </div>
          {items.length > 0 && (
            <div className="result-view-switch" aria-label="结果显示方式">
              <button className="result-view-button" data-active={resultView === "items"} type="button" aria-pressed={resultView === "items"} onClick={() => setResultView("items")}>逐项列表</button>
              <button className="result-view-button" data-active={resultView === "lines"} type="button" aria-pressed={resultView === "lines"} onClick={() => setResultView("lines")}>按原图行</button>
            </div>
          )}
          <div className="results-body">
            {items.length ? resultView === "items" ? items.map((item) => (
              <div className="result-item" key={`${item.index}-${item.box.join("-")}`}>
                <span className="result-index">{item.index}</span>
                <p className="result-text">{item.text}</p>
                <span className="confidence" data-level={confidenceLevel(item.confidence)}>{Math.round(item.confidence * 100)}%</span>
              </div>
            )) : resultLines.map((line) => (
              <div className="result-line" key={`${line.index}-${line.box.join("-")}`}>
                <span className="result-index">{line.index}</span>
                <div className="result-line-content">
                  <p className="result-text">{line.text}</p>
                  <span className="result-line-meta">{line.items.length} 个文本框 · 原图 Y {line.box[1]}</span>
                </div>
                <span className="confidence" data-level={confidenceLevel(line.confidence)}>{Math.round(line.confidence * 100)}%</span>
              </div>
            )) : (
              <div className="empty-results"><div><strong>还没有识别结果</strong><span>选择图片后点击“识别图片”</span></div></div>
            )}
          </div>
          <div className="result-actions" style={{ marginTop: 14 }}>
            <button className="export-button" type="button" disabled={!items.length} onClick={exportTxt}>导出 TXT</button>
            <button className="export-button" type="button" disabled={!items.length} onClick={exportJson}>导出 JSON</button>
            <button className="export-button" type="button" disabled={!items.length} onClick={exportCsv}>导出 CSV</button>
          </div>
        </article>
      </section>

      <p className="footer-note">模型文件可能从 CDN 下载，但图片内容不会发送到服务器。若当前环境没有配置模型资源，页面仍可预览和导出已有结果，但点击识别会提示资源配置问题。</p>
    </main>
  );
}
