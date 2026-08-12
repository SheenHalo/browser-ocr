import * as ort from "onnxruntime-web";
import {
  resolveAssetUrl,
  resolveOrtBaseUrl,
  type ModelDescriptor,
  type ModelManifest,
  type ModelId,
} from "./models";

export type OcrResultItem = {
  index: number;
  text: string;
  confidence: number;
  box: [number, number, number, number];
};

export type OcrRunResult = {
  items: OcrResultItem[];
  image: { width: number; height: number };
  elapsedMs: number;
};

type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
};

type StatusListener = (status: string, tone?: "neutral" | "success" | "error") => void;
type OcrImageSource = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

function finite(value: number) {
  return Number.isFinite(value) ? value : 0;
}

function roundUp(value: number, stride: number) {
  return Math.max(stride, Math.ceil(value / stride) * stride);
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function toNchw(canvas: HTMLCanvasElement, mode: "det" | "rec", bgr = true) {
  const { width, height } = canvas;
  const pixels = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, width, height).data;
  const output = new Float32Array(3 * width * height);
  const channelOrder = bgr ? [2, 1, 0] : [0, 1, 2];
  const mean = mode === "det" ? MEAN : [0.5, 0.5, 0.5];
  const std = mode === "det" ? STD : [0.5, 0.5, 0.5];

  for (let index = 0; index < width * height; index += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      const sourceChannel = channelOrder[channel];
      const value = pixels[index * 4 + sourceChannel] / 255;
      output[channel * width * height + index] = (value - mean[channel]) / std[channel];
    }
  }

  return new ort.Tensor("float32", output, [1, 3, height, width]);
}

function probabilityConfidence(value: number) {
  return Number.isFinite(value) ? Math.max(0.001, Math.min(0.999, value)) : 0;
}

function decodeCtc(tensor: ort.Tensor, charset: string[]) {
  const dims = tensor.dims as number[];
  const data = tensor.data as ArrayLike<number>;
  const time = dims[dims.length - 2] || 0;
  const classes = dims[dims.length - 1] || 0;
  let previous = -1;
  let text = "";
  let confidenceSum = 0;
  let confidenceCount = 0;

  for (let t = 0; t < time; t += 1) {
    const offset = t * classes;
    let bestIndex = 0;
    let bestValue = -Infinity;
    for (let c = 0; c < classes; c += 1) {
      const value = Number(data[offset + c]);
      if (Number.isFinite(value) && value > bestValue) {
        bestValue = value;
        bestIndex = c;
      }
    }

    if (bestIndex !== 0 && bestIndex !== previous) {
      text += charset[bestIndex] || "�";
      confidenceSum += probabilityConfidence(bestValue);
      confidenceCount += 1;
    }
    previous = bestIndex;
  }

  return {
    text,
    confidence: confidenceCount ? confidenceSum / confidenceCount : 0,
  };
}

function tensorMapValue(tensor: ort.Tensor, channel: number, y: number, x: number) {
  const dims = tensor.dims as number[];
  const height = dims[dims.length - 2];
  const width = dims[dims.length - 1];
  const data = tensor.data as ArrayLike<number>;
  const index = channel * height * width + y * width + x;
  return finite(Number(data[index]));
}

