import { AppSettings } from "../../types";
import { cleanTextForSpeech } from "./elevenlabs";

export interface BrowserVoice {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

class BrowserTtsService {
  private activeMessageId: string | null = null;
  private isSpeechPlaying = false;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private listeners: Set<(playing: boolean, activeId: string | null) => void> = new Set();

  constructor() {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      // Chrome/Safari sometimes bug out and keep speaking/getting stuck, resetting on init
      window.speechSynthesis.cancel();
    }
  }

  addListener(listener: (playing: boolean, activeId: string | null) => void) {
    this.listeners.add(listener);
  }

  removeListener(listener: (playing: boolean, activeId: string | null) => void) {
    this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((listener) => listener(this.isSpeechPlaying, this.activeMessageId));
  }

  isPlaying(messageId?: string): boolean {
    if (messageId) {
      return this.isSpeechPlaying && this.activeMessageId === messageId;
    }
    return this.isSpeechPlaying;
  }

  getActiveId(): string | null {
    return this.activeMessageId;
  }

  stop() {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    this.isSpeechPlaying = false;
    this.activeMessageId = null;
    this.currentUtterance = null;
    this.notify();
  }

  getVoices(): BrowserVoice[] {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      return [];
    }
    // Convert SpeechSynthesisVoice to simple interface to avoid serialization issues
    return window.speechSynthesis.getVoices().map(v => ({
      voiceURI: v.voiceURI,
      name: v.name,
      lang: v.lang,
      localService: v.localService,
      default: v.default
    }));
  }

  async speak(text: string, messageId: string, settings: any): Promise<void> {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      throw new Error("Trình duyệt của bạn không hỗ trợ công nghệ đọc văn bản (Web Speech API).");
    }

    // If we're already playing the exact message, clicking is a toggle to STOP
    if (this.isSpeechPlaying && this.activeMessageId === messageId) {
      this.stop();
      return;
    }

    // Stop current playback
    this.stop();

    const textToSpeak = cleanTextForSpeech(text);
    if (!textToSpeak) {
      throw new Error("Không tìm thấy văn bản để đọc.");
    }

    try {
      this.activeMessageId = messageId;
      this.isSpeechPlaying = true;
      this.notify();

      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      this.currentUtterance = utterance;

      // Vol: settings.soundVolume (0-100) -> scale to (0-1)
      const appVolume = typeof settings.soundVolume === "number" ? settings.soundVolume / 100 : 0.8;
      utterance.volume = appVolume;

      // Custom browser TTS rate / pitch settings
      utterance.rate = typeof settings.browserTtsRate === "number" ? settings.browserTtsRate : 1.0;
      utterance.pitch = typeof settings.browserTtsPitch === "number" ? settings.browserTtsPitch : 1.0;

      // Select specific voice if configured
      if (settings.browserTtsVoice) {
        const voices = window.speechSynthesis.getVoices();
        const selectedVoice = voices.find(v => v.voiceURI === settings.browserTtsVoice || v.name === settings.browserTtsVoice);
        if (selectedVoice) {
          utterance.voice = selectedVoice;
        }
      } else {
        // Default: Prefer a Vietnamese voice if the text appears to be Vietnamese or matching settings language preference
        const voices = window.speechSynthesis.getVoices();
        const viVoice = voices.find(v => v.lang.startsWith("vi"));
        if (viVoice) {
          utterance.voice = viVoice;
        }
      }

      utterance.onstart = () => {
        this.isSpeechPlaying = true;
        this.notify();
      };

      utterance.onend = () => {
        // Ensure we are indeed stopping current message (and haven't started a new one)
        if (this.activeMessageId === messageId) {
          this.stop();
        }
      };

      utterance.onerror = (e) => {
        console.error("SpeechSynthesisUtterance error:", e);
        if (this.activeMessageId === messageId) {
          this.stop();
        }
      };

      window.speechSynthesis.speak(utterance);
    } catch (e: any) {
      this.stop();
      console.error("Browser TTS playback failed:", e);
      throw e;
    }
  }
}

export const browserTtsService = new BrowserTtsService();
