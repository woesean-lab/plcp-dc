import { Badge } from "./ui/badge";
import type { DiscordGuildChecks as GuildChecks } from "../lib/discord";

export function DiscordGuildChecks({ ageRestricted, joinApplicationEnabled }: GuildChecks) {
  const ageLabel = ageRestricted === null ? "Server age restriction unknown"
    : ageRestricted ? "18+ server" : "Server age restriction off";
  const applicationLabel = joinApplicationEnabled === null ? "Join application status unknown"
    : joinApplicationEnabled ? "Server join application open" : "Server join application closed";

  return <div className="flex flex-wrap gap-2" role="status" aria-label="Server checks">
    <Badge variant={ageRestricted ? "destructive" : "secondary"}>{ageLabel}</Badge>
    <Badge variant="secondary">{applicationLabel}</Badge>
  </div>;
}
