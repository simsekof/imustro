import {
  ConnectionQuality,
  createLocalTracks,
  DisconnectReason,
  type LocalAudioTrack,
  type LocalVideoTrack,
  type Participant,
  type RemoteParticipant,
  type RemoteTrack,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
} from 'livekit-client';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { type CallApi, connectError, elapsed, type JoinInfo, minutesLeft } from './api';
import { Icon } from './icons';
import './call.css';

type Phase = 'prejoin' | 'connecting' | 'waiting' | 'live' | 'lost' | 'kicked' | 'ended';

const PRESET = { '360p': VideoPresets.h360, '540p': VideoPresets.h540, '720p': VideoPresets.h720 };
const enc = new TextEncoder();
const dec = new TextDecoder();

/** Tarayıcı ortamı görüşmeye uygun mu? Değilse anlaşılır Türkçe yönlendirme. */
export function environmentProblem(): string | null {
  if (typeof window === 'undefined') return null;
  const ua = navigator.userAgent;
  if (/FBAN|FBAV|Instagram|Line\/|; wv\)|WhatsApp/i.test(ua))
    return 'Bu sayfa uygulama içi tarayıcıda açıldı. Sağ üstteki menüden "Tarayıcıda aç" (Safari ya da Chrome) seç.';
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    return 'Bu tarayıcı kameraya erişemiyor. Sayfayı Safari ya da Chrome ile güvenli (https) adresten aç.';
  return null;
}

function mediaError(e: unknown): string {
  const n = (e as { name?: string })?.name ?? '';
  if (n === 'NotAllowedError' || n === 'SecurityError')
    return 'Kamera ve mikrofon izni verilmedi. Adres çubuğundaki kilit simgesine dokunup izin ver, sonra sayfayı yenile. Telefonda Ayarlar > tarayıcı > Kamera/Mikrofon izinlerini de kontrol et.';
  if (n === 'NotFoundError') return 'Kamera ya da mikrofon bulunamadı.';
  if (n === 'NotReadableError')
    return 'Kamera başka bir uygulamada açık. Onu kapatıp yeniden dene.';
  return 'Kamera ve mikrofon açılamadı. Sayfayı yenileyip yeniden dene.';
}

export interface CallViewProps {
  api: CallApi;
  info: JoinInfo;
  /** Uzman ekranında sağdaki özet (yalnız uzman görür). */
  sidebar?: ReactNode;
  /** Uzman: "Mesaj" düğmesi. */
  onMessage?: () => void;
  /** Görüşme bitti ya da ayrılındı. */
  onEnded: (how: 'ended' | 'left') => void;
}

/**
 * 1'e 1 görüşme: hazırlık → (danışan bekler, uzman kabul eder) → görüşme.
 * Uzman kabul edene kadar hiçbir taraf görüntü/ses yayınlamaz.
 * Bağlantı zayıflarsa kendi görüntüsü kapanır, ses sürer; düzelince geri açılır.
 */
