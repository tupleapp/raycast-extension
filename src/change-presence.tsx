import { Action, ActionPanel, Icon, List, showHUD } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import { useState } from "react";
import { TupleErrorEmptyView } from "./lib/empty-state";
import { presenceOption, presenceOptions, type PresenceOption } from "./lib/presence";
import { presenceIcon } from "./lib/presence-icon";
import { getActiveCall, setCallPresence } from "./lib/tuple";

export default function ChangePresence() {
  const call = usePromise(getActiveCall, [], { onError: () => {} });
  const [setting, setSetting] = useState(false);
  const activeCall = call.error ? undefined : call.data;
  const currentOption = presenceOption(activeCall?.presence);

  async function setPresence(option: PresenceOption) {
    if (setting) return;
    setSetting(true);
    try {
      await setCallPresence(option.value);
      await showHUD(option.hud);
      call.revalidate();
    } catch (error) {
      await showFailureToast(error, { title: `Could Not Set Presence to ${option.title}` });
    } finally {
      setSetting(false);
    }
  }

  return (
    <List isLoading={call.isLoading || setting} searchBarPlaceholder="Choose your Tuple presence">
      {activeCall && currentOption && (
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
                    <Action title="Refresh Presence" icon={Icon.ArrowClockwise} onAction={call.revalidate} />
                  </ActionPanel>
                }
              />
            );
          })}
        </List.Section>
      )}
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
