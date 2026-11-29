"use client";

import { useRef, useState } from "react";

const NOTE_STRINGS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

type PitchData = {
  hz: number;
  note: string;
  cents: number;
};

type PitchLogEntry = {
  time: number; // seconds since recording started
  pitch: PitchData | null;
};

function frequencyToNote(hz: number) {
  const noteNum = 12 * (Math.log(hz / 440) / Math.log(2));
  const midi = Math.round(noteNum) + 69;
  const noteName = NOTE_STRINGS[midi % 12];
  const octave = Math.floor(midi / 12) - 1;
  const cents = Math.floor((noteNum - Math.round(noteNum)) * 100);
  return { note: `${noteName}${octave}`, cents };
}

export default function PitchRecorderPage() {
  const [isRecording, setIsRecording] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activePitch, setActivePitch] = useState<PitchData | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const startTimeRef = useRef<number>(0);
  const pitchHistoryRef = useRef<PitchLogEntry[]>([]);

  const startSession = async () => {
    try {
      setError(null);
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
        setAudioUrl(null);
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;

      const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;

      await audioCtx.audioWorklet.addModule(`${basePath}/pitch-processor.js`);
      const source = audioCtx.createMediaStreamSource(stream);
      const pitchNode = new AudioWorkletNode(audioCtx, "pitch-processor");

      pitchHistoryRef.current = [];
      startTimeRef.current = performance.now();

      pitchNode.port.onmessage = (event) => {
        const { hz } = event.data;
        const elapsedSec = (performance.now() - startTimeRef.current) / 1000;

        if (hz > 50 && hz < 2000) {
          const { note, cents } = frequencyToNote(hz);
          const data: PitchData = { hz: Math.round(hz * 10) / 10, note, cents };
          setActivePitch(data);
          pitchHistoryRef.current.push({ time: elapsedSec, pitch: data });
        } else {
          setActivePitch(null);
          pitchHistoryRef.current.push({ time: elapsedSec, pitch: null });
        }
      };

      source.connect(pitchNode);

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
        setAudioUrl(URL.createObjectURL(blob));
      };

      recorder.start();
      setIsRecording(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Microphone access denied.");
    }
  };

  const stopSession = () => {
    mediaRecorderRef.current?.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    audioCtxRef.current?.close();
    setIsRecording(false);
    setActivePitch(null);
  };

  // Smoothly sync pitch display with <audio> playback time using requestAnimationFrame
  const syncPlaybackPitch = () => {
    const audioEl = audioElRef.current;
    if (!audioEl || audioEl.paused || audioEl.ended) return;

    const currentTime = audioEl.currentTime;
    const history = pitchHistoryRef.current;

    // Find the closest recorded pitch sample at or before currentTime
    let matched: PitchData | null = null;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].time <= currentTime) {
        matched = history[i].pitch;
        break;
      }
    }

    setActivePitch(matched);
    rafRef.current = requestAnimationFrame(syncPlaybackPitch);
  };

  const handlePlay = () => {
    setIsPlaying(true);
    rafRef.current = requestAnimationFrame(syncPlaybackPitch);
  };

  const handlePauseOrEnd = () => {
    setIsPlaying(false);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setActivePitch(null);
  };

  const handleSeeked = () => {
    const audioEl = audioElRef.current;
    if (!audioEl) return;
    const history = pitchHistoryRef.current;
    let matched: PitchData | null = null;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].time <= audioEl.currentTime) {
        matched = history[i].pitch;
        break;
      }
    }
    setActivePitch(matched);
  };

  return (
    <main style={{ maxWidth: 480, margin: "4rem auto", fontFamily: "sans-serif", textAlign: "center" }}>
      <h1>Live Pitch Detector & Recorder</h1>

      <div
        style={{
          margin: "2rem 0",
          padding: "2rem",
          border: "1px solid #ccc",
          borderRadius: 12,
          minHeight: 155,
        }}
      >
        <div style={{ fontSize: "0.85rem", color: "#666", marginBottom: "0.5rem", textTransform: "uppercase" }}>
          {isRecording ? "Live Input" : isPlaying ? "Playback Pitch" : "Ready"}
        </div>

        {activePitch ? (
          <>
            <div style={{ fontSize: "3.5rem", fontWeight: "bold" }}>{activePitch.note}</div>
            <div style={{ fontSize: "1.25rem", color: "#555" }}>
              {activePitch.hz} Hz ({activePitch.cents >= 0 ? `+${activePitch.cents}` : activePitch.cents} cents)
            </div>
          </>
        ) : (
          <div style={{ color: "#888", paddingTop: "1.5rem" }}>
            {isRecording
              ? "Listening... sing or play a note"
              : isPlaying
              ? "No pitch detected at this timestamp"
              : "Click Start to begin"}
          </div>
        )}
      </div>

      {!isRecording ? (
        <button
          onClick={startSession}
          style={{ padding: "0.75rem 1.5rem", fontSize: "1rem", cursor: "pointer" }}
        >
          Start Recording & Pitch Detection
        </button>
      ) : (
        <button
          onClick={stopSession}
          style={{
            padding: "0.75rem 1.5rem",
            fontSize: "1rem",
            backgroundColor: "#d93025",
            color: "#fff",
            border: "none",
            borderRadius: 6,
            cursor: "pointer",
          }}
        >
          Stop
        </button>
      )}

      {error && <p style={{ color: "red", marginTop: "1rem" }}>{error}</p>}

      {audioUrl && (
        <div style={{ marginTop: "2rem" }}>
          <h3>Recorded Take</h3>
          <audio
            ref={audioElRef}
            controls
            src={audioUrl}
            onPlay={handlePlay}
            onPause={handlePauseOrEnd}
            onEnded={handlePauseOrEnd}
            onSeeked={handleSeeked}
            style={{ width: "100%" }}
          />
          <div style={{ marginTop: "0.5rem" }}>
            <a href={audioUrl} download="pitch-recording.webm">
              Download Audio
            </a>
          </div>
        </div>
      )}
    </main>
  );
}
