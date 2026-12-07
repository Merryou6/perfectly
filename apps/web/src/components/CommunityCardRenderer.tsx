import { Text, View } from "@tarojs/components";
import {
  ArrowUpRight,
  Hash,
  Megaphone,
  Sparkles,
  Users,
} from "lucide-react";
import type {
  CommunityCard,
  CommunityCardAction,
  CommunityPageSchema,
} from "@/types";
import { Component, type ReactNode, useState } from "react";
import { useMediaResource } from "@/components/media/useMediaResource";
import { cardAccents, isRenderableCard } from "@/utils/community-cards";
import "./CommunityCardRenderer.css";

interface CommunityCardRendererProps {
  schema: CommunityPageSchema;
  memberCount: number;
  postCount: number;
  onAction: (action: CommunityCardAction) => void;
  preview?: boolean;
  actionAvailable?: (action: CommunityCardAction) => boolean;
}

export function CommunityBackground({ fileId }: { fileId: number }) {
  const resource = useMediaResource(fileId, "original", true);
  const [brokenUrl, setBrokenUrl] = useState<string>();
  if (!resource?.url || resource.url === brokenUrl) return null;
  return <img className="community-theme__background" alt="" aria-hidden="true" src={resource.url}
    onError={() => setBrokenUrl(resource.url)} />;
}

const unavailableCard = <div className="page-card" role="status">此卡片暂不可用</div>;

class CardBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? unavailableCard : this.props.children;
  }
}

export function CommunityCardRenderer({
  schema,
  memberCount,
  postCount,
  onAction,
  preview = false,
  actionAvailable,
}: CommunityCardRendererProps) {
  if (schema?.version !== 1 || !Array.isArray(schema.cards)) return unavailableCard;
  const accent = cardAccents.includes(schema.theme?.accent) ? schema.theme.accent : "forest";
  const background = schema.theme?.backgroundFileId;
  const seen = new Set<string>();
  return (
    <View
      className={`card-page card-page--${accent}${preview ? " card-page--preview" : ""}${schema.theme?.cardStyle === "tinted" ? " card-page--tinted" : ""}`}
    >
      {preview && background ? <CommunityBackground key={background} fileId={background} /> : null}
      {schema.cards.slice(0, 8).map((card, index) => {
        if (card?.enabled === false) return null;
        const valid = isRenderableCard(card) && !seen.has(card.id);
        if (valid) seen.add(card.id);
        return <CardBoundary key={`${card?.id ?? "invalid"}:${index}`}>{valid ? (
        <View
          className={`page-card page-card--${card.type} ${
            card.type === "hero" ? "page-card--wide" : ""
          }`}
        >
          <View className="page-card__heading">
            <View className="page-card__icon">{renderIcon(card)}</View>
            <Text className="page-card__kicker">{cardKicker(card)}</Text>
          </View>
          <Text className="page-card__title">{card.title}</Text>
          {card.type === "stats" ? (
            <View className="page-card__stats">
              <View>
                <Text className="page-card__stat-value">{memberCount}</Text>
                <Text className="page-card__stat-label">成员</Text>
              </View>
              <View>
                <Text className="page-card__stat-value">{postCount}</Text>
                <Text className="page-card__stat-label">帖子</Text>
              </View>
            </View>
          ) : null}
          {card.body ? <Text className="page-card__body">{card.body}</Text> : null}
          {card.type === "action" && card.action ? (
            <button
              type="button"
              className="page-card__action"
              disabled={actionAvailable ? !actionAvailable(card.action) : undefined}
              onClick={() => { if (card.action) onAction(card.action); }}
            >
              查看
              <ArrowUpRight size={15} />
            </button>
          ) : null}
        </View>
        ) : unavailableCard}</CardBoundary>;
      })}
    </View>
  );
}

function renderIcon(card: CommunityCard) {
  if (card.type === "notice") return <Megaphone size={17} />;
  if (card.type === "stats") return <Users size={17} />;
  if (card.type === "action") return <ArrowUpRight size={17} />;
  return <Sparkles size={17} />;
}

function cardKicker(card: CommunityCard) {
  if (card.type === "notice") return "NOTICE";
  if (card.type === "stats") return "LIVE";
  if (card.type === "action") return "ACTION";
  return "COMMUNITY";
}
