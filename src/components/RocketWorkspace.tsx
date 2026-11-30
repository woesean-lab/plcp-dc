import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle, Rocket } from "lucide-react";
import { BotSettingsDialog } from "./BotSettingsDialog";
import { OrderConfirmationDialog } from "./OrderConfirmationDialog";
import { PaginatedList } from "./ListPagination";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { getRocketJoin, RocketRequestError, startRocketJoin, type RocketInput, type RocketResult, type RocketRun } from "../lib/rocket";

const recoveryKey = "rocket:last-join";
function remember(id: string | null) { try { if (id) localStorage.setItem(recoveryKey, id); else localStorage.removeItem(recoveryKey); } catch { /* The mounted workspace retains the run. */ } }
function savedRun() { try { const id = localStorage.getItem(recoveryKey); return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null; } catch { return null; } }
const RocketContext = createContext<{ start: (input: RocketInput) => void; open: () => void; hasRun: boolean; finishedAt?: string } | null>(null);
export const useRocket = () => useContext(RocketContext);
const labels: Record<RocketResult["state"], string> = { joined: "Joined", already_member: "Already member", application_submitted: "Application sent", failed: "Failed", uncertain: "Unconfirmed" };

export function RocketRunResults({ run }: { run: RocketRun }) {
  const count = (state: RocketResult["state"]) => run.results.filter(result => result.state === state).length;
  return <div className="flex flex-col gap-3">
    <div className="flex flex-wrap items-center gap-2"><Badge variant={run.status === "running" ? "default" : run.status === "completed" ? "secondary" : "destructive"}>{run.status === "running" ? <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" /> : null}{run.status === "completed" ? "Finished" : run.status === "running" ? "Joining" : run.status === "uncertain" ? "Unconfirmed" : "Failed"}</Badge><span className="text-sm text-[var(--app-muted)]">{run.results.length}/{run.input.amount} accounts processed</span></div>
    <p className="settings-field-note" role="status">{run.message}</p>
    <div className="flex flex-wrap gap-2" aria-label="Rocket results"><Badge variant="success">{count("joined")} joined</Badge><Badge variant="secondary">{count("already_member")} already members</Badge><Badge>{count("application_submitted")} applications sent</Badge><Badge variant={count("failed") || count("uncertain") ? "destructive" : "secondary"}>{count("failed")} failed · {count("uncertain")} unconfirmed</Badge></div>
    {run.results.length ? <PaginatedList items={run.results} label="Rocket account results">{items => <div className="community-order-result-list humanizer-results">{items.map(result => <div key={result.account} className="app-panel-soft flex flex-wrap items-center justify-between gap-2 px-3 py-2"><div className="min-w-0"><strong className="text-sm">Account {result.account}</strong><p className="settings-field-note break-words">{result.message}</p></div><Badge variant={result.state === "joined" || result.state === "already_member" ? "success" : result.state === "failed" || result.state === "uncertain" ? "destructive" : "default"}>{labels[result.state]}</Badge></div>)}</div>}</PaginatedList> : null}
  </div>;
}

export function RocketProvider({ children, preview = false }: { children: ReactNode; preview?: boolean }) {
  const [confirmation, setConfirmation] = useState<RocketInput | null>(null);
  const [open, setOpen] = useState(false);
  const [id, setId] = useState<string | null>(() => preview ? null : savedRun());
  const [run, setRun] = useState<RocketRun | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [revision, setRevision] = useState(0);
  const pending = useRef(false);
  const busy = submitting || Boolean(id && (!run || run.status === "running"));
  useEffect(() => {
    if (preview || !id || submitting || run && run.status !== "running") return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await getRocketJoin(id!, controller.signal);
        if (controller.signal.aborted) return;
        setRun(next); setError("");
        if (next.status !== "running") return;
      } catch (reason) {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : "Could not read the Rocket result.");
        if (reason instanceof RocketRequestError && reason.status === 404) { setId(null); remember(null); return; }
      }
      if (!controller.signal.aborted) timer = setTimeout(() => void poll(), 2000);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [id, submitting, run?.status, preview, revision]);
  async function submit(input: RocketInput) {
    if (pending.current || busy) return;
    pending.current = true; setSubmitting(true); setError(""); setConfirmation(null); setOpen(true);
    const nextId = crypto.randomUUID(); setId(nextId); setRun(null); if (!preview) remember(nextId);
    try {
      if (preview) {
        const now = new Date().toISOString();
        setRun({ id: nextId, input, status: "completed", startedAt: now, updatedAt: now, message: "Rocket join finished.", results: Array.from({ length: input.amount }, (_, index) => ({ account: index + 1, state: index % 2 ? "application_submitted" : "joined", message: index % 2 ? "Application submitted; awaiting server approval." : "Joined server." })) });
      } else setRun(await startRocketJoin(input, nextId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not confirm the Rocket submission. Check its saved result.");
      if (reason instanceof RocketRequestError && [400, 401, 403].includes(reason.status)) { setId(null); remember(null); }
    } finally { pending.current = false; setSubmitting(false); }
  }
  return <RocketContext.Provider value={{ start: input => { if (pending.current || busy) { setOpen(true); return; } setConfirmation({ ...input }); }, open: () => setOpen(true), hasRun: Boolean(id), finishedAt: run?.finishedAt }}>{children}
    {confirmation ? <OrderConfirmationDialog service="Rocket · Join only" amount={confirmation.amount} invite={confirmation.invite} title="Start Rocket join?" confirmLabel="Start join" busyLabel="Starting..." busy={submitting} description="Joins accounts or sends a membership application. Boost slots are not used." onClose={() => setConfirmation(null)} onConfirm={() => void submit(confirmation)}><p className="settings-field-note">{confirmation.duration} month Boost Stock · {confirmation.amount} accounts · one proxy per account</p></OrderConfirmationDialog> : null}
    {open ? <BotSettingsDialog title="Rocket · Join only" onClose={() => setOpen(false)}><div className="flex flex-col gap-4">{run ? <><p className="settings-field-note">{run.guildName || run.guildId || `discord.gg/${run.input.invite}`} · {run.input.duration} month Boost Stock</p><RocketRunResults run={run} /></> : busy ? <p className="settings-field-note" role="status"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Waiting for Rocket results.</p> : null}{error ? <div className="settings-load-error app-panel-soft" role="alert"><span>{error}</span><Button type="button" variant="secondary" size="xs" disabled={submitting} onClick={() => setRevision(value => value + 1)}>Check saved result</Button></div> : null}{!busy ? <Button type="button" variant="secondary" onClick={() => { setId(null); setRun(null); setError(""); if (!preview) remember(null); setOpen(false); }}>Back to order form</Button> : null}<Button type="button" variant="secondary" onClick={() => setOpen(false)}>Close</Button></div></BotSettingsDialog> : null}
  </RocketContext.Provider>;
}

export function RocketRunButton() {
  const rocket = useRocket();
  return rocket?.hasRun ? <Button type="button" variant="secondary" size="xs" onClick={rocket.open}><Rocket className="h-3.5 w-3.5" />Rocket result</Button> : null;
}
