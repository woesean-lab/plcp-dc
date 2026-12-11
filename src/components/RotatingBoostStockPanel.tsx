import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRightLeft, ArrowUpRight, Copy, Download, Eye, LoaderCircle, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { checkRotatingBoostToken, checkRotatingBoostTokens, moveBoostStockToRotating, removeRotatingBoostAccounts } from "../lib/integration";
import { getRotatingSubscriptionDays, ROTATING_BUFFER_DAYS } from "../../shared/rotating-duration.mjs";
import type { BoostStock, RotatingBoostAccount } from "../types";
import { Button } from "./ui/button";
import { BoostStockStatus, boostStockOrderLink } from "./BoostStockStatus";
import toast from "react-hot-toast";
import { Input } from "./ui/input";
import { RotatingStockRemoveDialog } from "./RotatingStockRemoveDialog";

const labels: Record<RotatingBoostAccount["status"], string> = {
  available: "Available", reserved: "Reserved", in_use: "In use", review: "Delivery issue", expired: "Expired / low time"
};
const formatDate = (value?: string | null) => value ? new Date(value).toLocaleString() : "—";
const checking = (row: RotatingBoostAccount) => ["submitting", "running"].includes(row.tokenCheck?.status ?? "");
const checkLabel = (row: RotatingBoostAccount) => checking(row) ? "Checking…" : ({ valid: "Valid", locked: "Locked", invalid: "Invalid", error: "Check failed", unknown: "Unconfirmed" }[row.tokenCheck?.status as string] ?? "Not checked");
const checkTone = (row: RotatingBoostAccount) => checking(row) ? "accent" : row.tokenCheck?.status === "valid" ? "success" : ["invalid", "locked", "error"].includes(row.tokenCheck?.status ?? "") ? "danger" : "neutral";

