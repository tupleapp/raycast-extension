import { showHUD } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";
import { leaveSidebar, listSidebars } from "./lib/tuple";
import { currentSidebarGroup } from "./lib/types";

/** Hotkey-friendly return to Main without leaving the underlying call. */
export default async function LeaveSidebar() {
  try {
    const list = await listSidebars();
    const current = currentSidebarGroup(list.groups);
    if (!current) {
      throw new Error("Tuple did not report which sidebar you're in.");
    }
    if (current.is_main) {
      await showHUD("Already in Main");
      return;
    }
    await leaveSidebar();
    await showHUD("Back in Main");
  } catch (error) {
    await showFailureToast(error, { title: "Could Not Go Back to Main" });
  }
}
