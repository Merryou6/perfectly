import type { PropsWithChildren, ReactNode } from "react";
import { Avatar } from "@/components/Avatar";
import type { VoiceSettings } from "@/services/voice-settings";

export interface VoiceLifecycle {
  settings: VoiceSettings;
  onJoined: () => void;
  onInputError: (message: string) => void;
  onSpeaking: (peerId: string, userId: number, speaking: boolean) => void;
  onDisconnected: (message: string) => void;
}

type Member = {
  id: string;
  name: string;
  status: string;
  avatarUrl?: string | null;
  avatarFileId?: number | null;
  audio?: ReactNode;
  action?: ReactNode;
};

export function VoiceMembers({ members, children }: PropsWithChildren<{ members: Member[] }>) {
  return <section className="channel-voice" aria-label="语音交流">
    <div className="channel-voice__header">
      <h3>语音成员 <span>{members.length} 人在线</span></h3>
      {children}
    </div>
    <ul aria-label="语音成员" className="voice-member-grid">
      {members.map((member) => <li key={member.id} className="voice-member">
        <Avatar name={member.name} src={member.avatarUrl} fileId={member.avatarFileId} size="large" />
        <div className="voice-member__info">
          <span>{member.name} · {member.status}</span>
          {member.audio}
          {member.action}
        </div>
      </li>)}
    </ul>
  </section>;
}
