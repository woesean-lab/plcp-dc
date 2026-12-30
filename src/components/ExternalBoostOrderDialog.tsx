import { useEffect, useState } from "react";
import { BotSettingsDialog } from "./BotSettingsDialog";
import { MacBoostsDeliveryDialog } from "./MacBoostsDeliveryDialog";
import { SolarixDeliveryResult } from "./SolarixDeliveryResult";
import { Button } from "./ui/button";
import { getMacBoostsDelivery, type MacBoostsReceipt } from "../lib/macboosts";
import { getSolarixDelivery, type SolarixReceipt } from "../lib/solarix-aio";
import type { ExternalBoostOrder } from "../types";

export type ExternalBoostReceipt =
  | { provider: "solarix"; receipt: SolarixReceipt }
  | { provider: "macboosts"; receipt: MacBoostsReceipt };

export async function readExternalBoostReceipt(order: ExternalBoostOrder, signal: AbortSignal): Promise<ExternalBoostReceipt> {
  const { provider } = order.externalBoost;
  return provider === "solarix"
    ? { provider, receipt: await getSolarixDelivery(order.uniqid, signal) }
    : { provider, receipt: await getMacBoostsDelivery(order.uniqid, signal) };
}

export function ExternalBoostOrderDialog({ order, onClose, readReceipt = readExternalBoostReceipt }: {
  order: ExternalBoostOrder; onClose: () => void; readReceipt?: typeof readExternalBoostReceipt;
}) {
  const [result, setResult] = useState<ExternalBoostReceipt | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const check = () => { setError(""); setRevision((current) => current + 1); };

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const data = await readReceipt(order, AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]));
        if (controller.signal.aborted) return;
        if (data.receipt.id !== order.uniqid) throw new Error("The saved result does not match this order.");
        setResult(data);
        setError("");
        if (data.receipt.status === "running") timer = setTimeout(() => void poll(), 4_000);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load the saved result.");
      }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [order, readReceipt, revision]);

  if (order.externalBoost.provider === "macboosts") return <MacBoostsDeliveryDialog
    receipt={result?.provider === "macboosts" ? result.receipt : null}
    error={error} onClose={onClose} onCheck={check} />;

  const receipt = result?.provider === "solarix" ? result.receipt : null;
  return <BotSettingsDialog title="SolarixAIO · Delivery" onClose={onClose}>
    <div className="settings-card-body solarix-body">
      <SolarixDeliveryResult receipt={receipt} error={error} />
      {error ? <div className="settings-load-error app-panel-soft" role="alert">{error}</div> : null}
    </div>
    <footer className="settings-card-footer">
      <Button type="button" variant="secondary" size="sm" onClick={onClose}>Close</Button>
      {error || receipt?.status === "uncertain" ? <Button type="button" variant="secondary" size="sm" onClick={check}>Check result</Button> : null}
    </footer>
  </BotSettingsDialog>;
}
