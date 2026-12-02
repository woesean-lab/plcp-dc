import { RotateCcw } from "lucide-react";
import { Button } from "./ui/button";

export function BoostHumanizerRetryButton({ count, running = false, disabled = false, onRetry }: {
  count: number;
  running?: boolean;
  disabled?: boolean;
  onRetry: () => void;
}) {
  if (!count && !running) return null;
  return <Button className="member-log-action-button" type="button" variant="secondary" size="xs"
    onClick={onRetry} disabled={disabled || running || count < 1} aria-busy={running}
    title="Retry only failed Humanizer accounts using the saved package.">
    <RotateCcw className={`h-3.5 w-3.5 ${running ? "animate-spin" : ""}`} aria-hidden="true" />
    {running ? "Retrying failed..." : `Retry failed (${count})`}
  </Button>;
}
