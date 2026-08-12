export type ModelId = "tiny" | "small" | "medium";

export type ModelDescriptor = {
  label: string;
  description: string;
  det: string;
  rec: string;
  charset: string;
  detPostprocess: "dbnet" | "contour";
  charsetSize: number;
  detInputLongSide: number;
  detStride: number;
  recInputHeight: number;
  recMaxWidth: number;
};

export type ModelManifest = {
  version: number;
  baseUrl: string;
  ortBaseUrl?: string;
  models: Record<ModelId, ModelDescriptor>;
};

export const FALLBACK_MANIFEST: ModelManifest = {
  version: 1,
  baseUrl: "/models/ppocrv6",
  models: {
    tiny: {
      label: "Tiny",
      description: "快速、轻量",
      det: "tiny/v1/det.onnx",
      rec: "tiny/v1/rec.onnx",
      charset: "tiny/v1/charset.json",
      detPostprocess: "dbnet",
      charsetSize: 6906,
      detInputLongSide: 960,
      detStride: 32,
      recInputHeight: 48,
      recMaxWidth: 1600,
    },
    small: {
      label: "Small",
      description: "更高精度",
      det: "small/v1/det.onnx",
      rec: "small/v1/rec.onnx",
      charset: "small/v1/charset.json",
      detPostprocess: "dbnet",
      charsetSize: 18710,
      detInputLongSide: 640,
      detStride: 32,
      recInputHeight: 48,
      recMaxWidth: 1600,
    },
    medium: {
      label: "Medium",
      description: "桌面高精度",
      det: "medium/v1/det.onnx",
      rec: "medium/v1/rec.onnx",
      charset: "medium/v1/charset.json",
      detPostprocess: "dbnet",
      charsetSize: 18710,
      detInputLongSide: 640,
      detStride: 32,
      recInputHeight: 48,
      recMaxWidth: 1600,
    },
  },
};

function envBaseUrl() {
  const value = process.env.NEXT_PUBLIC_OCR_MODEL_BASE_URL;
  return value?.trim().replace(/\/$/, "") || undefined;
}

function joinUrl(base: string, path: string) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${base.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;
}

export function resolveAssetUrl(manifest: ModelManifest, path: string) {
  return joinUrl(envBaseUrl() || manifest.baseUrl, path);
}

export function resolveOrtBaseUrl(manifest: ModelManifest) {
  return manifest.ortBaseUrl || (envBaseUrl() ? `${envBaseUrl()}/ort/` : undefined);
}

export async function loadModelManifest(): Promise<ModelManifest> {
  const url = envBaseUrl() ? `${envBaseUrl()}/manifest.json` : "/models/manifest.json";

  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`模型清单请求失败：${response.status}`);
    const remote = (await response.json()) as Partial<ModelManifest>;
    if (!remote.models?.tiny || !remote.models.small || !remote.models.medium) {
      throw new Error("模型清单缺少 Tiny、Small 或 Medium 配置");
    }
    return {
      ...FALLBACK_MANIFEST,
      ...remote,
      baseUrl: remote.baseUrl || FALLBACK_MANIFEST.baseUrl,
      models: {
        ...FALLBACK_MANIFEST.models,
        ...remote.models,
      },
    } as ModelManifest;
  } catch {
    return FALLBACK_MANIFEST;
  }
}