function extractBoxes(tensor: ort.Tensor, descriptor: ModelDescriptor, originalWidth: number, originalHeight: number, detWidth: number, detHeight: number) {
  const dims = tensor.dims as number[];
  const channels = dims.length === 4 ? dims[1] : 1;
  const height = dims[dims.length - 2] || detHeight;
  const width = dims[dims.length - 1] || detWidth;
  const threshold = descriptor.detPostprocess === "dbnet" ? 0.2 : 0.25;
  const channel = Math.min(channels - 1, descriptor.detPostprocess === "dbnet" ? 0 : 0);
  const visited = new Uint8Array(width * height);
  const boxes: Box[] = [];
  const queueX = new Int32Array(width * height);
  const queueY = new Int32Array(width * height);

  for (let startY = 0; startY < height; startY += 1) {
    for (let startX = 0; startX < width; startX += 1) {
      const startIndex = startY * width + startX;
      if (visited[startIndex] || tensorMapValue(tensor, channel, startY, startX) <= threshold) continue;

      let head = 0;
      let tail = 0;
      queueX[tail] = startX;
      queueY[tail] = startY;
      tail += 1;
      visited[startIndex] = 1;
      let minX = startX;
      let maxX = startX;
      let minY = startY;
      let maxY = startY;
      let score = 0;

      while (head < tail) {
        const x = queueX[head];
        const y = queueY[head];
        head += 1;
        score += tensorMapValue(tensor, channel, y, x);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);

        for (const [nextX, nextY] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
          if (nextX < 0 || nextX >= width || nextY < 0 || nextY >= height) continue;
          const nextIndex = nextY * width + nextX;
          if (visited[nextIndex] || tensorMapValue(tensor, channel, nextY, nextX) <= threshold) continue;
          visited[nextIndex] = 1;
          queueX[tail] = nextX;
          queueY[tail] = nextY;
          tail += 1;
        }
      }

      const rawWidth = maxX - minX + 1;
      const rawHeight = maxY - minY + 1;
      if (rawWidth < 3 || rawHeight < 3 || tail < 6) continue;

      const scaleX = originalWidth / width;
      const scaleY = originalHeight / height;
      const pad = descriptor.detPostprocess === "dbnet" ? Math.max(2, Math.round(Math.min(rawWidth, rawHeight) * 0.1)) : 2;
      const x = Math.max(0, (minX - pad) * scaleX);
      const y = Math.max(0, (minY - pad) * scaleY);
      const right = Math.min(originalWidth, (maxX + pad + 1) * scaleX);
      const bottom = Math.min(originalHeight, (maxY + pad + 1) * scaleY);
      boxes.push({ x, y, width: right - x, height: bottom - y, score: score / tail });
      if (boxes.length >= 200) return boxes;
    }
  }

  return boxes.sort((a, b) => a.y - b.y || a.x - b.x);
}

function prepareDetection(image: OcrImageSource, descriptor: ModelDescriptor) {
  const sourceWidth = image instanceof HTMLImageElement ? image.naturalWidth : image instanceof HTMLCanvasElement ? image.width : image.width;
  const sourceHeight = image instanceof HTMLImageElement ? image.naturalHeight : image instanceof HTMLCanvasElement ? image.height : image.height;
  const scale = Math.min(1, descriptor.detInputLongSide / Math.max(sourceWidth, sourceHeight));
  const width = roundUp(Math.max(1, Math.round(sourceWidth * scale)), descriptor.detStride);
  const height = roundUp(Math.max(1, Math.round(sourceHeight * scale)), descriptor.detStride);
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return { canvas, sourceWidth, sourceHeight };
}

function prepareRecognition(image: OcrImageSource, box: Box, descriptor: ModelDescriptor) {
  const sourceWidth = image instanceof HTMLImageElement ? image.naturalWidth : image instanceof HTMLCanvasElement ? image.width : image.width;
  const sourceHeight = image instanceof HTMLImageElement ? image.naturalHeight : image instanceof HTMLCanvasElement ? image.height : image.height;
  const verticalPadding = Math.max(2, Math.round(box.height * 0.5));
  const horizontalPadding = Math.max(2, Math.round(box.height * 0.28));
  const left = Math.max(0, Math.floor(box.x - horizontalPadding));
  const top = Math.max(0, Math.floor(box.y - verticalPadding));
  const right = Math.min(sourceWidth, Math.ceil(box.x + box.width + horizontalPadding));
  const bottom = Math.min(sourceHeight, Math.ceil(box.y + box.height + verticalPadding));
  const source = createCanvas(Math.max(1, right - left), Math.max(1, bottom - top));
  source.getContext("2d")!.drawImage(image, left, top, right - left, bottom - top, 0, 0, source.width, source.height);
  const ratio = source.width / Math.max(1, source.height);
  const width = Math.min(descriptor.recMaxWidth, Math.max(8, Math.ceil(descriptor.recInputHeight * ratio)));
  const canvas = createCanvas(width, descriptor.recInputHeight);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, width, descriptor.recInputHeight);
  return canvas;
}

