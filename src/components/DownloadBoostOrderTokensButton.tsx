import { Download } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "./ui/button";

export function DownloadBoostOrderTokensButton({ orderId, tokens }: {
  orderId: string;
  tokens: readonly string[];
}) {
  const availableTokens = tokens
    .map(token => token.replace(/^(?:recovered\|\s*)+/i, "").trim())
    .filter(token => token && token !== "***" && !/^.{4}\.\.\..{6}$/.test(token));

  function download() {
    if (!availableTokens.length) return;
    const blob = new Blob([`${availableTokens.join("\n")}\n`], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `boost-${orderId}-tokens.txt`;
    document.body.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
      URL.revokeObjectURL(url);
    }
    if (availableTokens.length < tokens.length) {
      toast.success(`${availableTokens.length} tokens exported. ${tokens.length - availableTokens.length} unavailable.`);
    }
  }

  return <Button className="member-log-action-button" type="button" variant="secondary" size="xs"
    disabled={!availableTokens.length} onClick={download}>
    <Download className="h-3.5 w-3.5" aria-hidden="true" />Download all tokens
  </Button>;
}
