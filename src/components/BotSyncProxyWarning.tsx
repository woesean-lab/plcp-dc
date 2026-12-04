import { useEffect, useId, useRef, useState } from "react";
import { LoaderCircle, TriangleAlert, Upload } from "lucide-react";
import { Button } from "./ui/button";
import { SecretField } from "./ui/secret-field";
import { PaginatedList } from "./ListPagination";
import type { BotSyncAccountProxy } from "../lib/community";
import { parseBotSyncProxyLines } from "../lib/bot-sync-proxy-input";
import "./BotSyncProgress.css";

export function BotSyncProxyWarning({ count, accountIds, disabled = false, saving = false, locked = false, onSave }: {
  count: number; accountIds: string[]; disabled?: boolean; saving?: boolean; locked?: boolean;
  onSave: (proxies: BotSyncAccountProxy[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<"bulk" | "individual">("bulk");
  const [bulkText, setBulkText] = useState("");
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const readVersion = useRef(0);
  useEffect(() => () => { readVersion.current++; }, []);
  const fieldsId = useId();
  const bulkId = useId();
  let bulkValues: BotSyncAccountProxy[] = [], bulkError = "";
  try { bulkValues = parseBotSyncProxyLines(accountIds, bulkText); }
  catch (reason) { bulkError = reason instanceof Error ? reason.message : "Check the proxy lines."; }
  const values = mode === "bulk" ? bulkValues : accountIds.filter(userId => drafts[userId]?.trim()).map(userId => ({ userId, proxyUrl: drafts[userId].trim() }));
  const inputError = mode === "bulk" ? fileError || bulkError : "";
  const busy = disabled || saving || locked || reading;
  function changeMode(next: "bulk" | "individual") {
    if (busy || next === mode) return;
    if (next === "individual" && !inputError) setDrafts(Object.fromEntries(bulkValues.map(value => [value.userId, value.proxyUrl])));
    if (next === "bulk") {
      const lines = accountIds.map(userId => drafts[userId] || "");
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      setBulkText(lines.join("\n")); setFileError("");
    }
    setMode(next);
  }
  async function readFile(file?: File) {
    if (!file || busy) return;
    const version = ++readVersion.current;
    setFileError("");
    if (file.size > 1024 * 1024) { setFileError("Choose a proxy text file up to 1 MB."); return; }
    setReading(true);
    try {
      const content = await file.text();
      if (version === readVersion.current) setBulkText(content);
    } catch { if (version === readVersion.current) setFileError("Could not read the file. Try again or paste the proxy list."); }
    finally { if (version === readVersion.current) setReading(false); }
  }
  return <section className="app-panel-soft bot-sync-overview" aria-label="Missing account proxies">
    <div role="alert">
      <div className="bot-sync-progress-heading"><h4 className="flex items-center gap-2"><TriangleAlert className="h-4 w-4 shrink-0 text-[var(--app-danger)]" aria-hidden="true" />{count.toLocaleString("en-US")} {count === 1 ? "account has" : "accounts have"} no proxy</h4></div>
      <p className="settings-field-note">Add a proxy for each account before syncing. You do not need to re-add the accounts. Sync will not use the server connection.</p>
    </div>
    {locked ? <p className="settings-field-note">Stop this sync before adding missing proxies.</p> : null}
    <div><Button type="button" variant="secondary" size="xs" disabled={busy} aria-expanded={open} aria-controls={fieldsId} onClick={() => setOpen(value => !value)}>{open ? "Hide proxy fields" : "Add proxies"}</Button></div>
    <form id={fieldsId} hidden={!open} className={open ? "grid min-w-0 gap-3" : undefined} onSubmit={event => { event.preventDefault(); if (!busy && !inputError && values.length) onSave(values); }}>
      {count > accountIds.length ? <p className="settings-field-note">Showing the first {accountIds.length} accounts. Save these proxies to load the next accounts.</p> : null}
      <div className="stock-duration-filter" role="group" aria-label="Proxy entry mode"><button type="button" className={mode === "bulk" ? "is-active" : ""} aria-pressed={mode === "bulk"} disabled={busy} onClick={() => changeMode("bulk")}>Bulk upload</button><button type="button" className={mode === "individual" ? "is-active" : ""} aria-pressed={mode === "individual"} disabled={busy} onClick={() => changeMode("individual")}>Per account</button></div>
      {mode === "bulk" ? <>
        <p id={`${bulkId}-help`} className="settings-field-note">Paste one proxy per line or upload a .txt file. Lines match the account IDs in order. You can save fewer proxies to fill the first accounts.</p>
        <div className="community-account-paired-fields">
          <label className="grid min-w-0 gap-2"><span className="field-label">Account IDs · in order</span><textarea className="community-account-bulk-input" aria-label="Account IDs in proxy order" readOnly rows={6} value={accountIds.join("\n")} /></label>
          <label className="grid min-w-0 gap-2"><span className="field-label">Proxies · one per line</span><textarea className="community-account-bulk-input" aria-label="Bulk account proxies" aria-describedby={`${bulkId}-help${inputError ? ` ${bulkId}-error` : ""}`} aria-invalid={Boolean(inputError)} rows={6} value={bulkText} placeholder={"socks5://user:pass@host:1080\nhttp://user:pass@host:8080"} autoComplete="off" spellCheck={false} disabled={busy} onChange={event => { setBulkText(event.target.value); setFileError(""); }} /></label>
        </div>
        <div><input ref={fileInput} type="file" accept=".txt,text/plain" hidden disabled={busy} onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void readFile(file); }} /><Button type="button" variant="secondary" size="xs" disabled={busy} onClick={() => fileInput.current?.click()}>{reading ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Upload className="h-3.5 w-3.5" aria-hidden="true" />}{reading ? "Reading file…" : "Upload .txt"}</Button></div>
        {inputError ? <p id={`${bulkId}-error`} className="settings-field-note text-[var(--app-danger)]" role="alert">{inputError}</p> : <p className="settings-field-note" role="status">{values.length} / {accountIds.length} proxies ready{values.length ? ` · lines 1–${values.length} fill the first ${values.length} accounts` : ""}.</p>}
      </> : <div className="bot-sync-proxy-fields"><PaginatedList items={accountIds} label="Missing proxy account pages">{items => items.map(userId => <SecretField key={userId} label={`Proxy · ${userId}`} value={drafts[userId] || ""} placeholder="socks5://user:pass@host:1080" maxLength={2000} autoComplete="off" spellCheck={false} disabled={busy} onChange={event => setDrafts(previous => ({ ...previous, [userId]: event.target.value }))} />)}</PaginatedList></div>}
      <div><Button type="submit" variant="secondary" size="xs" disabled={busy || Boolean(inputError) || !values.length}>{saving ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}{saving ? "Saving proxies…" : `Save proxies${values.length ? ` (${values.length})` : ""}`}</Button></div>
      <p className="settings-field-note">Proxies are saved securely for OAuth requests. Saving does not start Sync or connect accounts to Onliner.</p>
    </form>
  </section>;
}
