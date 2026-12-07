import type { CommunityPageVersionDetail } from "@perfectly/contracts";

export function VersionChanges({ detail }: { detail: CommunityPageVersionDetail }) {
  const { schema, previous, version } = detail;
  const before = previous?.schema;
  const changes = [
    before?.theme.accent !== schema.theme.accent && "强调色",
    (before?.theme.cardStyle ?? "outlined") !== (schema.theme.cardStyle ?? "outlined") && "卡片样式",
    before?.theme.backgroundFileId !== schema.theme.backgroundFileId && "背景图片",
  ].filter(Boolean);
  const byId = new Map(before?.cards.map((card, index) => [card.id, { card, index }]));
  for (const [index, card] of schema.cards.entries()) {
    const old = byId.get(card.id);
    byId.delete(card.id);
    if (!old) changes.push(`新增「${card.title}」`);
    else {
      if (old.card.title !== card.title) changes.push(`「${old.card.title}」更名为「${card.title}」`);
      if (old.card.body !== card.body) changes.push(`「${card.title}」更新了说明`);
      if (old.card.type !== card.type || old.card.action !== card.action) changes.push(`「${card.title}」更新了类型或动作`);
      if ((old.card.enabled ?? true) !== (card.enabled ?? true)) changes.push(`「${card.title}」已${card.enabled === false ? "停用" : "启用"}`);
      if (old.index !== index) changes.push(`「${card.title}」移到第 ${index + 1} 位`);
    }
  }
  for (const { card } of byId.values()) changes.push(`移除「${card.title}」`);
  return (
    <section className="editor-version-diff" aria-label="版本差异">
      <strong>{previous ? `v${previous.versionNo} → v${version.versionNo}` : `v${version.versionNo} 首次发布`}</strong>
      {changes.length ? <ul>{changes.map((change, index) => <li key={index}>{change}</li>)}</ul> : <p>页面配置相同</p>}
      <details>
        <summary>查看版本配置</summary>
        <pre>{JSON.stringify(schema, null, 2)}</pre>
      </details>
    </section>
  );
}