export function CallView({ api, info, sidebar, onMessage, onEnded }: CallViewProps) {
  const expert = info.role === 'expert';
  const preset = PRESET[info.maxQuality] ?? VideoPresets.h720;
  const [phase, setPhase] = useState<Phase>('prejoin');
  const [error, setError] = useState<string | null>(environmentProblem());
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [audioOnly, setAudioOnly] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [waitingClient, setWaitingClient] = useState(false);
  const [remoteHere, setRemoteHere] = useState(false);
  const [remoteCam, setRemoteCam] = useState(false);
  const [liveAt, setLiveAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());

  const room = useRef<Room | null>(null);
  const audio = useRef<LocalAudioTrack | null>(null);
  const video = useRef<LocalVideoTrack | null>(null);
  const facing = useRef<'user' | 'environment'>('user');
  const admitted = useRef(info.started && expert);
  const leaving = useRef(false);
  const selfEl = useRef<HTMLVideoElement>(null);
  const remoteEl = useRef<HTMLVideoElement>(null);
  const remoteAudioEl = useRef<HTMLAudioElement>(null);
  // Kamera açık/kapalı tercihi: bağlantı düzelince görüntüyü geri açmak için.
  const camOnRef = useRef(camOn);
  camOnRef.current = camOn;

  // Hazırlık ve görüşme ekranı farklı <video> öğeleri kullanır: geçişte yeniden bağla.
  // biome-ignore lint/correctness/useExhaustiveDependencies: phase değişince yeniden bağlanır
  useEffect(() => {
    if (video.current && selfEl.current) video.current.attach(selfEl.current);
  }, [phase]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Hazırlık: kendi görüntüsü (yalnız kendisi görür).
  useEffect(() => {
    if (error) return;
    let cancelled = false;
    createLocalTracks({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: { resolution: preset.resolution, facingMode: 'user' },
    })
      .then((tracks) => {
        if (cancelled) {
          for (const t of tracks) t.stop();
          return;
        }
        for (const t of tracks) {
          if (t.kind === Track.Kind.Audio) audio.current = t as LocalAudioTrack;
          if (t.kind === Track.Kind.Video) {
            video.current = t as LocalVideoTrack;
            if (selfEl.current) t.attach(selfEl.current);
          }
        }
      })
      .catch((e: unknown) => setError(mediaError(e)));
    return () => {
      cancelled = true;
    };
  }, [error, preset]);

  // Sayfadan çıkınca her şeyi kapat.
  useEffect(
    () => () => {
      leaving.current = true;
      void room.current?.disconnect();
      audio.current?.stop();
      video.current?.stop();
    },
    [],
  );

  const send = useCallback((msg: { t: 'admit' | 'end' | 'waiting' }) => {
    void room.current?.localParticipant.publishData(enc.encode(JSON.stringify(msg)), {
      reliable: true,
    });
  }, []);

  const publishMine = useCallback(async () => {
    const r = room.current;
    if (!r) return;
    const lp = r.localParticipant;
    for (const t of [audio.current, video.current]) {
      if (t && !lp.getTrackPublications().some((p) => p.track === t))
        await lp.publishTrack(t, {
          simulcast: true,
          ...(t.kind === Track.Kind.Video ? { videoEncoding: preset.encoding } : {}),
        });
    }
    setLiveAt((x) => x ?? Date.now());
    setPhase('live');
  }, [preset]);

  const admit = useCallback(async () => {
    admitted.current = true;
    setWaitingClient(false);
    await publishMine();
    send({ t: 'admit' });
    void api.start(info.secret).catch(() => {});
  }, [api, info.secret, publishMine, send]);

  const finish = useCallback(
    async (how: 'ended' | 'left') => {
      leaving.current = true;
      if (expert && how === 'ended') {
        send({ t: 'end' });
        await api.end(info.secret).catch(() => {});
      }
      await room.current?.disconnect();
      audio.current?.stop();
      video.current?.stop();
      setPhase('ended');
      onEnded(how);
    },
    [api, expert, info.secret, onEnded, send],
  );

  const attachRemote = useCallback((track: RemoteTrack) => {
    if (track.kind === Track.Kind.Video && remoteEl.current) {
      track.attach(remoteEl.current);
      setRemoteCam(!track.isMuted);
    }
    if (track.kind === Track.Kind.Audio && remoteAudioEl.current)
      track.attach(remoteAudioEl.current);
  }, []);

  const connect = useCallback(
    async (fresh: boolean) => {
      setError(null);
      setPhase('connecting');
      const r = new Room({ adaptiveStream: true, dynacast: true, disconnectOnPageLeave: true });
      room.current = r;
      const isOther = (p: Participant) => p.identity !== info.identity;
      r.on(RoomEvent.TrackSubscribed, (track) => attachRemote(track))
        .on(RoomEvent.TrackMuted, (pub, p) => {
          if (isOther(p) && pub.kind === Track.Kind.Video) setRemoteCam(false);
        })
        .on(RoomEvent.TrackUnmuted, (pub, p) => {
          if (isOther(p) && pub.kind === Track.Kind.Video) setRemoteCam(true);
        })
        .on(RoomEvent.TrackUnsubscribed, (track) => {
          track.detach();
          if (track.kind === Track.Kind.Video) setRemoteCam(false);
        })
        .on(RoomEvent.ParticipantConnected, () => {
          setRemoteHere(true);
          if (expert && admitted.current) send({ t: 'admit' });
          if (!expert) send({ t: 'waiting' });
        })
        .on(RoomEvent.ParticipantDisconnected, () => {
          setRemoteHere(false);
          setRemoteCam(false);
          setWaitingClient(false);
        })
        .on(RoomEvent.DataReceived, (payload: Uint8Array, p?: RemoteParticipant) => {
          if (!p) return;
          let msg: { t?: string } = {};
          try {
            msg = JSON.parse(dec.decode(payload)) as { t?: string };
          } catch {
            return;
          }
          if (!expert && msg.t === 'admit') void publishMine();
          if (!expert && msg.t === 'end') void finish('ended');
          if (expert && msg.t === 'waiting') {
            if (admitted.current) send({ t: 'admit' });
            else setWaitingClient(true);
          }
        })
        .on(RoomEvent.ConnectionQualityChanged, (q: ConnectionQuality, p: Participant) => {
          if (p !== r.localParticipant || !video.current) return;
          if (q === ConnectionQuality.Poor || q === ConnectionQuality.Lost) {
            if (!video.current.isMuted) {
              void video.current.mute();
              setAudioOnly(true);
            }
          } else if (q === ConnectionQuality.Excellent || q === ConnectionQuality.Good) {
            setAudioOnly((was) => {
              if (was && camOnRef.current) void video.current?.unmute();
              return false;
            });
          }
        })
        .on(RoomEvent.Reconnecting, () => setReconnecting(true))
        .on(RoomEvent.Reconnected, () => setReconnecting(false))
        .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
          setReconnecting(false);
          if (leaving.current) return;
          setPhase(reason === DisconnectReason.DUPLICATE_IDENTITY ? 'kicked' : 'lost');
        });
      let cred: { url: string; token: string };
      try {
        cred = fresh ? { url: info.url, token: info.token } : await api.token(info.secret);
      } catch (e) {
        // Bizim sunucumuzun mesajları zaten Türkçe ve anlaşılır.
        setError(e instanceof Error ? e.message : 'Görüşmeye bağlanılamadı. Yeniden dene.');
        setPhase('lost');
        return;
      }
      try {
        await r.connect(cred.url, cred.token);
      } catch (e) {
        setError(connectError(e));
        setPhase('lost');
        return;
      }
      const other = [...r.remoteParticipants.values()][0];
      setRemoteHere(!!other);
      for (const p of r.remoteParticipants.values())
        for (const pub of p.trackPublications.values()) if (pub.track) attachRemote(pub.track);
      if (expert) {
        if (admitted.current) await publishMine();
        else setPhase('waiting');
      } else {
        setPhase('waiting');
        send({ t: 'waiting' });
      }
    },
    [api, attachRemote, expert, finish, info, publishMine, send],
  );

  const toggleMic = () => {
    const t = audio.current;
    if (!t) return;
    void (micOn ? t.mute() : t.unmute());
    setMicOn(!micOn);
  };
  const toggleCam = () => {
    const t = video.current;
    if (!t) return;
    void (camOn ? t.mute() : t.unmute());
    setCamOn(!camOn);
    setAudioOnly(false);
  };
  const flip = () => {
    facing.current = facing.current === 'user' ? 'environment' : 'user';
    void video.current?.restartTrack({ facingMode: facing.current, resolution: preset.resolution });
  };
  const canFlip = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;

  const controls = (inCall: boolean) => (
    <div className="ic-ct">
      <Btn icon="mic" label="Ses" off={!micOn} onClick={toggleMic} />
      <Btn icon="cam" label={inCall ? 'Kamera' : 'Görüntü'} off={!camOn} onClick={toggleCam} />
      {canFlip && <Btn icon="flip" label="Çevir" onClick={flip} />}
      {inCall && expert && onMessage && <Btn icon="msg" label="Mesaj" onClick={onMessage} />}
      {inCall && (
        <Btn
          icon="leave"
          label={expert ? 'Bitir' : 'Ayrıl'}
          danger
          onClick={() => void finish(expert ? 'ended' : 'left')}
        />
      )}
    </div>
  );

  if (phase === 'ended') return <div className="ic-center">Görüşme sona erdi.</div>;

  if (phase === 'prejoin')
    return (
      <div className="ic-pre">
        <h1>Hazır mısın?</h1>
        <p className="ic-mut">Görüntünü şimdilik yalnız sen görüyorsun.</p>
        {error ? (
          <p className="ic-err" role="alert">
            {error}
          </p>
        ) : (
          <div className="ic-preview">
            <video ref={selfEl} className="ic-mirror" muted playsInline autoPlay />
            {!camOn && <div className="ic-off">Görüntü kapalı</div>}
          </div>
        )}
        {!error && controls(false)}
        <div className="ic-card">
          <div className="ic-row">
            <Icon name="headset" />
            <div>
              <b>Kulaklık tak</b>
              <span className="ic-mut">Konuştuğun yalnız sende kalsın</span>
            </div>
          </div>
          <div className="ic-row">
            <Icon name="lock" />
            <div>
              <b>Görüşme kaydedilmez</b>
              <span className="ic-mut">
                Yalnız sen ve {expert ? 'danışanın' : 'uzmanın'} katılabilir
              </span>
            </div>
          </div>
        </div>
        <button
          type="button"
          className="ic-bt"
          disabled={!!error && !audio.current}
          onClick={() => void connect(true)}
        >
          Katıl
        </button>
      </div>
    );

  const endsIn = minutesLeft(info.startsAt, info.durationMin, now);
  const stage = (
    <section className="ic-stage">
      <div className="ic-video">
        <video ref={remoteEl} className="ic-remote" muted playsInline autoPlay />
        <audio ref={remoteAudioEl} autoPlay>
          <track kind="captions" />
        </audio>
        {(!remoteCam || phase !== 'live') && (
          <div className="ic-center ic-dark">
            {phase === 'connecting' && 'Bağlanıyor…'}
            {phase === 'waiting' &&
              (expert
                ? waitingClient
                  ? `${info.otherName || 'Danışan'} katıldı, seni bekliyor.`
                  : `${info.otherName || 'Danışan'} henüz katılmadı.`
                : 'Uzmanın seni birazdan kabul edecek.')}
            {phase === 'live' &&
              (remoteHere
                ? 'Karşı tarafın görüntüsü kapalı.'
                : 'Karşı taraf bağlantıdan düştü, bekleniyor…')}
            {phase === 'lost' && (
              <>
                <span>{error ?? 'Bağlantı koptu.'}</span>
                <button type="button" className="ic-bt" onClick={() => void connect(false)}>
                  Yeniden bağlan
                </button>
              </>
            )}
            {phase === 'kicked' &&
              'Bu görüşmeye başka bir cihazdan girdin. Bu pencereyi kapatabilirsin.'}
            {expert && phase === 'waiting' && waitingClient && (
              <button type="button" className="ic-bt" onClick={() => void admit()}>
                Kabul et
              </button>
            )}
          </div>
        )}
        <div className="ic-pill ic-tl">
          <Icon name="lock" small />
          {info.otherName || (expert ? 'Danışan' : 'Uzman')}
          {liveAt && ` · ${elapsed(now - liveAt)}`}
        </div>
        {expert && <div className="ic-pill ic-tr">Bitişe {endsIn} dk</div>}
        {reconnecting && <div className="ic-pill ic-tc ic-red">Bağlanıyor</div>}
        {audioOnly && <div className="ic-pill ic-tc ic-yel">Bağlantı zayıf · yalnız ses</div>}
        <div className="ic-me">
          <video ref={selfEl} className="ic-mirror" muted playsInline autoPlay />
        </div>
      </div>
      <div className="ic-bar">{controls(true)}</div>
    </section>
  );

  return sidebar ? (
    <div className="ic-win">
      {stage}
      <aside className="ic-side">{sidebar}</aside>
    </div>
  ) : (
    stage
  );
}

function Btn(p: {
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  off?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`ic-btn${p.danger ? ' ic-x' : ''}${p.off ? ' ic-offb' : ''}`}
      aria-pressed={p.off === undefined ? undefined : !p.off}
      onClick={p.onClick}
    >
      <span>
        <Icon name={p.icon} />
      </span>
      {p.off ? `${p.label} kapalı` : p.label}
    </button>
  );
}

/**
 * Görüşme servisinin (LiveKit) İngilizce hatalarını danışana/uzmana anlaşılır
 * Türkçeye çevirir. Teknik ayrıntı yalnız konsola yazılır (jeton ya da kod içermez).
 */
