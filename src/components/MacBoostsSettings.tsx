import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, Globe2, LoaderCircle, RefreshCw, Trash2 } from "lucide-react";
import { MACBOOSTS_SERVICE } from "../../shared/boost-providers.mjs";
import toast from "react-hot-toast";
import { getMacBoostsConfig, getMacBoostsStock, removeMacBoostsConfig, saveMacBoostsConfig } from "../lib/macboosts";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { SecretField } from "./ui/secret-field";
import { Skeleton } from "./ui/skeleton";

export function MacBoostsSettings({ preview = false, onConfigured }: { preview?: boolean; onConfigured: (configured: boolean) => void }) {
  const id = useId();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState<"save" | "check" | "remove" | null>(null);
  const pending = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void (preview ? Promise.resolve({ configured: false }) : getMacBoostsConfig(controller.signal))
      .then(value => { if (!controller.signal.aborted) setConfigured(value.configured); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [preview, revision]);
  useEffect(() => { onConfigured(configured === true); }, [configured, onConfigured]);

  async function act(action: NonNullable<typeof busy>, event?: FormEvent) {
    event?.preventDefault();
    if (configured === null || pending.current) return;
    pending.current = true; setBusy(action); setError("");
    try {
      if (action === "check") {
        if (!preview) {
          const stock = await getMacBoostsStock();
          if (!stock.configured || stock.blocked) throw new Error(`The ${MACBOOSTS_SERVICE.name} connection is unavailable.`);
        }
        toast.success(`${MACBOOSTS_SERVICE.name} stock is reachable.`);
      } else {
        if (!preview) {
          if (action === "save") await saveMacBoostsConfig(draft.trim());
          else await removeMacBoostsConfig();
        }
        setConfigured(action === "save"); setDraft("");
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : `${MACBOOSTS_SERVICE.name} settings could not be updated.`); }
    finally { setBusy(null); pending.current = false; }
  }

  return <section className="app-panel settings-card" aria-labelledby={`${id}-title`} aria-busy={Boolean(busy || (configured === null && !error))}>
    <header className="settings-card-heading"><span className="monitor-panel-icon" aria-hidden="true"><Globe2 className="h-4 w-4" /></span><div className="settings-card-title"><span className="app-kicker">Boost delivery</span><h3 id={`${id}-title`}>{MACBOOSTS_SERVICE.name}</h3></div><Badge variant={configured ? "success" : "secondary"}>{configured === null && !error ? "Loading…" : configured ? "Configured" : "Not configured"}</Badge></header>
    <form onSubmit={event => void act("save", event)}>
      <div className="settings-card-body">
        {configured === null && !error ? <Skeleton className="h-12 w-full" /> : <SecretField label="API key" value={draft} onChange={event => setDraft(event.target.value)} saved={Boolean(configured)} disabled={Boolean(busy) || configured === null} autoComplete="new-password" />}
        {error ? <div className="settings-load-error app-panel-soft" role="alert"><span>{error}</span>{configured === null ? <Button type="button" size="xs" variant="secondary" onClick={() => setRevision(value => value + 1)}>Retry</Button> : null}</div> : null}
      </div>
      <footer className="settings-card-footer"><div>
        <Button type="submit" size="sm" disabled={configured === null || Boolean(busy) || !draft.trim()}>{busy === "save" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}Verify & save</Button>
        <Button type="button" size="sm" variant="secondary" disabled={!configured || Boolean(busy)} onClick={() => void act("check")}>{busy === "check" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}Check</Button>
      </div>{configured ? <Button type="button" size="sm" variant="dangerGhost" disabled={Boolean(busy)} onClick={() => void act("remove")}><Trash2 className="h-3.5 w-3.5" />Remove</Button> : null}</footer>
    </form>
  </section>;
}
