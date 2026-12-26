import type { ReactNode } from "react";
import { Badge } from "./ui/badge";

export function BoostStockStatus({ tone = "neutral", children }: { tone?: "neutral" | "success" | "accent" | "danger"; children: ReactNode }) {
  return <Badge variant={tone === "success" ? "success" : tone === "danger" ? "destructive" : tone === "accent" ? "default" : "outline"}>{children}</Badge>;
}

export function BoostTokenSubmissionBadge({ preview, provider }: { preview: string; provider: "Salta7" | "Dcord" }) {
  return <Badge variant="secondary" title={`${provider} accepted the request with only the Discord token as account data`}>
    Token sent · {preview}<span className="sr-only"> to {provider}</span>
  </Badge>;
}

export const boostStockOrderLink = (orderId: string) => `/orders?uniqid=${encodeURIComponent(orderId)}&provider=dcord`;
