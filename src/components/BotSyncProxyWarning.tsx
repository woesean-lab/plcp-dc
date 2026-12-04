import { useId, useState } from "react";
import { LoaderCircle, TriangleAlert } from "lucide-react";
import { Button } from "./ui/button";
import { SecretField } from "./ui/secret-field";
import { PaginatedList } from "./ListPagination";
import type { BotSyncAccountProxy } from "../lib/community";
import "./BotSyncProgress.css";

export function BotSyncProxyWarning({ count, accountIds, disabled = false, saving = false, locked = false, onSave }: {
  count: number; accountIds: string[]; disabled?: boolean; saving?: boolean; locked?: boolean;
  onSave: (proxies: BotSyncAccountProxy[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const fieldsId = useId();
  const values = accountIds.filter(userId => drafts[userId]?.trim()).map(userId => ({ userId, proxyUrl: drafts[userId].trim() }));
  return <section className="app-panel-soft bot-sync-overview" aria-label="Missing account proxies">
    <div role="alert">
      <div className="bot-sync-progress-heading"><h4 className="flex items-center gap-2"><TriangleAlert className="h-4 w-4 shrink-0 text-[var(--app-danger)]" aria-hidden="true" />{count.toLocaleString("en-US")} {count === 1 ? "account has" : "accounts have"} no proxy</h4></div>
      <p className="settings-field-note">Add a proxy for each account before syncing. You do not need to re-add the accounts. Sync will not use the server connection.</p>
    </div>
    {locked ? <p className="settings-field-note">Stop this sync before adding missing proxies.</p> : null}
    <div><Button type="button" variant="secondary" size="xs" disabled={disabled || saving || locked} aria-expanded={open} aria-controls={fieldsId} onClick={() => setOpen(value => !value)}>{open ? "Hide proxy fields" : "Add proxies"}</Button></div>
    <form id={fieldsId} hidden={!open} className={open ? "grid min-w-0 gap-3" : undefined} onSubmit={event => { event.preventDefault(); if (!disabled && !saving && !locked && values.length) onSave(values); }}>
      {count > accountIds.length ? <p className="settings-field-note">Showing the first {accountIds.length} accounts. Save these proxies to load the next accounts.</p> : null}
      <div className="bot-sync-proxy-fields"><PaginatedList items={accountIds} label="Missing proxy account pages">{items => items.map(userId => <SecretField key={userId} label={`Proxy · ${userId}`} value={drafts[userId] || ""} placeholder="socks5://user:pass@host:1080" maxLength={2000} autoComplete="off" spellCheck={false} disabled={disabled || saving || locked} onChange={event => setDrafts(previous => ({ ...previous, [userId]: event.target.value }))} />)}</PaginatedList></div>
      <div><Button type="submit" variant="secondary" size="xs" disabled={disabled || saving || locked || !values.length}>{saving ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}{saving ? "Saving proxies…" : `Save proxies${values.length ? ` (${values.length})` : ""}`}</Button></div>
      <p className="settings-field-note">Proxies are saved securely for OAuth requests. Saving does not start Sync or connect accounts to Onliner.</p>
    </form>
  </section>;
}
