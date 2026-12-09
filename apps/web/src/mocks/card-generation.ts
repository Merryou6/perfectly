import type { CardResources, CommunityCard, CommunityPageSchema } from "@perfectly/contracts";
import { MockError } from "./router";

export function generateCardSchema(
  input: CommunityPageSchema, prompt: string, resources: CardResources, invalidOutput: boolean,
): CommunityPageSchema {
  if (/跨社区|平台级|私有|私密|脚本|外部|CSS|DOM|JavaScript/i.test(prompt)) {
    throw new MockError(422, "当前能力不支持跨社区、私有数据、外部资源和自定义代码");
  }
  const schema = structuredClone(input);
  let recognized = false;
  if (/蓝色|海岸蓝/.test(prompt)) { schema.theme.accent = "ocean"; recognized = true; }
  if (/琥珀|暖色/.test(prompt)) { schema.theme.accent = "amber"; recognized = true; }
  if (/松林绿|绿色/.test(prompt)) { schema.theme.accent = "forest"; recognized = true; }
  if (/单列|一列|两列|双列|网格/.test(prompt)) {
    schema.version = 2;
    schema.layout = /单列|一列/.test(prompt) ? "stack" : "grid";
    recognized = true;
  }
  if (/浅底|浅色卡片|描边/.test(prompt)) {
    schema.theme.cardStyle = /描边/.test(prompt) ? "outlined" : "tinted";
    recognized = true;
  }
  function upsert(card: CommunityCard) {
    const index = schema.cards.findIndex(({ id }) => id === card.id);
    if (index === -1) {
      if (schema.cards.length === 8) throw new MockError(422, "页面已达到 8 张卡片，请先移除不需要的卡片");
      schema.cards.push(card);
    } else {
      schema.cards[index] = card;
    }
    recognized = true;
  }
  if (/帖子列表|最新帖子|公开帖子|帖子卡|瀑布流/.test(prompt)) {
    schema.version = 2;
    upsert({ id: "generated-posts", type: "data", title: "最新帖子", body: "", action: null,
      binding: { source: "posts", titleField: "title", detailField: "author", pageSize: 5 },
      interaction: /筛选/.test(prompt) ? "filter" : "post-detail" });
  }
  if (/排行榜|热榜|榜单/.test(prompt)) {
    const board = resources.leaderboards[0];
    if (!board) throw new MockError(422, "本社区没有可用的公开排行榜");
    schema.version = 2;
    upsert({ id: "generated-board", type: "data", title: board.name, body: "", action: null,
      binding: { source: "leaderboard", resourceId: board.id, titleField: "name", detailField: "rank", pageSize: 5 },
      interaction: "refresh" });
  }
  const announcement = /公告[：:]\s*([^\n]+)/.exec(prompt)?.[1]?.trim();
  if (announcement) {
    if ([...announcement].length > 240) throw new MockError(422, "公告正文最多 240 字");
    upsert({ id: "generated-notice", type: "notice", title: "社区公告", body: announcement, action: null });
  }
  if (/加入申请|加入社区按钮/.test(prompt)) {
    upsert({ id: "generated-join", type: "action", title: "加入社区", body: "", action: "join-community" });
  }
  if (!recognized) throw new MockError(422, "当前支持布局、主题、公开帖子、排行榜、公告及加入社区动作");
  if (invalidOutput) Object.assign(schema.cards[0], { type: "external-widget" });
  return schema;
}
