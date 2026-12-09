import { showHUD } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";
import { goBackToMain, listSidebars } from "./lib/tuple";

/** Hotkey-friendly return to Main without leaving the underlying call. */
export default async function LeaveSidebar() {
  try {
    const moved = await goBackToMain(await listSidebars());
    await showHUD(moved ? "Back in Main" : "Already in Main");
  } catch (error) {
    await showFailureToast(error, { title: "Could Not Go Back to Main" });
  }
}
