import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, TriangleAlert } from "lucide-react";
import { Button } from "./ui/button";

export function MonitorDelayWarningDialog({ memberCount, delayLabel, busy = false, confirmDisabled = false, onConfirm, onClose }: {
  memberCount: number; delayLabel: string; busy?: boolean; confirmDisabled?: boolean;
  onConfirm: () => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.current?.showModal();
    cancel.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);
  function close() { if (!busy) dialog.current?.close(); }
  return createPortal(<dialog ref={dialog} className="confirm-modal fixed inset-0 m-auto max-h-[calc(100dvh-32px)] max-w-[calc(100vw-32px)] overflow-y-auto text-[var(--app-text)] backdrop:bg-[var(--app-overlay-bg)] backdrop:backdrop-blur-md"
    role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description ${id}-risk ${id}-acceptance`} aria-busy={busy}
    onClose={onClose} onCancel={event => { if (busy) event.preventDefault(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
    }}>
    <span className="confirm-modal-icon" aria-hidden="true"><TriangleAlert className="h-5 w-5" /></span>
    <p className="app-kicker text-[var(--app-danger)]">Orders over 250 members</p>
    <h2 id={`${id}-title`}>Discord restriction warning</h2>
    <p><strong>{memberCount.toLocaleString("en-US")} members · {delayLabel}</strong></p>
    <p id={`${id}-description`}>A join delay is mandatory for all member orders to help reduce the risk of Discord restrictions.</p>
    <p id={`${id}-risk`}>Please keep in mind that new or inactive servers are at a higher risk of being subject to temporary restrictions on Discord.</p>
    <p id={`${id}-acceptance`}>If you set the delay time to a value lower than recommended, you accept this risk, and we are not responsible for any restrictions imposed on your server.</p>
    <div className="confirm-modal-actions flex-wrap">
      <Button ref={cancel} type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
      <Button type="button" disabled={busy || confirmDisabled} onClick={() => { if (!busy && !confirmDisabled) onConfirm(); }}>
        {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
        {busy ? "Updating…" : "I understand, update delay"}
      </Button>
    </div>
  </dialog>, document.body);
}
