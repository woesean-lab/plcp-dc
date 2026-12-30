import { Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { lazy, Suspense, useEffect, useLayoutEffect, useState } from "react";
import { Bot, Boxes, ListChecks, LoaderCircle, LogOut, Plus, RadioTower, Settings2, ShieldCheck, Sparkles, WandSparkles } from "lucide-react";
import toast, { Toaster } from "react-hot-toast";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import BrandPage from "./pages/BrandPage";
import LandingPage from "./pages/LandingPage";
import OrderPage from "./pages/OrderPage";
import PublicOrderPage from "./pages/PublicOrderPage";
import HumanizerPage from "./pages/HumanizerPage";
import ReactionsPage from "./pages/ReactionsPage";
import { normalizeAdminTab } from "./lib/navigation";
import { getAdminProfile, refreshSession, signOut } from "./lib/session-auth";
import { formatBotServerCount, getCommunityBotPool, getCommunityConfig } from "./lib/community";
import { checkDcordConnection, getAdminConfig } from "./lib/integration";
import { Button } from "./components/ui/button";
import { ProfileAvatarButton, ProfileDialog } from "./components/ProfileDialog";
import { BotSyncNotifications } from "./components/BotSyncNotifications";
import { SolarixProvider, SolarixStockButton } from "./components/SolarixWorkspace";

const UiKitPage = lazy(() => import("./pages/UiKitPage"));

function ScrollToRouteTop() {
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [pathname]);

  return null;
}

