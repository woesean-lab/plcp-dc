import { LoaderCircle, Shuffle } from "lucide-react";
import { Button } from "./ui/button";

export function BoostStockShuffleButton({ count, busy = false, disabled = false, onShuffle }: {
  count: number; busy?: boolean; disabled?: boolean; onShuffle: () => void;
}) {
  return <Button type="button" size="xs" variant="secondary" disabled={disabled || busy || count < 2}
    title="Shuffle selected stock tokens and save their delivery order" onClick={onShuffle}>
    {busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />}
    {busy ? "Shuffling…" : "Shuffle stock"}
  </Button>;
}
