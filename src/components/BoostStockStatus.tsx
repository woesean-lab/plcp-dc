import { useId, useState, type ReactNode } from "react";
import { Badge, badgeVariants } from "./ui/badge";

export function BoostStockStatus({ tone = "neutral", children }: { tone?: "neutral" | "success" | "accent" | "danger"; children: ReactNode }) {
  return <Badge variant={tone === "success" ? "success" : tone === "danger" ? "destructive" : tone === "accent" ? "default" : "outline"}>{children}</Badge>;
}

export function BoostTokenSubmissionBadge({ preview, provider, token }: { preview: string; provider: "Salta7" | "Dcord"; token?: string }) {
  const tokenId = useId();
  const [visible, setVisible] = useState(false);
  if (token) {
    const action = `${visible ? "Hide" : "Show"} token sent to ${provider}`;
    return <>
      <button type="button" className={badgeVariants({ variant: "secondary", className: "boost-token-submission-toggle" })}
        title={action} aria-label={action} aria-expanded={visible} aria-controls={tokenId}
        onClick={() => setVisible(shown => !shown)}>
        Token sent · {preview}
      </button>
      <code id={tokenId} className="boost-token-submission-value" hidden={!visible}>{visible ? token : null}</code>
    </>;
  }
  return <Badge variant="secondary" title={`${provider} accepted the request with only the Discord token as account data`}>
    Token sent · {preview}<span className="sr-only"> to {provider}</span>
  </Badge>;
}

export const boostStockOrderLink = (orderId: string) => `/orders?uniqid=${encodeURIComponent(orderId)}&provider=dcord`;
