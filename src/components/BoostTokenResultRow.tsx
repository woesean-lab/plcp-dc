import { useEffect, useRef, useState, type ReactNode } from "react";
import "./BoostTokenResultRow.css";

export function BoostTokenResultRow({ replacementKey, state, children }: {
  replacementKey: string;
  state: "success" | "pending" | "error";
  children: ReactNode;
}) {
  const previousReplacement = useRef(replacementKey);
  const [transitioning, setTransitioning] = useState(false);
  useEffect(() => {
    if (previousReplacement.current === replacementKey) return;
    previousReplacement.current = replacementKey;
    if (!replacementKey) return;
    setTransitioning(true);
    const timer = window.setTimeout(() => setTransitioning(false), 240);
    return () => window.clearTimeout(timer);
  }, [replacementKey]);

  return <div className="public-token-result-row boost-token-result-row" data-result={state} data-replacement={transitioning || undefined}>
    {children}
  </div>;
}
