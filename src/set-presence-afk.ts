import { showHUD } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";
import { getStateSummary, setAndConfirmCallPresence } from "./lib/tuple";

export default async function GoAFK() {
  try {
    const state = await getStateSummary();
    if (!state.in_call || !state.call) {
      await showHUD("No active call");
      return;
    }
    await setAndConfirmCallPresence(state.call.call_id, "afk");
    await showHUD("You’re away");
  } catch (error) {
    await showFailureToast(error, { title: "Could Not Go AFK" });
  }
}
