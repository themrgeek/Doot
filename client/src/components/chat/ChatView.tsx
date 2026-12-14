import {
  useState,
  useRef,
  useEffect,
  type FormEvent,
  type ChangeEvent,
} from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Send,
  Paperclip,
  Lock,
  Wifi,
  WifiOff,
  Users,
  X,
  Download,
  Trash2,
  MoreVertical,
  Phone,
  Video,
} from "lucide-react";
import { type ChatMessage, useChatStore, useUIStore } from "../../store";
import { maxFile } from "../../services/channel";
import webrtcService from "../../services/webrtc";

export default function ChatView() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const mode = params.get("mode");
  const calling = mode === "call" || mode === "conference";
  const [video, setVideo] = useState(true);
  const [targetAvatar, setTargetAvatar] = useState("");
  const [secretCode, setSecretCode] = useState("");
  const [message, setMessage] = useState("");
  const [showMenu, setShowMenu] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const typingTimeoutRef = useRef<number>();

  const {
    connected,
    currentSession,
    messages,
    typing,
    pending,
    clearMessages,
  } = useChatStore();
  const { showToast } = useUIStore();

  // A remote hang-up also clears drafts before another session starts.
  useEffect(() => {
    if (!currentSession) {
      setMessage("");
      setShowMenu(false);
    }
  }, [currentSession]);
  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(
    () => () => {
      clearTimeout(typingTimeoutRef.current);
      webrtcService.typing(false);
    },
    [],
  );
  const handleRequestSession = (e: FormEvent) => {
    e.preventDefault();
    if (calling)
      webrtcService.initiateCall(
        targetAvatar,
        video ? "video" : "audio",
        mode === "conference",
      );
    else {
      webrtcService.requestSession(targetAvatar, secretCode);
      setSecretCode("");
    }
  };
  const handleSendMessage = (e: FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;

    webrtcService.sendMessage(message.trim());
    setMessage("");
    webrtcService.typing(false);
  };

  const handleTyping = (e: ChangeEvent<HTMLInputElement>) => {
    setMessage(e.target.value);

    // Handle typing indicator
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    webrtcService.typing(true);

    typingTimeoutRef.current = window.setTimeout(() => {
      webrtcService.typing(false);
    }, 1000);
  };

  const handleFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > maxFile) {
        showToast("File size must be less than 10MB", "error");
        return;
      }
      webrtcService.sendFile(file);
    }
    e.target.value = "";
  };

  const handleEndSession = () => {
    webrtcService.endSession();
    setMessage("");
    setShowMenu(false);
    showToast("Session ended", "info");
  };

  const handleClearHistory = () => {
    clearMessages();
    setShowMenu(false);
    showToast("Chat history cleared", "info");
  };

  const handleBack = () => {
    if (currentSession || pending) {
      handleEndSession();
    }
    navigate("/app");
  };

  return (
    <div className="h-screen h-[100dvh] flex flex-col bg-cyber-dark">
      {/* Header */}
      <header className="flex-shrink-0 bg-cyber-darker border-b border-primary-900 px-2 sm:px-4 py-2 sm:py-3 safe-top">
        <div className="flex items-center justify-between gap-1 sm:gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              aria-label="Back"
              onClick={handleBack}
              className="p-1.5 sm:p-2 hover:bg-primary-900/30 rounded-lg transition-colors flex-shrink-0"
            >
              <ArrowLeft className="w-5 h-5 text-primary-600" />
            </button>

            {currentSession ? (
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="status-online flex-shrink-0"></span>
                  <span className="font-semibold text-primary-500 text-sm sm:text-base truncate">
                    {currentSession.peerAvatar}
                  </span>
                </div>
                <div className="flex items-center gap-1 text-xs text-primary-700">
                  <Lock className="w-3 h-3 flex-shrink-0" />
                  <span className="hidden xs:inline">End-to-End </span>Encrypted
                </div>
              </div>
            ) : (
              <span className="font-semibold text-primary-500 text-sm sm:text-base">
                New Session
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
            {/* Call Buttons - only show when in active session */}
            {currentSession && (
              <>
                <button
                  onClick={() =>
                    webrtcService.initiateCall(
                      currentSession.peerAvatar,
                      "audio",
                    )
                  }
                  className="p-1.5 sm:p-2 hover:bg-primary-900/30 rounded-lg transition-colors"
                  title="Audio Call"
                >
                  <Phone className="w-4 h-4 sm:w-5 sm:h-5 text-primary-600" />
                </button>
                <button
                  onClick={() =>
                    webrtcService.initiateCall(
                      currentSession.peerAvatar,
                      "video",
                    )
                  }
                  className="p-1.5 sm:p-2 hover:bg-primary-900/30 rounded-lg transition-colors"
                  title="Video Call"
                >
                  <Video className="w-4 h-4 sm:w-5 sm:h-5 text-primary-600" />
                </button>
              </>
            )}

            {/* Connection Status */}
            {connected ? (
              <Wifi className="w-4 h-4 text-green-500 flex-shrink-0" />
            ) : (
              <WifiOff className="w-4 h-4 text-red-500 flex-shrink-0" />
            )}

            {/* Menu */}
            {currentSession && (
              <div className="relative">
                <button
                  aria-label="Session options"
                  onClick={() => setShowMenu(!showMenu)}
                  className="p-1.5 sm:p-2 hover:bg-primary-900/30 rounded-lg transition-colors"
                >
                  <MoreVertical className="w-5 h-5 text-primary-600" />
                </button>

                {showMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setShowMenu(false)}
                    />
                    <div className="absolute right-0 top-full mt-2 w-44 sm:w-48 bg-cyber-darker border border-primary-900 rounded-lg shadow-xl z-20 overflow-hidden">
                      <button
                        onClick={handleClearHistory}
                        className="w-full flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 sm:py-3 text-sm text-primary-600 hover:bg-primary-900/30 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                        Clear History
                      </button>
                      <button
                        onClick={handleEndSession}
                        className="w-full flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 sm:py-3 text-sm text-red-500 hover:bg-red-900/30 transition-colors"
                      >
                        <X className="w-4 h-4" />
                        End Session
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Session Setup */}
      {!currentSession && (
        <div className="flex-1 flex items-center justify-center px-3 py-4 sm:p-4">
          <div className="cyber-card w-full max-w-md animate-fade-in">
            <div className="flex items-center gap-2 sm:gap-3 mb-4 sm:mb-6">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-primary-900/30 flex items-center justify-center flex-shrink-0">
                <Users className="w-5 h-5 text-primary-500" />
              </div>
              <div className="min-w-0">
                <h2 className="font-semibold text-primary-500 text-sm sm:text-base">
                  {calling
                    ? mode === "call"
                      ? "Start a call"
                      : "Start a conference"
                    : "Establish Secure Session"}
                </h2>
                <p className="text-xs text-primary-700">
                  {mode === "conference"
                    ? "Call one person, then add more participants."
                    : "Connect with another Doot user"}
                </p>
              </div>
            </div>

            {pending ? (
              <div className="space-y-4">
                <p>Waiting for {pending}…</p>
                <button
                  className="terminal-btn-secondary"
                  onClick={handleEndSession}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <form onSubmit={handleRequestSession} className="space-y-4">
                <div>
                  <label className="block text-sm text-primary-600 mb-2">
                    Friend’s username
                  </label>
                  <input
                    type="text"
                    value={targetAvatar}
                    onChange={(e) => setTargetAvatar(e.target.value)}
                    className="terminal-input"
                    aria-label="Friend’s username"
                    required
                    placeholder="Enter username"
                  />
                </div>

                {calling ? (
                  <label className="flex gap-3">
                    <input
                      type="checkbox"
                      checked={video}
                      onChange={(e) => setVideo(e.target.checked)}
                    />
                    Video call
                  </label>
                ) : (
                  <label className="block text-sm text-primary-600">
                    Secret Code
                    <input
                      className="terminal-input mt-2"
                      type="password"
                      required
                      minLength={12}
                      maxLength={128}
                      autoComplete="off"
                      placeholder="Shared code (12+ characters)"
                      value={secretCode}
                      onChange={(e) => setSecretCode(e.target.value)}
                    />
                    <span className="text-xs">
                      Agree on a long, random code privately. Never use your
                      password or recovery key.
                    </span>
                  </label>
                )}
                <button
                  type="submit"
                  disabled={!connected}
                  className="terminal-btn flex items-center justify-center gap-2"
                >
                  <Lock className="w-5 h-5" />
                  {calling ? "Start call" : "Connect Securely"}
                </button>
              </form>
            )}

            {!connected && (
              <p className="text-xs text-red-500 text-center mt-4">
                Waiting for server connection...
              </p>
            )}
          </div>
        </div>
      )}

      {/* Chat Area */}
      {currentSession && (
        <>
          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-2 py-3 sm:p-4 space-y-3 scrollbar-hide">
            {messages.length === 0 && (
              <div className="text-center text-primary-700 py-8">
                <Lock className="w-8 h-8 mx-auto mb-3 opacity-50" />
                <p className="text-sm">Session established</p>
                <p className="text-xs mt-1">
                  Messages are end-to-end encrypted
                </p>
              </div>
            )}

            {messages.map((msg, index) => (
              <MessageBubble
                key={msg.messageId || index}
                message={msg}
                isOwn={msg.isSent}
              />
            ))}

            {/* Typing Indicator */}
            {typing && (
              <div className="flex items-center gap-2 text-primary-700">
                <div className="flex gap-1">
                  <span className="w-2 h-2 bg-primary-600 rounded-full animate-bounce" />
                  <span className="w-2 h-2 bg-primary-600 rounded-full animate-bounce [animation-delay:0.1s]" />
                  <span className="w-2 h-2 bg-primary-600 rounded-full animate-bounce [animation-delay:0.2s]" />
                </div>
                <span className="text-xs">typing...</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input Area */}
          <div className="flex-shrink-0 bg-cyber-darker border-t border-primary-900 p-2 sm:p-3 safe-bottom">
            <form
              onSubmit={handleSendMessage}
              className="flex items-center gap-1.5 sm:gap-2"
            >
              <button
                type="button"
                aria-label="Attach file"
                onClick={() => fileInputRef.current?.click()}
                className="p-2 sm:p-3 hover:bg-primary-900/30 rounded-lg transition-colors flex-shrink-0"
              >
                <Paperclip className="w-5 h-5 text-primary-600" />
              </button>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileSelect}
                className="hidden"
              />

              <input
                type="text"
                value={message}
                onChange={handleTyping}
                maxLength={4000}
                placeholder="Type a message..."
                className="flex-1 min-w-0 terminal-input py-2.5 sm:py-3"
              />

              <button
                type="submit"
                aria-label="Send"
                disabled={!message.trim()}
                className="p-2 sm:p-3 bg-primary-500 hover:bg-primary-400 disabled:bg-primary-900 disabled:text-primary-700 rounded-lg transition-colors flex-shrink-0"
              >
                <Send className="w-5 h-5 text-cyber-dark disabled:text-primary-700" />
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}

function MessageBubble({
  message,
  isOwn,
}: {
  message: ChatMessage;
  isOwn: boolean;
}) {
  const formatTime = (timestamp: number) => {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const downloadFile = () => {
    if (message.file) {
      const blob = message.file;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = message.fileName ?? "download";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div className={`flex ${isOwn ? "justify-end" : "justify-start"}`}>
      <div className={isOwn ? "message-sent" : "message-received"}>
        <div className="px-4 py-2">
          {!isOwn && (
            <p className="text-xs text-primary-600 font-semibold mb-1">
              {message.from}
            </p>
          )}

          {message.file ? (
            <div className="flex items-center gap-2">
              <Paperclip className="w-4 h-4 text-primary-600" />
              <span className="text-sm">{message.fileName}</span>
              {message.file && (
                <button
                  aria-label="Download file"
                  onClick={downloadFile}
                  className="p-1 hover:bg-primary-900/50 rounded transition-colors"
                >
                  <Download className="w-4 h-4 text-primary-500" />
                </button>
              )}
            </div>
          ) : (
            <p className="text-sm break-words">{message.message}</p>
          )}

          <div className="flex items-center justify-end gap-1 mt-1">
            <span className="text-xs text-primary-700">
              {formatTime(message.timestamp)}
            </span>
            {isOwn && (
              <span className="text-xs text-primary-600">
                {message.status === "read" ? "✓✓" : "✓"}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