export function RotatingBoostStockPanel({ search = "", accounts, availableOneMonth, availableThreeMonth, loading, error, onRefresh, onChange, onMove = moveBoostStockToRotating }: {
  search?: string;
  accounts: RotatingBoostAccount[];
  availableOneMonth: number;
  availableThreeMonth: number;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onChange: (accounts: RotatingBoostAccount[], stock: BoostStock) => void;
  onMove?: typeof moveBoostStockToRotating;
}) {
  const [adding, setAdding] = useState(false);
  const [count, setCount] = useState(1);
  const [sourceDuration, setSourceDuration] = useState<1 | 3>(3);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [accountAction, setAccountAction] = useState<string | null>(null);
  const [removalTargets, setRemovalTargets] = useState<RotatingBoostAccount[] | null>(null);
  const actionLock = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const availableSource = sourceDuration === 1 ? availableOneMonth : availableThreeMonth;
  const subscriptionDays = getRotatingSubscriptionDays({ subscriptionMonths: sourceDuration });
  const moveLimit = Math.min(availableSource, 1000);
  const validCount = Number.isInteger(count) && count >= 1 && count <= moveLimit;
  const hasPendingChecks = accounts.some(checking);
  useEffect(() => {
    if (!hasPendingChecks || loading) return;
    const timer = window.setInterval(onRefresh, 5000);
    return () => window.clearInterval(timer);
  }, [hasPendingChecks, loading, onRefresh]);

  async function checkAccounts(rows: RotatingBoostAccount[]) {
    if (actionLock.current || !rows.length) return;
    actionLock.current = true; setAccountAction(rows.length === 1 ? rows[0].id : "bulk-check");
    try {
      if (rows.length === 1) { await checkRotatingBoostToken(rows[0].id); toast.success("Token check queued."); }
      else {
        const result = await checkRotatingBoostTokens(rows.map(row => row.id));
        toast.success(result.submitted ? `${result.submitted} token checks queued.${result.skipped ? ` ${result.skipped} already pending.` : ""}` : "Selected tokens are already being checked.");
      }
      onRefresh();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Token check failed."); }
    finally { actionLock.current = false; setAccountAction(null); }
  }
  function openRemoval(rows: RotatingBoostAccount[]) {
    if (!actionLock.current && rows.length) setRemovalTargets([...rows]);
  }
  async function removeAccounts() {
    if (actionLock.current || !removalTargets?.length) return;
    actionLock.current = true; setAccountAction("removing");
    try {
      const ids = removalTargets.map(row => row.id);
      const result = await removeRotatingBoostAccounts(ids);
      const removed = new Set(ids);
      setSelected(previous => previous.filter(id => !removed.has(id)));
      setExpanded(previous => previous && removed.has(previous) ? null : previous);
      toast.success(result.removed ? `${result.removed} account${result.removed === 1 ? "" : "s"} removed from Rotating stock.` : "Selected accounts are already removed.");
      onRefresh();
    } finally { actionLock.current = false; setAccountAction(null); }
  }

  useEffect(() => {
    if (!adding) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [adding]);

  useEffect(() => {
    if (!adding) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) setAdding(false);
      if (event.key !== "Tab") return;
      const fields = dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]');
      if (!fields?.length) { event.preventDefault(); return; }
      const first = fields[0];
      const last = fields[fields.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [adding, busy]);

  async function move() {
    if (busy || actionLock.current || !validCount) return;
    actionLock.current = true;
    setBusy(true); setActionError("");
    try {
      const result = await onMove(count, sourceDuration);
      onChange(result.accounts, result.stock); setCount(1); setAdding(false);
    } catch (err) { setActionError(err instanceof Error ? err.message : "Stock could not be moved."); }
    finally { actionLock.current = false; setBusy(false); }
  }

  const visible = accounts.filter((row) => (filter === "all" || row.status === filter) && [row.token, row.redactedToken, row.orderId, row.serverName, row.serverId].some((value) => value?.toLowerCase().includes(search.toLowerCase().trim())));
  const selectedRows = visible.filter((row) => selected.includes(row.id));
  const exportRows = selectedRows.length ? selectedRows : visible;
  const allSelected = visible.length > 0 && selectedRows.length === visible.length;
  const statusTone = (status: RotatingBoostAccount["status"]) => status === "available" ? "success" as const : status === "review" || status === "expired" ? "danger" as const : "accent" as const;
  async function copy(rows: RotatingBoostAccount[]) {
    try { await navigator.clipboard.writeText(rows.map((row) => row.token).filter(Boolean).join("\n")); toast.success("Tokens copied."); }
    catch { toast.error("Tokens could not be copied."); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([exportRows.map((row) => row.token).filter(Boolean).join("\n") + "\n"], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "boost-rotating-tokens.txt"; link.click(); URL.revokeObjectURL(url);
  }
  return <section className="rotating-stock-panel" aria-label="Rotating inventory">
    <div className="boost-rotating-controls">
      <details className="boost-rotation-help"><summary><ShieldCheck className="h-3.5 w-3.5" />Pool rules</summary><p>2 boosts per account for the selected duration, plus a 3-day buffer. The 30-day or 90-day subscription starts when accounts are transferred to Rotating stock. New 1 month accounts support up to 27-day deliveries; 3 month accounts support up to 87 days.</p></details>
      <div className="boost-pool-actions">
        <span>{availableOneMonth + availableThreeMonth} accounts available to transfer</span>
        <Button size="xs" variant="secondary" disabled={!(availableOneMonth + availableThreeMonth) || loading || busy} onClick={() => { setSourceDuration(availableThreeMonth ? 3 : 1); setAdding(true); setCount(1); setActionError(""); }}><ArrowRightLeft className="h-3.5 w-3.5" />Transfer stock</Button>
      </div>
    </div>
    <div className="stock-used-filterbar"><div className="stock-used-filter-group"><span>Status</span>
    <div className="stock-duration-filter boost-rotating-status-tabs" role="group" aria-label="Rotating account status">
      <button type="button" aria-pressed={filter === "all"} className={filter === "all" ? "is-active" : ""} onClick={() => setFilter("all")}>All<span>{accounts.length}</span></button>
      {(Object.keys(labels) as RotatingBoostAccount["status"][]).map((status) => <button key={status} type="button" aria-pressed={filter === status} className={filter === status ? "is-active" : ""} onClick={() => setFilter(status)}>{labels[status]}<span>{accounts.filter((row) => row.status === status).length}</span></button>)}
    </div></div></div>
    <div className={`stock-selection-bar flex flex-wrap items-center ${selectedRows.length ? "has-selection" : ""}`}>
      <label className="stock-select-all flex items-center"><input type="checkbox" checked={allSelected} disabled={!visible.length} onChange={(event) => setSelected(event.target.checked ? [...new Set([...selected, ...visible.map((row) => row.id)])] : selected.filter((id) => !visible.some((row) => row.id === id)))} /><span>{selectedRows.length ? selectedRows.length + " selected" : "Select visible"}</span></label>
      <div className="stock-selection-actions flex items-center">
        {selectedRows.length ? <>
          <Button size="xs" variant="ghost" disabled={accountAction !== null} onClick={() => setSelected([])}>Clear</Button>
          <Button size="xs" variant="secondary" disabled={accountAction !== null || selectedRows.every(checking)} onClick={() => void checkAccounts(selectedRows)}>{accountAction === "bulk-check" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}Check selected ({selectedRows.length})</Button>
          <Button size="xs" variant="dangerGhost" disabled={accountAction !== null} onClick={() => openRemoval(selectedRows)}><Trash2 className="h-3.5 w-3.5" />Delete selected ({selectedRows.length})</Button>
        </> : null}
        <Button size="xs" variant="secondary" disabled={!exportRows.length || exportRows.some((row) => !row.token)} onClick={() => void copy(exportRows)}><Copy className="h-3.5 w-3.5" />{selectedRows.length ? "Copy selected" : "Copy visible"}</Button>
        <Button size="xs" variant="secondary" disabled={!exportRows.length || exportRows.some((row) => !row.token)} onClick={download}><Download className="h-3.5 w-3.5" />{selectedRows.length ? "Download selected" : "Download visible"}</Button>
      </div>
    </div>
    {error ? <div role="alert" className="rotating-transfer-error m-4">{error}<Button size="xs" variant="ghost" disabled={loading} onClick={onRefresh}><RefreshCw className="h-3.5 w-3.5" />Retry</Button></div> : null}
    <div className="boost-rotating-columns" aria-hidden="true"><span>Account / token</span><span>Current order</span><span>Status</span><span>Subscription</span><span>Actions</span></div>
    <div className="boost-rotating-list" aria-busy={loading}>
      {!visible.length ? <div className="stock-empty-state"><ShieldCheck className="h-5 w-5" /><strong>{loading ? "Loading rotating stock…" : accounts.length ? "No matching accounts" : "Your rotating pool is empty"}</strong><span>{accounts.length ? "Try another status or search." : "Transfer 1 month or 3 month accounts to start delivering Rotating boosts."}</span></div> : visible.map((row) => <article key={row.id} className={`boost-rotating-row ${selected.includes(row.id) ? "is-selected" : ""}`}>
        <div className="boost-rotating-line">
          <label className="boost-rotating-account">
            <input type="checkbox" aria-label={"Select account " + row.redactedToken} checked={selected.includes(row.id)} onChange={(event) => setSelected(event.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))} />
            <span><code title={row.token || row.redactedToken}>{row.token || row.redactedToken}</code><small>2 boosts · {getRotatingSubscriptionDays(row) / 30} month · {row.history.length} previous deliveries</small></span>
          </label>
          <div className="boost-current-order">{row.orderId ? <><Link target="_blank" rel="noopener noreferrer" to={boostStockOrderLink(row.orderId)} title={row.orderId}>{row.orderId}<ArrowUpRight className="h-3.5 w-3.5" /></Link><small>{row.serverName || row.serverId || "Server pending"}</small></> : <><span>Unassigned</span><small>{row.status === "available" ? "Ready for a new order" : "No current order"}</small></>}</div>
          <div className="boost-rotating-status"><BoostStockStatus tone={statusTone(row.status)}>{labels[row.status]}</BoostStockStatus>
            <span title={row.tokenCheck?.message || (row.tokenCheck?.checkedAt ? "Checked " + formatDate(row.tokenCheck.checkedAt) : "Salta7 token check")}><BoostStockStatus tone={checkTone(row)}>{checking(row) ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />}{checkLabel(row)}</BoostStockStatus></span>
          </div>
          <div className="boost-time-left" title={row.customerEndsAt ? "Delivery ends " + formatDate(row.customerEndsAt) : "Delivery has not started"}>
            <strong>{row.customerEndsAt ? Math.max(0, Math.ceil((Date.parse(row.customerEndsAt) - Date.now()) / 86400_000)) + " days left" : "Delivery not started"}</strong>
            {row.customerEndsAt ? <small>{"Delivery ends " + new Date(row.customerEndsAt).toLocaleDateString()}</small> : null}
            <small title={row.expiresAt ? "Token subscription ends " + formatDate(row.expiresAt) : "Token subscription date is unavailable"}>{row.expiresAt ? "Token: " + Math.max(0, Math.ceil((Date.parse(row.expiresAt) - Date.now()) / 86400_000)) + " days left" : "Token: date unavailable"}</small>
          </div>
          <div className="boost-row-actions community-member-row-actions">
            <Button size="icon-sm" className="stock-row-action" variant="ghost" disabled={!row.token} aria-label={"Copy account " + row.redactedToken} title="Copy token" onClick={() => void copy([row])}><Copy className="h-3.5 w-3.5" /></Button>
            <Button size="icon-sm" className="stock-row-action stock-row-action-details" variant="ghost" aria-label={"Account details and history for " + row.redactedToken} aria-controls={`boost-details-${row.id}`} title="View account details" aria-expanded={expanded === row.id} onClick={() => setExpanded(expanded === row.id ? null : row.id)}><Eye className="h-3.5 w-3.5" /></Button>
            <span title="Check token with Salta7 · 5 checks per token daily"><Button size="icon-sm" className="stock-row-action" variant="ghost" disabled={accountAction !== null || checking(row)} aria-label={"Check token " + row.redactedToken} onClick={() => void checkAccounts([row])}>
              {accountAction === row.id || checking(row) ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            </Button></span>
            <span title="Remove from Rotating stock"><Button size="icon-sm" className="stock-row-action" variant="dangerGhost" disabled={accountAction !== null} aria-label={"Remove " + row.redactedToken + " from Rotating stock"} onClick={() => openRemoval([row])}><Trash2 className="h-3.5 w-3.5" /></Button></span>
          </div>
        </div>
        {expanded === row.id ? <div id={`boost-details-${row.id}`} className="boost-account-drawer">
          <div className="boost-rotating-details">
            <div><small>Token check · Salta7</small><strong>{checkLabel(row)}</strong><span>{row.tokenCheck?.message || (row.tokenCheck?.checkedAt ? "Checked " + formatDate(row.tokenCheck.checkedAt) : "5 checks per token daily")}</span></div>
            {row.tokenCheck?.nitro != null ? <div><small>Nitro</small><strong>{row.tokenCheck.nitro ? "Active" : "None"}</strong><span>{row.tokenCheck.nitroDays != null ? row.tokenCheck.nitroDays + " days left" : "—"}</span></div> : null}
            {row.tokenCheck?.boostFree != null ? <div><small>Free boost slots</small><strong>{row.tokenCheck.boostFree}</strong><span>At the last token check</span></div> : null}
            {row.tokenCheck?.lockType ? <div><small>Verification required</small><strong>{row.tokenCheck.lockType}</strong></div> : null}
            <div><small>Current assignment</small><strong>{row.serverName || row.serverId || "Unassigned"}</strong>{row.orderId ? <Link target="_blank" rel="noopener noreferrer" className="boost-order-link" to={boostStockOrderLink(row.orderId)}>Open order <ArrowUpRight className="h-3.5 w-3.5" /></Link> : <span>No order assigned</span>}</div>
            <div><small>Customer period ends</small><strong>{formatDate(row.customerEndsAt)}</strong><span>{row.startedAt ? "Started " + formatDate(row.startedAt) : "Delivery has not started"}</span></div>
            <div><small>Subscription ends</small><strong>{row.expiresAt ? formatDate(row.expiresAt) : "Date unavailable"}</strong><span>2 boosts per delivery</span></div>

          </div>
          <div className="boost-assignment-history"><strong>{row.history.length} previous assignments</strong>{row.history.length ? row.history.map((entry, index) => <div key={index}><strong>{entry.serverName || "Previous assignment"}</strong>{entry.orderId ? <Link target="_blank" rel="noopener noreferrer" className="boost-order-link" to={boostStockOrderLink(entry.orderId)}>{entry.orderId}<ArrowUpRight className="h-3.5 w-3.5" /></Link> : null}<span>{formatDate(entry.startedAt)} → {formatDate(entry.customerEndsAt)}</span><small>Released {formatDate(entry.releasedAt)}</small></div>) : <p>No previous assignments yet.</p>}</div>
        </div> : null}
      </article>)}
    </div>
    {removalTargets ? <RotatingStockRemoveDialog count={removalTargets.length} accountLabel={removalTargets.length === 1 ? removalTargets[0].redactedToken : undefined} onConfirm={removeAccounts} onClose={() => setRemovalTargets(null)} /> : null}
    {adding ? createPortal(<div className="confirm-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) setAdding(false);
    }}>
      <div ref={dialogRef} className="confirm-modal add-tokens-modal rotating-stock-modal" role="dialog" aria-modal="true" aria-labelledby="rotating-dialog-title" aria-describedby="rotating-dialog-description" aria-busy={busy}>
        <span className="confirm-modal-icon is-success" aria-hidden="true"><ArrowRightLeft className="h-5 w-5" /></span>
        <p className="app-kicker text-[var(--app-accent)]">Stock</p>
        <h2 id="rotating-dialog-title">Move from {sourceDuration} month stock</h2>
        <p id="rotating-dialog-description">Moves accounts to reusable stock with custom delivery periods. The {subscriptionDays}-day subscription starts when accounts are transferred to Rotating stock. Supports up to {subscriptionDays - ROTATING_BUFFER_DAYS}-day deliveries with the 3-day buffer.</p>
        <form className="mt-5 grid gap-5" onSubmit={(event) => { event.preventDefault(); void move(); }}>
          <div className="grid gap-2">
            <span className="field-label">Source stock</span>
            <div className="stock-duration-filter" role="group" aria-label="Source stock duration">
              {([1, 3] as const).map(duration => <button key={duration} type="button" disabled={busy} aria-pressed={sourceDuration === duration} className={sourceDuration === duration ? "is-active" : undefined} onClick={() => { setSourceDuration(duration); setCount(1); setActionError(""); }}>{duration} month<span>{duration === 1 ? availableOneMonth : availableThreeMonth}</span></button>)}
            </div>
          </div>
          <div className="onliner-bulk-help rotating-transfer-summary">
            <span><strong>{sourceDuration} month stock</strong><code>{availableSource} accounts</code></span>
            <span><strong>Moving</strong><code>{validCount ? count : 0} accounts · {validCount ? count * 2 : 0} boosts</code></span>
            <span><strong>Stock after move</strong><code>{validCount ? availableSource - count : availableSource} accounts</code></span>
          </div>
          <label className="grid gap-2">
            <span className="field-label">Accounts to move</span>
            <Input autoFocus required disabled={busy} type="number" min={1} max={moveLimit} step={1} aria-describedby="rotating-count-help" value={count || ""} onChange={(event) => setCount(Number(event.target.value))} />
            <span id="rotating-count-help" className="text-xs text-[var(--app-muted)]">{moveLimit ? `Choose 1–${moveLimit} accounts from your available ${sourceDuration} month inventory.` : `No accounts available in ${sourceDuration} month stock.`}</span>
          </label>
          {actionError ? <p role="alert" className="rotating-transfer-error">{actionError}</p> : null}
          <div className="confirm-modal-actions">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setAdding(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !validCount}>
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />}
              {busy ? "Moving…" : "Move to rotating stock"}
            </Button>
          </div>
        </form>
      </div>
    </div>, document.body) : null}
  </section>;
}
