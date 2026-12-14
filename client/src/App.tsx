import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
} from "react-router-dom";
import { useState, useEffect, lazy, Suspense } from "react";
import { useAuthStore, useUIStore, useChatStore } from "./store";
import { account } from "./services/api";
import rtc from "./services/webrtc";
import Toast from "./components/ui/Toast";
import LoadingScreen from "./components/ui/LoadingScreen";
import TermsModal from "./components/TermsModal";
import AuthView from "./components/auth/AuthView";
import MainView from "./components/main/MainView";

const ChatView = lazy(() => import("./components/chat/ChatView"));
const IncomingCallModal = lazy(() =>
  import("./components/CallView").then((m) => ({
    default: m.IncomingCallModal,
  })),
);
const ActiveCallView = lazy(() =>
  import("./components/CallView").then((m) => ({ default: m.ActiveCallView })),
);

function Screens() {
  const { username, termsAccepted } = useAuthStore();
  const { toast } = useUIStore();
  const { incomingCall, activeCall, currentSession, pending } = useChatStore();
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let current = true;
    account()
      .then((result) => {
        if (current) useAuthStore.setState({ username: result.username });
      })
      .catch(() => {
        if (current)
          useUIStore.getState().showToast("Could not check session.", "error");
      })
      .finally(() => {
        if (current) setReady(true);
      });
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    if (username && termsAccepted) return rtc.listen(username);
  }, [username, termsAccepted]);
  useEffect(() => {
    if (currentSession || pending) navigate("/chat", { replace: true });
  }, [currentSession, pending, navigate]);
  if (!termsAccepted) return <TermsModal />;
  if (!ready) return <LoadingScreen />;
  return (
    <Suspense fallback={<LoadingScreen />}>
      <div className="min-h-screen min-h-[100dvh] flex flex-col bg-cyber-dark">
        <Routes>
          <Route
            path="/"
            element={username ? <Navigate to="/app" replace /> : <AuthView />}
          />
          <Route
            path="/app"
            element={username ? <MainView /> : <Navigate to="/" replace />}
          />
          <Route
            path="/chat"
            element={username ? <ChatView /> : <Navigate to="/" replace />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        {activeCall && <ActiveCallView />}
        {incomingCall && <IncomingCallModal />}
        {toast && <Toast {...toast} />}
      </div>
    </Suspense>
  );
}
export default function App() {
  return (
    <BrowserRouter>
      <Screens />
    </BrowserRouter>
  );
}
