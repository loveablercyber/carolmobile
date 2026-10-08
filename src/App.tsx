import { useEffect, useState } from "react";
import { Download, Share, WifiOff, X } from "lucide-react";
import { Navigate, Route, Routes } from "react-router-dom";
import { IntroPage, AuthPage } from "./pages/Auth";
import { ClientArea } from "./pages/client/ClientArea";
import { ProfessionalArea } from "./pages/professional/ProfessionalArea";
import { AdminArea } from "./pages/admin/AdminArea";
import { Logo } from "./components/ui";
import { useAuth } from "./context/AuthContext";

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};

function InstallPrompt() {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [hidden, setHidden] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    if (standalone || sessionStorage.getItem("carol-agenda-pwa-dismissed"))
      return;
    const timer = window.setTimeout(() => setHidden(false), 1500);
    const handler = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallEvent);
      setHidden(false);
    };
    const installed = () => setHidden(true);
    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  const install = async () => {
    if (!event) {
      setShowHelp(true);
      return;
    }
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === "accepted") setHidden(true);
    setEvent(null);
  };
  const dismiss = () => {
    sessionStorage.setItem("carol-agenda-pwa-dismissed", "1");
    setHidden(true);
  };
  return (
    <>
      {!hidden && (
        <div className="fixed bottom-24 left-1/2 z-[60] flex w-[calc(100%-24px)] max-w-lg -translate-x-1/2 items-center gap-3 rounded-[22px] border border-white/10 bg-ink p-3 text-white shadow-2xl lg:bottom-6">
          <Logo compact light />
          <div className="min-w-0 flex-1">
            <b className="block text-xs">Instale a Agenda Carol Sol</b>
            <span className="block text-[9px] leading-4 text-white/55">
              Acesso rápido, lembretes e experiência em tela cheia.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void install()}
            className="rounded-xl bg-champagne px-3 py-2 text-[10px] font-bold"
          >
            <Download size={14} className="mr-1 inline" />
            Instalar
          </button>
          <button
            type="button"
            aria-label="Fechar convite de instalação"
            onClick={dismiss}
            className="text-white/40"
          >
            <X size={15} />
          </button>
        </div>
      )}
      {showHelp && (
        <div
          className="fixed inset-0 z-[120] grid place-items-end bg-black/55 p-4 sm:place-items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="agenda-install-title"
        >
          <div className="relative w-full max-w-md rounded-[26px] bg-cream p-7 shadow-2xl">
            <button
              type="button"
              aria-label="Fechar instruções"
              onClick={() => setShowHelp(false)}
              className="absolute right-5 top-5 text-stone-500"
            >
              <X size={18} />
            </button>
            <Share className="text-champagne" />
            <h2
              id="agenda-install-title"
              className="mt-4 font-display text-3xl font-semibold"
            >
              Adicione à tela inicial
            </h2>
            <div className="muted mt-4 space-y-3 text-sm leading-6">
              <p>
                <b className="text-ink">No iPhone ou iPad:</b> toque em
                Compartilhar e depois em “Adicionar à Tela de Início”.
              </p>
              <p>
                <b className="text-ink">No Android ou computador:</b> abra o
                menu do navegador e escolha “Instalar app” ou “Adicionar à tela
                inicial”.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function ConnectionBanner() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true),
      off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online ? null : (
    <div className="fixed inset-x-0 top-0 z-[110] flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-[11px] font-bold text-amber-900">
      <WifiOff size={14} />
      Você está offline. Consultas salvas continuam disponíveis.
    </div>
  );
}

export default function App() {
  return (
    <>
      <ConnectionBanner />
      <Routes>
        <Route path="/" element={<IntroPage />} />
        <Route path="/entrar" element={<AuthPage />} />
        <Route path="/cadastro" element={<AuthPage />} />
        <Route path="/recuperar" element={<AuthPage />} />
        <Route path="/redefinir" element={<AuthPage />} />
        <Route
          path="/cliente/*"
          element={
            <Protected role="client">
              <ClientArea />
            </Protected>
          }
        />
        <Route
          path="/profissional/*"
          element={
            <Protected role="professional">
              <ProfessionalArea />
            </Protected>
          }
        />
        <Route
          path="/admin/*"
          element={
            <Protected role="admin">
              <AdminArea />
            </Protected>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <InstallPrompt />
    </>
  );
}

function Protected({
  role,
  children,
}: {
  role: "client" | "professional" | "admin";
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  if (loading)
    return (
      <div className="fixed inset-0 grid place-items-center bg-cream">
        <Logo />
      </div>
    );
  if (!user) return <Navigate to="/entrar" replace />;
  if (user.role !== role) {
    const destination =
      user.role === "client"
        ? "/cliente/inicio"
        : user.role === "professional"
          ? "/profissional/dashboard"
          : "/admin/dashboard";
    return <Navigate to={destination} replace />;
  }
  return children;
}
