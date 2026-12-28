import {
  Aperture,
  Bookmark,
  BookOpen,
  Clapperboard,
  Coffee,
  Compass,
  Feather,
  Flame,
  Flower2,
  Gamepad2,
  Gem,
  Globe,
  Headphones,
  Hexagon,
  Layers,
  Orbit,
  PawPrint,
  Shapes,
  Sparkles,
  Terminal,
  Trees,
  Utensils,
  Waves,
  type LucideIcon,
} from "lucide-react";

const SEMANTIC_ICONS: Array<[RegExp, LucideIcon]> = [
  [/城市|漫游|街|路|旅|行|探|步/, Compass],
  [/胶片|摄影|相机|光影|快门|镜头|暗房/, Aperture],
  [/咖啡|茶|饮|吧/, Coffee],
  [/食堂|美食|吃|餐|饭|厨|烘焙|面包|甜/, Utensils],
  [/纸|书|读|文|诗|笔|墨|阅|字/, BookOpen],
  [/声|音|乐|歌|播客|听|电台|唱/, Headphones],
  [/湾|海|湖|水|浪|岛|港|岸|潮|河/, Waves],
  [/游|竞|赛|战|球|运动|电竞/, Gamepad2],
  [/码|技|科|程|开|算法|数|极客|ai/i, Terminal],
  [/樱|花|卉/, Flower2],
  [/森|林|山|野|树|植|园|露营/, Trees],
  [/猫|狗|宠|动物/, PawPrint],
  [/影|剧|漫|番|电影|视/, Clapperboard],
];

const FALLBACK_ICONS: LucideIcon[] = [
  Compass,
  Sparkles,
  Layers,
  Globe,
  Orbit,
  Hexagon,
  Shapes,
  Feather,
  Gem,
  Flame,
  Bookmark,
];

function hashString(input: string) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function CommunityIcon({
  name,
  id,
  size = 15,
}: {
  name: string;
  id?: number;
  size?: number;
}) {
  const trimmed = name.trim();
  const matched = SEMANTIC_ICONS.find(([pattern]) => pattern.test(trimmed));
  const Icon = matched
    ? matched[1]
    : FALLBACK_ICONS[hashString(`${id ?? ""}:${trimmed}`) % FALLBACK_ICONS.length];
  return <Icon size={size} strokeWidth={2} aria-hidden="true" />;
}
