import { useId, useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

export function BoostStockStatus({ tone = "neutral", children }: { tone?: "neutral" | "success" | "accent" | "danger"; children: ReactNode }) {
  return <Badge variant={tone === "success" ? "success" : tone === "danger" ? "destructive" : tone === "accent" ? "default" : "outline"}>{children}</Badge>;
}

export function BoostTokenSubmissionBadge({ preview, provider, token }: { preview: string; provider: "Salta7" | "Dcord"; token?: string }) {
  const tokenId = useId();
  const [visible, setVisible] = useState(false);
  if (token) {
    const action = `${visible ? "Hide" : "Show"} token sent to ${provider}`;
    const VisibilityIcon = visible ? EyeOff : Eye;
    return <>
      <Button type="button" variant="secondary" size="xs" className="member-log-action-button"
        aria-label={action} aria-expanded={visible} aria-controls={tokenId}
        onClick={() => setVisible(shown => !shown)}>
        <VisibilityIcon className="h-3.5 w-3.5" aria-hidden="true" />
        Token sent · {preview}
      </Button>
      <code id={tokenId} hidden={!visible}
        className="ui-input mt-2 block rounded-xl border px-3.5 py-2 text-xs leading-relaxed select-text [overflow-wrap:anywhere]">
        {visible ? token : null}
      </code>
    </>;
  }
  return <Badge variant="secondary" title={`${provider} accepted the request with only the Discord token as account data`}>
    Token sent · {preview}<span className="sr-only"> to {provider}</span>
  </Badge>;
}

export const boostStockOrderLink = (orderId: string) => `/orders?uniqid=${encodeURIComponent(orderId)}&provider=dcord`;
