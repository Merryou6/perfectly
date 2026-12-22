import { useEffect, useRef, useState } from "react";

export function RoomAudio({ name, stream, volume, muted }: {
  name: string; stream: MediaStream; volume: number; muted: boolean;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => { if (audio.current) audio.current.volume = volume / 100; }, [volume]);
  useEffect(() => {
    const element = audio.current;
    let alive = true;
    if (element) {
      element.srcObject = stream;
      void element.play().then(() => { if (alive) setBlocked(false); }, () => { if (alive) setBlocked(true); });
    }
    return () => { alive = false; if (element) element.srcObject = null; };
  }, [stream]);
  return <><audio ref={audio} autoPlay muted={muted} aria-label={`${name} 的语音`} />
    {blocked ? <button className="secondary-button" type="button" onClick={() => {
      void audio.current?.play().then(() => setBlocked(false), () => setBlocked(true));
    }}>播放 {name} 的语音</button> : null}</>;
}
