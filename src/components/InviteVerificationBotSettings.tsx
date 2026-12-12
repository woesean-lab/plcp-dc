import toast from "react-hot-toast";
import { useEffect, useId, useRef, useState } from "react";
import { Check, Link2, LoaderCircle } from "lucide-react";
import { getInviteVerificationBotSettings, saveInviteVerificationBotSettings, type InviteVerificationBotSettings as Settings } from "../lib/integration";
import { Button } from "./ui/button";
import { FilterDropdown } from "./ui/filter-dropdown";

const defaultBotOption = "default";
const sampleSettings: Settings = {
  botClientId: null,
  bots: [
    { clientId: "123456789012345679", name: "Members 02" },
    { clientId: "123456789012345680", name: "Members 03" }
  ]
};

export default function InviteVerificationBotSettings({ active, defaultBotName, preview = false }: {
  active: boolean;
  defaultBotName?: string | null;
  preview?: boolean;
}) {
  const id = useId();
  const [settings, setSettings] = useState<Settings | null>(preview ? sampleSettings : null);
  const [draft, setDraft] = useState<string | null>(null);
  const [loading, setLoading] = useState(!preview);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [revision, setRevision] = useState(0);
  const mounted = useRef(false);
  const pending = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!active || preview || pending.current) return;
    let current = true;
    setLoading(true);
    setLoadError("");
    void getInviteVerificationBotSettings()
      .then(value => { if (current) setSettings(value); })
      .catch(error => {
        if (current) setLoadError(error instanceof Error ? error.message : "Could not load verification bots.");
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [active, preview, revision]);

  const savedBot = settings?.botClientId ?? defaultBotOption;
  const value = draft ?? savedBot;
  const dirty = value !== savedBot;
  const bots = settings?.bots ?? [];
  const options = [
    { value: defaultBotOption, label: defaultBotName ? `${defaultBotName} · Default Members bot` : "Default Members bot" },
    ...bots.map(bot => ({
      value: bot.clientId,
      label: bots.some(other => other.clientId !== bot.clientId && other.name === bot.name)
        ? `${bot.name} · ${bot.clientId}` : bot.name
    }))
  ];
  const unavailable = Boolean(settings && !options.some(option => option.value === value));
  const busy = loading || saving;
  const canSave = Boolean(settings && dirty && !busy && !loadError && !unavailable);

  async function save() {
    if (!settings || !canSave || pending.current) return;
    pending.current = true;
    setSaving(true);
    setSaveError("");
    try {
      const botClientId = value === defaultBotOption ? null : value;
      const result = preview ? { ...settings, botClientId } : await saveInviteVerificationBotSettings({ botClientId });
      if (mounted.current) {
        setSettings(result);
        setDraft(null);
        toast.success("Invite verification bot saved.");
      }
    } catch (error) {
      if (mounted.current) setSaveError(error instanceof Error ? error.message : "Could not save the verification bot.");
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return <section className="app-panel settings-card" aria-labelledby={`${id}-title`} aria-busy={busy}>
    <header className="settings-card-heading">
      <span className="monitor-panel-icon" aria-hidden="true"><Link2 className="h-4 w-4" /></span>
      <div className="settings-card-title"><h3 id={`${id}-title`}>Invite verification bot</h3></div>
    </header>
    <form className="settings-connection-form" aria-labelledby={`${id}-title`} onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="settings-card-body">
        <FilterDropdown className="settings-field" label="Discord bot" value={value}
          options={unavailable ? [...options, { value, label: "Unavailable bot" }] : options}
          disabled={busy || !settings || Boolean(loadError)}
          onChange={next => { setDraft(next === savedBot ? null : next); setSaveError(""); }} />
        <p className="settings-field-note">Used for authenticated Discord invite checks for new Members, Boosts and Eldorado orders.</p>
        {loading ? <p className="settings-field-note" role="status">Loading verification bots…</p> : null}
        {unavailable && !loadError && !loading ? <p className="text-xs text-[var(--app-danger)]" role="alert">This bot is unavailable. Choose a bot and save.</p> : null}
        {loadError || saveError ? <p className="text-xs text-[var(--app-danger)]" role="alert">{loadError || saveError}</p> : null}
      </div>
      <footer className="settings-card-footer"><div>
        <Button type="submit" size="sm" disabled={!canSave}>
          {saving ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />}
          {saving ? "Saving…" : "Save bot"}
        </Button>
        {loadError ? <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setRevision(current => current + 1)}>Retry</Button> : null}
        {dirty ? <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setDraft(null); setSaveError(""); }}>Reset</Button> : null}
      </div></footer>
    </form>
  </section>;
}
