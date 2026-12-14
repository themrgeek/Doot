import { create } from "zustand";
import type { Mode } from "../../../shared/protocol";

interface Auth {
  username: string | null;
  termsAccepted: boolean;
  acceptTerms: () => void;
}
export const useAuthStore = create<Auth>((set) => ({
  username: null,
  termsAccepted: localStorage.getItem("doot-terms") === "accepted",
  acceptTerms: () => {
    localStorage.setItem("doot-terms", "accepted");
    set({ termsAccepted: true });
  },
}));

export interface ToastData {
  message: string;
  type: "info" | "error" | "success";
}
let timeout: number;
export const useUIStore = create<{
  toast: ToastData | null;
  showToast: (message: string, type?: ToastData["type"]) => void;
  hideToast: () => void;
}>((set) => ({
  toast: null,
  showToast: (message, type = "info") => {
    set({ toast: { message, type } });
    clearTimeout(timeout);
    timeout = window.setTimeout(() => set({ toast: null }), 4000);
  },
  hideToast: () => set({ toast: null }),
}));
export const notify = (message: string, type: ToastData["type"] = "error") =>
  useUIStore.getState().showToast(message, type);

export interface ChatMessage {
  messageId: string;
  message?: string;
  file?: Blob;
  fileName?: string;
  timestamp: number;
  from: string;
  isSent: boolean;
  status?: "read";
}
export interface Invitation {
  id: string;
  callerAvatar: string;
  callType: Mode;
  isConference: boolean;
}
interface Chat {
  connected: boolean;
  currentSession: { peerAvatar: string } | null;
  pending: string | null;
  messages: ChatMessage[];
  typing: boolean;
  clearMessages: () => void;
  incomingCall: Invitation | null;
  activeCall: { targetAvatar: string; callType: Mode; host: boolean } | null;
  callStatus: "calling" | "connecting" | "connected" | null;
  localStream: MediaStream | null;
  remoteStreams: Record<string, MediaStream>;
  callParticipants: string[];
}
export const useChatStore = create<Chat>((set) => ({
  connected: false,
  currentSession: null,
  pending: null,
  messages: [],
  typing: false,
  clearMessages: () => set({ messages: [] }),
  incomingCall: null,
  activeCall: null,
  callStatus: null,
  localStream: null,
  remoteStreams: {},
  callParticipants: [],
}));
export const update = useChatStore.setState;
export const state = useChatStore.getState;
export function append(message: ChatMessage) {
  // Bound the in-memory history by both count and attachment size.
  update((s) => {
    const messages = [...s.messages.slice(-199), message];
    let bytes = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
      bytes += messages[i]?.file?.size ?? 0;
      if (bytes > 32 * 1024 * 1024) return { messages: messages.slice(i + 1) };
    }
    return { messages };
  });
}
