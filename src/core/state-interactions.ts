import type { ResolvedSourceInteraction } from "../vtypes/interactions.js";
import type { SourceSpan } from "../vtypes/modules.js";
import type {
  SourceStateDiscovery,
  StateSourceInteraction,
} from "../vtypes/states.js";

function key(span: SourceSpan): string {
  return JSON.stringify([span.file, span.start, span.end]);
}

/** Link only direct source calls; indirect effects are not resolved. */
export function attachStateUpdates(
  interactions: readonly ResolvedSourceInteraction[],
  discovery: SourceStateDiscovery,
): readonly StateSourceInteraction[] {
  const updates = new Map(
    discovery.updates.map((update) => [key(update.origin), update]),
  );
  return interactions.map((interaction) => ({
    ...interaction,
    stateUpdates:
      interaction.calls === null
        ? null
        : interaction.calls.flatMap((call) => {
            const update = updates.get(key(call.origin));
            return update ? [update] : [];
          }),
  }));
}
