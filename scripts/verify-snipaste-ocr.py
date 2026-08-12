"""Run PP-OCRv6 Tiny against the fixed mixed-language OCR regression sample."""

from __future__ import annotations

import hashlib
import json
import unicodedata
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort


ROOT = Path(__file__).resolve().parents[1]
SAMPLE_DIRECTORY = ROOT / "examples" / "ocr-slow-down"
IMAGE_PATH = SAMPLE_DIRECTORY / "snipaste-slow-down.png"
EXPECTED_PATH = SAMPLE_DIRECTORY / "expected.txt"
ACTUAL_PATH = SAMPLE_DIRECTORY / "actual.txt"
REPORT_PATH = SAMPLE_DIRECTORY / "report.json"
MODEL_DIRECTORY = ROOT / "public" / "models" / "ppocrv6" / "tiny" / "v1"
RECOGNITION_MAX_WIDTH = 1600
PASSING_ACCURACY = 0.90


def normalize(text: str) -> str:
    replacements = str.maketrans({"’": "'", "‘": "'", "“": '"', "”": '"', "。": ".", "？": "?", "：": ":", "，": ",", "！": "!"})
    return "".join(unicodedata.normalize("NFKC", text).translate(replacements).split())


def levenshtein(left: str, right: str) -> int:
    row = list(range(len(right) + 1))
    for left_index, left_character in enumerate(left, 1):
        previous, row[0] = row[0], left_index
        for right_index, right_character in enumerate(right, 1):
            old = row[right_index]
            row[right_index] = min(row[right_index] + 1, row[right_index - 1] + 1, previous + (left_character != right_character))
            previous = old
    return row[-1]


def prepare_detection(image: np.ndarray) -> np.ndarray:
    height, width = image.shape[:2]
    scale = min(1, 960 / max(width, height))
    target_width = max(32, int(np.ceil(round(width * scale) / 32)) * 32)
    target_height = max(32, int(np.ceil(round(height * scale) / 32)) * 32)
    resized = cv2.resize(image, (target_width, target_height)).astype(np.float32) / 255.0
    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
    return ((resized - mean) / std).transpose(2, 0, 1)[None]


def detect_lines(image: np.ndarray, session: ort.InferenceSession) -> list[tuple[int, int, int, int]]:
    output = session.run(None, {session.get_inputs()[0].name: prepare_detection(image)})[0][0, 0]
    count, _, stats, _ = cv2.connectedComponentsWithStats((output > 0.2).astype(np.uint8), 4)
    image_height, image_width = image.shape[:2]
    map_height, map_width = output.shape
    boxes: list[tuple[int, int, int, int]] = []

    for label in range(1, count):
        x, y, width, height, area = stats[label]
        if width < 3 or height < 3 or area < 6:
            continue
        padding = max(2, round(min(width, height) * 0.1))
        left = max(0, round((x - padding) * image_width / map_width))
        top = max(0, round((y - padding) * image_height / map_height))
        right = min(image_width, round((x + width + padding) * image_width / map_width))
        bottom = min(image_height, round((y + height + padding) * image_height / map_height))
        boxes.append((left, top, right - left, bottom - top))

    return sorted(boxes, key=lambda box: (box[1], box[0]))


def prepare_recognition(image: np.ndarray, box: tuple[int, int, int, int]) -> np.ndarray:
    x, y, width, height = box
    image_height, image_width = image.shape[:2]
    vertical_padding = max(2, round(height * 0.5))
    horizontal_padding = max(2, round(height * 0.28))
    left = max(0, x - horizontal_padding)
    top = max(0, y - vertical_padding)
    right = min(image_width, x + width + horizontal_padding)
    bottom = min(image_height, y + height + vertical_padding)
    crop = image[top:bottom, left:right]
    target_width = min(RECOGNITION_MAX_WIDTH, max(8, int(np.ceil(48 * crop.shape[1] / max(1, crop.shape[0])))))
    resized = cv2.resize(crop, (target_width, 48)).astype(np.float32) / 255.0
    return ((resized - 0.5) / 0.5).transpose(2, 0, 1)[None]


def decode(output: np.ndarray, charset: list[str]) -> tuple[str, float]:
    probabilities = output[0]
    indices = probabilities.argmax(axis=1)
    text: list[str] = []
    confidence: list[float] = []
    previous = -1
    for time, index in enumerate(indices):
        index = int(index)
        if index and index != previous:
            text.append(charset[index])
            confidence.append(float(probabilities[time, index]))
        previous = index
    return "".join(text), sum(confidence) / len(confidence) if confidence else 0.0


def main() -> int:
    image = cv2.imread(str(IMAGE_PATH))
    if image is None:
        raise FileNotFoundError(f"Regression image not found: {IMAGE_PATH}")
    charset = json.loads((MODEL_DIRECTORY / "charset.json").read_text(encoding="utf-8"))
    detector = ort.InferenceSession(str(MODEL_DIRECTORY / "det.onnx"), providers=["CPUExecutionProvider"])
    recognizer = ort.InferenceSession(str(MODEL_DIRECTORY / "rec.onnx"), providers=["CPUExecutionProvider"])
    boxes = detect_lines(image, detector)
    results = []
    for index, box in enumerate(boxes, 1):
        output = recognizer.run(None, {recognizer.get_inputs()[0].name: prepare_recognition(image, box)})[0]
        text, confidence = decode(output, charset)
        results.append({"index": index, "text": text, "confidence": confidence, "box": box})

    expected = EXPECTED_PATH.read_text(encoding="utf-8")
    actual = "\n".join(item["text"] for item in results) + "\n"
    normalized_expected = normalize(expected)
    normalized_actual = normalize(actual)
    distance = levenshtein(normalized_expected, normalized_actual)
    accuracy = 1 - distance / max(1, len(normalized_expected))
    report = {
        "sample": IMAGE_PATH.name,
        "sha256": hashlib.sha256(IMAGE_PATH.read_bytes()).hexdigest(),
        "model": "PP-OCRv6 Tiny ONNX",
        "lineCount": len(results),
        "expectedCharacters": len(normalized_expected),
        "actualCharacters": len(normalized_actual),
        "levenshteinDistance": distance,
        "characterAccuracy": round(accuracy, 6),
        "passingAccuracy": PASSING_ACCURACY,
        "passed": accuracy >= PASSING_ACCURACY,
        "items": results,
    }
    ACTUAL_PATH.write_text(actual, encoding="utf-8")
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"OCR regression: {accuracy:.2%} ({len(results)} lines, threshold {PASSING_ACCURACY:.0%})")
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
