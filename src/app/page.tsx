"use client";

import { useRef, useState } from "react";

const NOTE_STRINGS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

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
  const [pitch, setPitch] = useState<{ hz: number; note: string; cents: number } | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);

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

      // 1. Live Pitch Detection Setup
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;

      await audioCtx.audioWorklet.addModule(`${basePath}/pitch-processor.js`);
      const source = audioCtx.createMediaStreamSource(stream);
      const pitchNode = new AudioWorkletNode(audioCtx, "pitch-processor");

      pitchNode.port.onmessage = (event) => {
        const { hz } = event.data;
        if (hz > 50 && hz < 2000) {
          const { note, cents } = frequencyToNote(hz);
          setPitch({ hz: Math.round(hz * 10) / 10, note, cents });
        } else {
          setPitch(null);
        }
      };

      // Connect source -> worklet (do NOT connect to audioCtx.destination to avoid feedback)
      source.connect(pitchNode);

      // 2. Simultaneous Audio Recording Setup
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
    setPitch(null);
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
          minHeight: 140,
        }}
      >
        {pitch ? (
          <>
            <div style={{ fontSize: "3.5rem", fontWeight: "bold" }}>{pitch.note}</div>
            <div style={{ fontSize: "1.25rem", color: "#555" }}>
              {pitch.hz} Hz ({pitch.cents >= 0 ? `+${pitch.cents}` : pitch.cents} cents)
            </div>
          </>
        ) : (
          <div style={{ color: "#888", paddingTop: "1.5rem" }}>
            {isRecording ? "Listening... sing or play a note" : "Click Start to begin"}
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
          <audio controls src={audioUrl} style={{ width: "100%" }} />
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