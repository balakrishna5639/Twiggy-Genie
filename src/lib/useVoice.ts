"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}

export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/\*\*/g, "")
    .replace(/[`#]/g, "")
    .replace(/\[?ID:\s*[DR]\d{3,4}\]?/gi, "")
    .replace(/\b[DR]\d{3,4}\b/g, "")
    .replace(/₹\s*(\d+)/g, "$1 rupees")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Browser Web Speech API hook for speech-in (SpeechRecognition, en-IN)
 * and speech-out (speechSynthesis). Zero external API keys or backend cost.
 */
export function useVoice(options: { onTranscript: (text: string) => void }) {
  const [sttSupported, setSttSupported] = useState(false);
  const [ttsSupported, setTtsSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onTranscriptRef = useRef(options.onTranscript);

  useEffect(() => {
    onTranscriptRef.current = options.onTranscript;
  }, [options.onTranscript]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setSttSupported(Boolean(window.SpeechRecognition || window.webkitSpeechRecognition));
    setTtsSupported("speechSynthesis" in window);
    return () => {
      recognitionRef.current?.stop();
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop();
    setListening(false);
  }, []);

  const toggleListening = useCallback(() => {
    setVoiceError(null);
    if (listening) {
      stopListening();
      return;
    }
    const Ctor =
      typeof window !== "undefined"
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : undefined;
    if (!Ctor) {
      setVoiceError("Voice input is not supported in this browser. Try Chrome or Edge.");
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = "en-IN";
      recognition.interimResults = true;
      recognition.continuous = false;

      recognition.onresult = (event) => {
        let combined = "";
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i][0]?.transcript ?? "";
        }
        if (combined.trim()) {
          onTranscriptRef.current(combined.trim());
        }
      };

      recognition.onerror = (event) => {
        if (event.error !== "aborted" && event.error !== "no-speech") {
          setVoiceError(`Microphone error: ${event.error}`);
        }
        setListening(false);
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setVoiceError("Could not start microphone capture.");
    }
  }, [listening, stopListening]);

  const speak = useCallback(
    (text: string) => {
      if (!voiceReplyEnabled || !ttsSupported || typeof window === "undefined") return;
      const cleaned = cleanTextForSpeech(text);
      if (!cleaned) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleaned);
      utterance.lang = "en-IN";
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
    },
    [voiceReplyEnabled, ttsSupported]
  );

  const toggleVoiceReply = useCallback(() => {
    setVoiceReplyEnabled((prev) => {
      const next = !prev;
      if (!next && typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      return next;
    });
  }, []);

  return {
    sttSupported,
    ttsSupported,
    listening,
    voiceReplyEnabled,
    voiceError,
    toggleListening,
    stopListening,
    toggleVoiceReply,
    speak,
  };
}
