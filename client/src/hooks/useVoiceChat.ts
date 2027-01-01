import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoicePeerState } from '@shared/types';
import type { GameSocket } from './useSocket';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export interface UseVoiceChatResult {
  joined: boolean;
  muted: boolean;
  deafened: boolean;
  micError: string | null;
  listenOnly: boolean;
  peers: VoicePeerState[];
  speakingSeats: Set<number>;
  peerVolumes: Record<number, number>;
  peerLocalMuted: Record<number, boolean>;
  joinVoice: () => Promise<void>;
  leaveVoice: () => void;
  toggleMute: () => void;
  toggleDeafen: () => void;
  setPeerVolume: (seat: number, volume: number) => void;
  togglePeerLocalMute: (seat: number) => void;
}

export function useVoiceChat(socket: GameSocket | null, mySeat: number | null): UseVoiceChatResult {
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [listenOnly, setListenOnly] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [peers, setPeers] = useState<VoicePeerState[]>([]);
  const [speakingSeats, setSpeakingSeats] = useState<Set<number>>(new Set());
  const [peerVolumes, setPeerVolumes] = useState<Record<number, number>>({});
  const [peerLocalMuted, setPeerLocalMuted] = useState<Record<number, boolean>>({});

  const joinedRef = useRef(false);
  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const mySeatRef = useRef<number | null>(mySeat);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const audiosRef = useRef<Map<number, HTMLAudioElement>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<Map<number, AnalyserNode>>(new Map());
  const vadTimerRef = useRef<number | null>(null);
  const peerVolumesRef = useRef<Record<number, number>>({});
  const peerLocalMutedRef = useRef<Record<number, boolean>>({});

  mySeatRef.current = mySeat;
  peerVolumesRef.current = peerVolumes;
  peerLocalMutedRef.current = peerLocalMuted;

  const ensureAudioCtx = () => {
    if (!audioCtxRef.current) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) audioCtxRef.current = new AC();
    }
    if (audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  };

  const attachVAD = useCallback((seat: number, stream: MediaStream) => {
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analysersRef.current.set(seat, analyser);
    } catch {
      // Ignore VAD errors on restricted browsers
    }
  }, []);

  const applyAudioElementVolumes = useCallback(() => {
    for (const [seat, audio] of audiosRef.current.entries()) {
      const isLocMuted = Boolean(peerLocalMutedRef.current[seat]);
      const vol = peerVolumesRef.current[seat] ?? 1;
      audio.muted = deafenedRef.current || isLocMuted;
      audio.volume = Math.max(0, Math.min(1, vol));
    }
  }, []);

  const cleanupPeer = useCallback((seat: number) => {
    const pc = pcsRef.current.get(seat);
    if (pc) {
      pc.close();
      pcsRef.current.delete(seat);
    }
    const audio = audiosRef.current.get(seat);
    if (audio) {
      audio.srcObject = null;
      audio.remove();
      audiosRef.current.delete(seat);
    }
    analysersRef.current.delete(seat);
  }, []);

  const createPeerConnection = useCallback(
    (targetSeat: number): RTCPeerConnection => {
      const existing = pcsRef.current.get(targetSeat);
      if (existing) {
        existing.close();
        pcsRef.current.delete(targetSeat);
      }

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcsRef.current.set(targetSeat, pc);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onicecandidate = (e) => {
        if (e.candidate && socket) {
          socket.emit('voice:ice', { targetSeat, candidate: e.candidate.toJSON() });
        }
      };

      pc.ontrack = (e) => {
        const [stream] = e.streams;
        if (!stream) return;
        let audio = audiosRef.current.get(targetSeat);
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          audio.setAttribute('playsinline', 'true');
          audio.style.display = 'none';
          document.body.appendChild(audio);
          audiosRef.current.set(targetSeat, audio);
        }
        audio.srcObject = stream;
        applyAudioElementVolumes();
        audio.play().catch(() => {});
        attachVAD(targetSeat, stream);
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupPeer(targetSeat);
        }
      };

      return pc;
    },
    [socket, applyAudioElementVolumes, attachVAD, cleanupPeer]
  );

  // VAD polling loop
  useEffect(() => {
    if (!joined) {
      setSpeakingSeats(new Set());
      if (vadTimerRef.current) {
        window.clearInterval(vadTimerRef.current);
        vadTimerRef.current = null;
      }
      return;
    }

    const buf = new Uint8Array(64);
    vadTimerRef.current = window.setInterval(() => {
      const next = new Set<number>();
      for (const [seat, analyser] of analysersRef.current.entries()) {
        if (seat === mySeatRef.current && mutedRef.current) continue;
        analyser.getByteFrequencyData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i];
        const avg = sum / buf.length;
        if (avg > 18) next.add(seat);
      }
      setSpeakingSeats((prev) => {
        if (prev.size === next.size && Array.from(prev).every((s) => next.has(s))) return prev;
        return next;
      });
    }, 120);

    return () => {
      if (vadTimerRef.current) {
        window.clearInterval(vadTimerRef.current);
        vadTimerRef.current = null;
      }
    };
  }, [joined]);

  const leaveVoice = useCallback(() => {
    joinedRef.current = false;
    setJoined(false);
    setListenOnly(false);
    if (socket) socket.emit('voice:leave');

    for (const seat of Array.from(pcsRef.current.keys())) {
      cleanupPeer(seat);
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (mySeatRef.current !== null) {
      analysersRef.current.delete(mySeatRef.current);
    }
    setSpeakingSeats(new Set());
  }, [socket, cleanupPeer]);

  const joinVoice = useCallback(async () => {
    if (!socket || joinedRef.current) return;
    setMicError(null);
    ensureAudioCtx();

    let gotMic = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      localStreamRef.current = stream;
      gotMic = true;
      setListenOnly(false);
      if (mySeatRef.current !== null) {
        attachVAD(mySeatRef.current, stream);
      }
    } catch {
      setListenOnly(true);
      setMuted(true);
      mutedRef.current = true;
      setMicError('Mikrofon erişimi verilmedi. Sadece dinleme modundasınız.');
    }

    joinedRef.current = true;
    setJoined(true);
    socket.emit('voice:join');
    if (!gotMic) {
      socket.emit('voice:state', { muted: true, deafened: deafenedRef.current });
    }
  }, [socket, attachVAD]);

  const toggleMute = useCallback(() => {
    if (!joinedRef.current || listenOnly) return;
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
    }
    socket?.emit('voice:state', { muted: next, deafened: deafenedRef.current });
  }, [socket, listenOnly]);

  const toggleDeafen = useCallback(() => {
    const next = !deafenedRef.current;
    deafenedRef.current = next;
    setDeafened(next);
    applyAudioElementVolumes();
    if (joinedRef.current) {
      socket?.emit('voice:state', { muted: mutedRef.current, deafened: next });
    }
  }, [socket, applyAudioElementVolumes]);

  const setPeerVolume = useCallback(
    (seat: number, volume: number) => {
      setPeerVolumes((prev) => {
        const next = { ...prev, [seat]: volume };
        peerVolumesRef.current = next;
        return next;
      });
      applyAudioElementVolumes();
    },
    [applyAudioElementVolumes]
  );

  const togglePeerLocalMute = useCallback(
    (seat: number) => {
      setPeerLocalMuted((prev) => {
        const next = { ...prev, [seat]: !prev[seat] };
        peerLocalMutedRef.current = next;
        return next;
      });
      applyAudioElementVolumes();
    },
    [applyAudioElementVolumes]
  );

  // Socket signaling listeners
  useEffect(() => {
    if (!socket) return;

    const onPeers = async (list: VoicePeerState[]) => {
      setPeers(list);
      if (!joinedRef.current || mySeatRef.current === null) return;
      const me = mySeatRef.current;
      // Deterministic initiator rule: lower seat number initiates WebRTC offer
      for (const peer of list) {
        if (peer.seat === me) continue;
        if (!pcsRef.current.has(peer.seat) && me < peer.seat) {
          const pc = createPeerConnection(peer.seat);
          try {
            const offer = await pc.createOffer({ offerToReceiveAudio: true });
            await pc.setLocalDescription(offer);
            socket.emit('voice:offer', { targetSeat: peer.seat, sdp: offer });
          } catch {
            // ignore offer error
          }
        }
      }
    };

    const onOffer = async ({ fromSeat, sdp }: { fromSeat: number; sdp: unknown }) => {
      if (!joinedRef.current) return;
      const pc = createPeerConnection(fromSeat);
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp as RTCSessionDescriptionInit));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('voice:answer', { targetSeat: fromSeat, sdp: answer });
      } catch {
        // ignore
      }
    };

    const onAnswer = async ({ fromSeat, sdp }: { fromSeat: number; sdp: unknown }) => {
      const pc = pcsRef.current.get(fromSeat);
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp as RTCSessionDescriptionInit));
      } catch {
        // ignore
      }
    };

    const onIce = async ({ fromSeat, candidate }: { fromSeat: number; candidate: unknown }) => {
      const pc = pcsRef.current.get(fromSeat);
      if (!pc) return;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate as RTCIceCandidateInit));
      } catch {
        // ignore
      }
    };

    const onPeerLeft = ({ seat }: { seat: number }) => {
      cleanupPeer(seat);
    };

    socket.on('voice:peers', onPeers);
    socket.on('voice:offer', onOffer);
    socket.on('voice:answer', onAnswer);
    socket.on('voice:ice', onIce);
    socket.on('voice:peerLeft', onPeerLeft);

    return () => {
      socket.off('voice:peers', onPeers);
      socket.off('voice:offer', onOffer);
      socket.off('voice:answer', onAnswer);
      socket.off('voice:ice', onIce);
      socket.off('voice:peerLeft', onPeerLeft);
    };
  }, [socket, createPeerConnection, cleanupPeer]);

  // Keyboard shortcut: M to toggle mute
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'm' || e.key === 'M') {
        if (joinedRef.current && !listenOnly) toggleMute();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleMute, listenOnly]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (joinedRef.current) leaveVoice();
    };
  }, [leaveVoice]);

  return {
    joined,
    muted,
    deafened,
    micError,
    listenOnly,
    peers,
    speakingSeats,
    peerVolumes,
    peerLocalMuted,
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleDeafen,
    setPeerVolume,
    togglePeerLocalMute,
  };
}
