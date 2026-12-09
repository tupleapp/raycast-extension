import { Action, ActionPanel, Icon, List, showHUD } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import { useState } from "react";
import { TupleErrorEmptyView } from "./lib/empty-state";
import { presenceOption, presenceOptions, type PresenceOption } from "./lib/presence";
import { presenceIcon } from "./lib/presence-icon";
import { getActiveCall, goBackToMain, listSidebars, setAndConfirmCallPresence } from "./lib/tuple";
import { currentSidebarGroup, sidebarGroupLabel } from "./lib/types";

export default function ChangePresence() {
  const call = usePromise(getActiveCall, [], { onError: () => {} });
  const [setting, setSetting] = useState(false);
  const activeCall = call.error ? undefined : call.data;
  const currentOption = presenceOption(activeCall?.presence);
  const sidebars = usePromise((callId: string) => listSidebars(callId), [activeCall?.call_id ?? ""], {
    execute: Boolean(currentOption),
    onError: () => {},
  });
  const list = !sidebars.error && sidebars.data?.call_id === activeCall?.call_id ? sidebars.data : undefined;
  const currentGroup = list && currentSidebarGroup(list.groups);

  async function setPresence(option: PresenceOption) {
    if (setting || !activeCall || !currentGroup?.is_main) return;
    setSetting(true);
    try {
      await setAndConfirmCallPresence(activeCall.call_id, option.value);
      await showHUD(option.hud);
    } catch (error) {
      await showFailureToast(error, { title: `Could Not Set Presence to ${option.title}` });
    } finally {
      call.revalidate();
      sidebars.revalidate();
      setSetting(false);
    }
  }

  async function returnToMain() {
    if (setting || !list) return;
    setSetting(true);
    try {
      await goBackToMain(list);
    } catch (error) {
      await showFailureToast(error, { title: "Could Not Go Back to Main" });
    } finally {
      call.revalidate();
      sidebars.revalidate();
      setSetting(false);
    }
  }

  return (
    <List isLoading={call.isLoading || sidebars.isLoading || setting} searchBarPlaceholder="Choose your Tuple presence">
      {currentOption && currentGroup?.is_main && (
        <List.Section title="Team Room Presence">
          {presenceOptions.map((option) => {
            const current = option.value === currentOption.value;
            return (
              <List.Item
                key={option.value}
                title={option.title}
                subtitle={option.description}
                icon={presenceIcon(option.value)}
                keywords={[option.value, option.title, "presence", ...(option.value === "afk" ? ["away"] : [])]}
                accessories={current ? [{ text: "Current", icon: Icon.CheckCircle }] : []}
                actions={
                  <ActionPanel>
                    <Action
                      title={current ? `Keep ${option.title}` : `Set ${option.title}`}
                      icon={presenceIcon(option.value)}
                      onAction={() => setPresence(option)}
                    />
                    <Action
                      title="Refresh Presence"
                      icon={Icon.ArrowClockwise}
                      onAction={() => {
                        call.revalidate();
                        sidebars.revalidate();
                      }}
                    />
                  </ActionPanel>
                }
              />
            );
          })}
        </List.Section>
      )}
      {currentOption && currentGroup && !currentGroup.is_main && (
        <List.Item
          title="Go Back to Main"
          subtitle={`Everyone in ${sidebarGroupLabel(currentGroup)} is present`}
          icon={Icon.House}
          actions={
            <ActionPanel>
              <Action title="Go Back to Main" icon={Icon.House} onAction={returnToMain} />
            </ActionPanel>
          }
        />
      )}
      {currentOption && sidebars.error ? (
        <TupleErrorEmptyView error={sidebars.error} onRetry={sidebars.revalidate} />
      ) : null}
      {currentOption && list && !currentGroup && !sidebars.isLoading ? (
        <List.EmptyView
          icon={Icon.Warning}
          title="Location Unavailable"
          description="Tuple didn’t report where you are. Refresh before changing presence."
          actions={
            <ActionPanel>
              <Action title="Refresh Location" icon={Icon.ArrowClockwise} onAction={sidebars.revalidate} />
            </ActionPanel>
          }
        />
      ) : null}
      {activeCall && !currentOption && !call.isLoading ? (
        <List.EmptyView
          icon={Icon.Moon}
          title="Presence Unavailable"
          description="This call does not expose presence. Presence requires a team room call and a Tuple version with call presence."
          actions={
            <ActionPanel>
              <Action title="Refresh Presence" icon={Icon.ArrowClockwise} onAction={call.revalidate} />
            </ActionPanel>
          }
        />
      ) : null}
      {call.error ? <TupleErrorEmptyView error={call.error} onRetry={call.revalidate} /> : null}
    </List>
  );
}
