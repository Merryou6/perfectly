import type { Channel, ChannelGroup, ChannelType } from "@perfectly/contracts";

export function makeDefaultMockChannels(communityId: number, nextId: () => number) {
  const groups: ChannelGroup[] = [];
  const channels: Channel[] = [];
  for (const [type, label] of [["TEXT", "文字"], ["VOICE", "语音"]] as const satisfies ReadonlyArray<readonly [ChannelType, string]>) {
    const groupId = nextId();
    groups.push({ id: groupId, communityId, name: label + "分组" });
    channels.push({
      id: nextId(), communityId, groupId, name: label + "频道", description: "",
      type, status: "OPEN", memberOnly: true, createdAt: new Date().toISOString(),
      actions: { edit: true, close: true, enter: true, send: type === "TEXT" },
    });
  }
  return { groups, channels };
}