export class BrowserOcrEngine {
  private readonly descriptor: ModelDescriptor;
  private readonly manifest: ModelManifest;
  private readonly modelId: ModelId;
  private readonly onStatus?: StatusListener;
  private detSession?: ort.InferenceSession;
  private recSession?: ort.InferenceSession;
  private charset: string[] = [];
  private lastBackend = "WASM";

  constructor(modelId: ModelId, manifest: ModelManifest, onStatus?: StatusListener) {
    this.modelId = modelId;
    this.manifest = manifest;
    this.descriptor = manifest.models[modelId];
    this.onStatus = onStatus;
  }

  get backend() {
    return this.lastBackend;
  }

  get id() {
    return this.modelId;
  }

  async load() {
    if (this.detSession && this.recSession && this.charset.length) return;

    const ortBaseUrl = resolveOrtBaseUrl(this.manifest);
    if (ortBaseUrl) ort.env.wasm.wasmPaths = ortBaseUrl;
    const useWebGpu = typeof navigator !== "undefined" && "gpu" in navigator;
    const providers = useWebGpu ? ["webgpu", "wasm"] : ["wasm"];
    this.lastBackend = useWebGpu ? "WebGPU / WASM 回退" : "WASM";
    this.onStatus?.(`${this.modelId.toUpperCase()} 模型加载中 · ${this.lastBackend}`);

    const detUrl = resolveAssetUrl(this.manifest, this.descriptor.det);
    const recUrl = resolveAssetUrl(this.manifest, this.descriptor.rec);
    const charsetUrl = resolveAssetUrl(this.manifest, this.descriptor.charset);
    const [detSession, recSession, charsetResponse] = await Promise.all([
      ort.InferenceSession.create(detUrl, { executionProviders: providers }),
      ort.InferenceSession.create(recUrl, { executionProviders: providers }),
      fetch(charsetUrl),
    ]);
    if (!charsetResponse.ok) throw new Error(`字符集加载失败：${charsetResponse.status}`);
    const charsetData = await charsetResponse.json();
    const charset = Array.isArray(charsetData) ? charsetData : charsetData.characters;
    if (!Array.isArray(charset) || charset.length !== this.descriptor.charsetSize) {
      throw new Error(`字符集长度不匹配：期望 ${this.descriptor.charsetSize}，实际 ${charset?.length || 0}`);
    }
    this.detSession = detSession;
    this.recSession = recSession;
    this.charset = charset;
    this.onStatus?.(`${this.modelId.toUpperCase()} 模型已就绪`, "success");
  }

  async recognize(image: OcrImageSource): Promise<OcrRunResult> {
    await this.load();
    if (!this.detSession || !this.recSession) throw new Error("OCR Session 尚未准备好");
    const startedAt = performance.now();
    const detection = prepareDetection(image, this.descriptor);
    const detInput = toNchw(detection.canvas, "det");
    const detOutputs = await this.detSession.run({ [this.detSession.inputNames[0]]: detInput });
    const detTensor = detOutputs[this.detSession.outputNames[0]];
    const boxes = extractBoxes(detTensor, this.descriptor, detection.sourceWidth, detection.sourceHeight, detection.canvas.width, detection.canvas.height);
    const items: OcrResultItem[] = [];

    for (const [index, box] of boxes.entries()) {
      const crop = prepareRecognition(image, box, this.descriptor);
      const recInput = toNchw(crop, "rec");
      const recOutputs = await this.recSession.run({ [this.recSession.inputNames[0]]: recInput });
      const decoded = decodeCtc(recOutputs[this.recSession.outputNames[0]], this.charset);
      if (!decoded.text.trim()) continue;
      items.push({
        index: index + 1,
        text: decoded.text,
        confidence: Math.max(0, Math.min(1, decoded.confidence)),
        box: [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)],
      });
    }

    return {
      items,
      image: { width: detection.sourceWidth, height: detection.sourceHeight },
      elapsedMs: Math.round(performance.now() - startedAt),
    };
  }
}
