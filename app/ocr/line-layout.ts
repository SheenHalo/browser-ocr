import type { OcrResultItem } from "./engine";

export type OcrResultLine = {
  index: number;
  text: string;
  items: OcrResultItem[];
  confidence: number;
  box: [number, number, number, number];
};

type WorkingLine = {
  items: OcrResultItem[];
  top: number;
  bottom: number;
  centerY: number;
  averageHeight: number;
};

function bounds(item: OcrResultItem) {
  const [x, y, width, height] = item.box;
  return { left: x, top: y, right: x + width, bottom: y + height, height };
}

function fitsLine(item: OcrResultItem, line: WorkingLine) {
  const itemBounds = bounds(item);
  const overlap = Math.max(0, Math.min(itemBounds.bottom, line.bottom) - Math.max(itemBounds.top, line.top));
  const overlapRatio = overlap / Math.max(1, Math.min(itemBounds.height, line.bottom - line.top));
  const centerDelta = Math.abs((itemBounds.top + itemBounds.bottom) / 2 - line.centerY);
  return overlapRatio >= 0.45 || centerDelta <= Math.max(itemBounds.height, line.averageHeight) * 0.5;
}

function joinLineText(items: OcrResultItem[]) {
  return items.reduce((text, item, index) => {
    const nextText = item.text.trim();
    if (!nextText) return text;
    if (!text) return nextText;

    const previous = bounds(items[index - 1]);
    const current = bounds(item);
    const gap = current.left - previous.right;
    const spaceThreshold = Math.max(12, Math.max(previous.height, current.height) * 0.8);
    return `${text}${gap > spaceThreshold ? " " : ""}${nextText}`;
  }, "");
}

function updateLine(line: WorkingLine, item: OcrResultItem) {
  const itemBounds = bounds(item);
  line.items.push(item);
  line.top = Math.min(line.top, itemBounds.top);
  line.bottom = Math.max(line.bottom, itemBounds.bottom);
  line.centerY = (line.top + line.bottom) / 2;
  line.averageHeight = line.items.reduce((sum, current) => sum + current.box[3], 0) / line.items.length;
}

export function groupOcrItemsByLine(items: OcrResultItem[]): OcrResultLine[] {
  const sorted = [...items]
    .filter((item) => item.text.trim())
    .sort((left, right) => left.box[1] - right.box[1] || left.box[0] - right.box[0]);
  const lines: WorkingLine[] = [];

  for (const item of sorted) {
    const itemCenterY = item.box[1] + item.box[3] / 2;
    const target = lines
      .filter((line) => fitsLine(item, line))
      .sort((left, right) => Math.abs(left.centerY - itemCenterY) - Math.abs(right.centerY - itemCenterY))[0];

    if (target) {
      updateLine(target, item);
      continue;
    }

    const itemBounds = bounds(item);
    lines.push({
      items: [item],
      top: itemBounds.top,
      bottom: itemBounds.bottom,
      centerY: (itemBounds.top + itemBounds.bottom) / 2,
      averageHeight: itemBounds.height,
    });
  }

  return lines
    .sort((left, right) => left.centerY - right.centerY)
    .map((line, index) => {
      const lineItems = [...line.items].sort((left, right) => left.box[0] - right.box[0]);
      const left = Math.min(...lineItems.map((item) => item.box[0]));
      const top = Math.min(...lineItems.map((item) => item.box[1]));
      const right = Math.max(...lineItems.map((item) => item.box[0] + item.box[2]));
      const bottom = Math.max(...lineItems.map((item) => item.box[1] + item.box[3]));
      return {
        index: index + 1,
        text: joinLineText(lineItems),
        items: lineItems,
        confidence: lineItems.reduce((sum, item) => sum + item.confidence, 0) / lineItems.length,
        box: [left, top, right - left, bottom - top],
      };
    });
}
