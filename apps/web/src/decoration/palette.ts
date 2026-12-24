type RGB = [number, number, number];

function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
function hex(values: number[]) {
  return "#" + values.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}
export function blend(base: string, color: string, amount: number) {
  const next = rgb(color);
  return hex(rgb(base).map((v, i) => v + (next[i] - v) * amount));
}
function luminance(color: string) {
  const [r, g, b] = rgb(color).map((c) => c / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string) {
  const x = luminance(a) + 0.05;
  const y = luminance(b) + 0.05;
  return Math.max(x / y, y / x);
}
export function readable(color: string, background: string, minimum = 4.5) {
  if (contrast(color, background) >= minimum) return color;
  const target = luminance(background) > 0.179 ? "#000000" : "#ffffff";
  let low = 0, high = 1;
  for (let i = 0; i < 10; i++) {
    const mid = (low + high) / 2;
    if (contrast(blend(color, target, mid), background) >= minimum) high = mid;
    else low = mid;
  }
  return blend(color, target, high);
}

// Quantize before merging near neighbours, so a photograph costs at most 4096 bins.
export function samplePalettes(pixels: Uint8ClampedArray) {
  const bins = new Map<number, { sums: RGB; weight: number }>();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 100) continue;
    const index = (pixels[i] >> 4) * 256 + (pixels[i + 1] >> 4) * 16 + (pixels[i + 2] >> 4);
    const bin = bins.get(index) ?? { sums: [0, 0, 0] as RGB, weight: 0 };
    for (let k = 0; k < 3; k++) bin.sums[k] += pixels[i + k];
    bin.weight++;
    bins.set(index, bin);
  }
  const groups: { color: string; weight: number; saturation: number }[] = [];
  for (const { sums, weight } of [...bins.values()].sort((a,b) => b.weight - a.weight)) {
    const mean = sums.map(n => n / weight);
    const similar = groups.find(({ color }) => rgb(color).reduce((s, v, i) => s + (v - mean[i]) ** 2, 0) < 45 ** 2);
    if (similar) similar.weight += weight;
    else groups.push({ color: hex(mean), weight, saturation: Math.max(...mean) - Math.min(...mean) });
  }
  const dominant = groups.sort((a,b) => b.weight - a.weight)[0]?.color ?? "#e0ebf8";
  const score = (group: typeof groups[number]) => Math.sqrt(group.weight) * group.saturation;
  const accents = groups.filter(g => g.saturation >= 28).sort((a,b) => score(b) - score(a));
  const a = accents[0]?.color ?? "#245da8";
  const b = accents[1]?.color ?? (rgb(a)[0] > rgb(a)[2] ? "#215785" : "#bd542e");
  return [[a,b],[b,a]].map(([primary, secondary], i) => ({
    primary, secondary, background: blend("#ffffff", i ? secondary : dominant, i ? 0.16 : 0.25),
    panel: blend("#ffffff", dominant, 0.04), text: blend("#17191d", primary, 0.12),
  }));
}

export async function sampleImage(source: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = source;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("当前浏览器无法读取图片颜色");
  ctx.drawImage(image, 0, 0, 64, 64);
  return samplePalettes(ctx.getImageData(0, 0, 64, 64).data);
}
