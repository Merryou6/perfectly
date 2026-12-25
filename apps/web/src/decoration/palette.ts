import { blend, contrast, readable, hex, rgb, luminance } from '@perfectly/contracts/decoration-colors';
export { blend, contrast, readable };
type RGB=[number,number,number];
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
