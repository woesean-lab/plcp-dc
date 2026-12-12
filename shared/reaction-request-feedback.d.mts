export function getReactionRequestFeedback(request?: { assignments?: Array<{
  reactionState?: unknown; reactionDetails?: unknown; reactionUpdatedAt?: unknown; reactionCompletedAt?: unknown;
}> }): { pendingMessage?: string; pendingWarning?: boolean; lastProgressAt?: string; failureMessages?: string[] };
