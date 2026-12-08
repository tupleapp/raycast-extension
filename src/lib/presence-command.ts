import { showHUD } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";
import { presenceOption } from "./presence";
import { getStateSummary, setCallPresence } from "./tuple";
import { CallPresence } from "./types";

/** Build the no-view command for one presence so users can bind each mode to its own Raycast hotkey. */
export function presenceCommand(presence: CallPresence) {
  const option = presenceOption(presence);
  if (!option) throw new Error(`Unknown Tuple presence: ${presence}`);

  return async function SetPresence() {
    try {
      const state = await getStateSummary();
      if (!state.in_call || !state.call) {
        await showHUD("No active call");
        return;
      }
      await setCallPresence(presence);
      await showHUD(option.hud);
    } catch (error) {
      await showFailureToast(error, { title: `Could Not Set Presence to ${option.title}` });
    }
  };
}