function ProtectedShell({ onSignedOut }: { onSignedOut: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [dcordConfigured, setDcordConfigured] = useState(false);
  const [checkingDcord, setCheckingDcord] = useState(false);
  const [checkingMembersBot, setCheckingMembersBot] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileUsername, setProfileUsername] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try { await signOut(); onSignedOut(); navigate("/console", { replace: true }); }
    catch { toast.error("Could not sign out. Try again."); }
    finally { setSigningOut(false); }
  }

  useEffect(() => {
    let active = true;
    const loadHeaderOperations = async () => {
      const [adminResult, profile] = await Promise.all([getAdminConfig().catch(() => null), getAdminProfile().catch(() => null)]);
      if (!active) return;
      if (adminResult) setDcordConfigured(adminResult.dcordConfigured);
      if (profile) setProfileUsername(profile.username);
    };
    void loadHeaderOperations();
    return () => {
      active = false;
    };
  }, []);

  async function handleHeaderDcordCheck() {
    try {
      setCheckingDcord(true);
      const result = await checkDcordConnection();
      if (!result.connected) throw new Error(result.message || "Dcord account is disabled.");
      toast.success(result.message || "Dcord connection is healthy.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Dcord connection check failed.");
    } finally {
      setCheckingDcord(false);
    }
  }

  async function handleHeaderMembersBotCheck() {
    if (checkingMembersBot) return;
    try {
      setCheckingMembersBot(true);
      const [defaultResult, poolResult] = await Promise.allSettled([getCommunityConfig(), getCommunityBotPool()]);
      if (defaultResult.status === "rejected" && poolResult.status === "rejected") throw new Error("Members bot check failed. Try again.");
      const config = defaultResult.status === "fulfilled" ? defaultResult.value : null;
      const bots = [
        ...(config ? [{ clientId: config.clientId || "default", name: config.botName || "Default bot", details: config.configured ? formatBotServerCount(config) : "Not configured", available: config.configured && config.activeGuildCount != null }] : []),
        ...(poolResult.status === "fulfilled" ? poolResult.value.bots.filter(bot => bot.clientId !== config?.clientId).map(bot => ({ clientId: bot.clientId, name: bot.name, details: formatBotServerCount(bot), available: bot.activeGuildCount != null })) : [])
      ];
      for (const bot of bots) {
        const options = { id: `members-bot-check-${bot.clientId}` };
        if (bot.available) toast.success(`${bot.name} is active in ${bot.details}.`, options);
        else toast.error(`${bot.name}: ${bot.details}.`, options);
      }
      if (defaultResult.status === "rejected") toast.error("Default bot information unavailable.", { id: "members-bot-check-default" });
      if (poolResult.status === "rejected") toast.error("Pool bot information unavailable.", { id: "members-bot-check-pool" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Members bot check failed.", { id: "members-bot-check" });
    } finally {
      setCheckingMembersBot(false);
    }
  }

  const search = new URLSearchParams(location.search);
  const tab = normalizeAdminTab(search.get("tab"));
  const isOrders = location.pathname.startsWith("/orders");
  const isHumanizer = location.pathname.startsWith("/humanizer");
  const isReactions = location.pathname.startsWith("/reactions");
  const isManage = location.pathname.startsWith("/console");

  return (
    <div className="app-shell min-h-screen text-[var(--app-text)]">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <div className="app-ambient app-ambient-one" aria-hidden="true" />
      <div className="app-ambient app-ambient-two" aria-hidden="true" />

      <div className="app-frame mx-auto flex min-h-screen w-full max-w-[1520px] flex-col gap-6 px-3 py-3 sm:px-5 sm:py-5 lg:px-8">
        <header className="app-header sticky top-3 z-30">
          <div className="app-header-inner">
            <button className="app-brand" type="button" onClick={() => navigate("/console?tab=create")} aria-label="Pulcip Discord Console home">
              <span className="brand-mark" aria-hidden="true">
                <span className="brand-letter">P</span>
              </span>
              <span className="min-w-0 text-left">
                <span className="brand-eyebrow">Pulcip</span>
                <span className="brand-title">Discord Console</span>
              </span>
            </button>

            <div className="app-nav-cluster">
              <nav className="app-nav" aria-label="Primary navigation">
                <Link
                  to="/console?tab=create"
                  aria-label="Create order"
                  title="Create order"
                  className={`app-nav-button ${isManage && tab === "create" ? "is-active" : ""}`}
                  aria-current={isManage && tab === "create" ? "page" : undefined}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Create</span>
                </Link>
                <Link
                  to="/console?tab=manage"
                  aria-label="Orders"
                  title="Orders"
                  className={`app-nav-button ${(isManage && tab === "manage") || isOrders ? "is-active" : ""}`}
                  aria-current={(isManage && tab === "manage") || isOrders ? "page" : undefined}
                >
                  <ListChecks className="h-4 w-4" aria-hidden="true" />
                  <span>Orders</span>
                </Link>
                <Link
                  to="/reactions"
                  aria-label="Reactions"
                  title="Reactions"
                  className={`app-nav-button ${isReactions ? "is-active" : ""}`}
                  aria-current={isReactions ? "page" : undefined}
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Reactions</span>
                </Link>
                <Link
                  to="/console?tab=stock"
                  aria-label="Stock"
                  title="Stock"
                  className={`app-nav-button ${isManage && tab === "stock" ? "is-active" : ""}`}
                  aria-current={isManage && tab === "stock" ? "page" : undefined}
                >
                  <Boxes className="h-4 w-4" aria-hidden="true" />
                  <span>Stock</span>
                </Link>
                <Link
                  to="/console?tab=onliner"
                  aria-label="Onliner"
                  title="Onliner"
                  className={`app-nav-button ${isManage && tab === "onliner" ? "is-active" : ""}`}
                  aria-current={isManage && tab === "onliner" ? "page" : undefined}
                >
                  <RadioTower className="h-4 w-4" aria-hidden="true" />
                  <span>Onliner</span>
                </Link>
                <Link
                  to="/humanizer"
                  aria-label="Humanizer"
                  title="Humanizer"
                  className={`app-nav-button ${isHumanizer ? "is-active" : ""}`}
                  aria-current={isHumanizer ? "page" : undefined}
                >
                  <WandSparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Humanizer</span>
                </Link>
                <Link
                  to="/console?tab=settings"
                  aria-label="Settings"
                  title="Settings"
                  className={`app-nav-button ${isManage && tab === "settings" ? "is-active" : ""}`}
                  aria-current={isManage && tab === "settings" ? "page" : undefined}
                >
                  <Settings2 className="h-4 w-4" aria-hidden="true" />
                  <span>Settings</span>
                </Link>
              </nav>
            </div>

            <div className="app-security app-header-operations" aria-label="Service operations">
              <button type="button" className="header-dcord-check" disabled={!dcordConfigured || checkingDcord} onClick={() => void handleHeaderDcordCheck()}>
                {checkingDcord ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{checkingDcord ? "Checking" : "Dcord check"}</span>
              </button>
              <button type="button" className="header-dcord-check" disabled={checkingMembersBot} onClick={() => void handleHeaderMembersBotCheck()}>
                {checkingMembersBot ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Bot className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{checkingMembersBot ? "Checking" : "Members check"}</span>
              </button>
              <SolarixStockButton />
            </div>
            <div className="app-header-account" aria-label="Account actions">
              <BotSyncNotifications />
              <ProfileAvatarButton username={profileUsername} open={profileOpen} onClick={() => setProfileOpen(true)} />
              <span className="community-member-row-actions"><Button type="button" size="icon-sm" variant="dangerGhost" disabled={signingOut} aria-label="Sign out" title="Sign out" onClick={() => void handleSignOut()}>{signingOut ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}</Button></span>
            </div>
          </div>
        </header>

        <main id="main-content" className="min-w-0 flex-1">
          <Outlet />
        </main>

        <footer className="app-footer">
          <span>Pulcip Members</span>
          <span className="app-footer-divider" aria-hidden="true" />
          <span>Private operations suite</span>
          <span className="app-footer-divider" aria-hidden="true" />
          <Link to="/ui-kit" className="hover:text-[var(--app-accent-bright)]" aria-current={location.pathname === "/ui-kit" ? "page" : undefined}>UI Kit</Link>
        </footer>
      </div>
      {profileOpen ? <ProfileDialog onClose={() => setProfileOpen(false)} /> : null}
    </div>
  );
}

function ProtectedGate() {
  const location = useLocation();
  const [authState, setAuthState] = useState<"loading" | "authenticated" | "anonymous">("loading");

  useEffect(() => {
    let active = true;
    void refreshSession().then((ok) => {
      if (active) setAuthState(ok ? "authenticated" : "anonymous");
    });
    return () => {
      active = false;
    };
  }, []);

  if (authState === "loading") {
    return (
      <div className="session-loading-screen app-shell min-h-screen" role="status" aria-live="polite">
        <span className="brand-mark" aria-hidden="true"><span className="brand-letter">P</span></span>
        <span>
          <span className="brand-eyebrow">Pulcip</span>
          <strong>Loading secure session…</strong>
        </span>
      </div>
    );
  }
  if (authState === "anonymous") {
    if (location.pathname !== "/console") {
      return <Navigate to="/console" replace state={{ from: location }} />;
    }
    return <LoginPage onAuthenticated={() => setAuthState("authenticated")} />;
  }

  return <SolarixProvider><ProtectedShell onSignedOut={() => setAuthState("anonymous")} /></SolarixProvider>;
}

function LegacyPublicOrderRedirect() {
  const { uniqid = "" } = useParams();
  const location = useLocation();
  return <Navigate to={`/monitor/${encodeURIComponent(uniqid)}${location.search}`} replace />;
}

export default function App() {
  return (
    <>
      <ScrollToRouteTop />
      <Routes>
        <Route path="/" element={<BrandPage />} />
        <Route path="/home" element={<LandingPage />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="/monitor" element={<PublicOrderPage />} />
        <Route path="/monitor/:uniqid" element={<PublicOrderPage />} />
        <Route path="/monitor/*" element={<PublicOrderPage />} />
        <Route path="/public/order/:uniqid" element={<LegacyPublicOrderRedirect />} />
        <Route element={<ProtectedGate />}>
          <Route path="/console" element={<HomePage />} />
          <Route path="/orders" element={<OrderPage />} />
          <Route path="/humanizer" element={<HumanizerPage />} />
          <Route path="/reactions" element={<ReactionsPage />} />
          <Route path="/ui-kit" element={<Suspense fallback={<div className="app-panel p-6 text-sm text-[var(--app-muted)]" role="status">Loading UI Kit…</div>}><UiKitPage /></Suspense>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      <Toaster
        position="top-right"
        toastOptions={{
          duration: 3500,
          style: {
            borderRadius: "14px",
            border: "1px solid var(--app-border)",
            background: "color-mix(in srgb, var(--app-surface-raised) 94%, transparent)",
            backdropFilter: "blur(12px)",
            color: "var(--app-text)",
            boxShadow: "0 16px 38px rgba(0, 0, 0, 0.22)"
          },
          success: {
            iconTheme: {
              primary: "var(--app-success)",
              secondary: "var(--app-surface-raised)"
            }
          },
          error: {
            iconTheme: {
              primary: "var(--app-danger)",
              secondary: "var(--app-surface-raised)"
            }
          }
        }}
      />
    </>
  );
}
