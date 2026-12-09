import { Clipboard, Color, Icon, Image, LaunchType, launchCommand, MenuBarExtra, showHUD } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import { captureContext } from "./lib/ai";
import { useTupleJson } from "./lib/hooks";
import { presenceOption } from "./lib/presence";
import { presenceIcon } from "./lib/presence-icon";
import {
  addToCall,
  getActiveCall,
  classifyError,
  hangUpCall,
  listSidebars,
  muteCall,
  startCapture,
  stopCapture,
  stopWebcam,
  unmuteCall,
} from "./lib/tuple";
import {
  callPeople,
  CallViewParticipant,
  Contact,
  currentSidebarGroup,
  sidebarGroupLabel,
  TupleErrorKind,
} from "./lib/types";

export default function ActiveCallMenuBar() {
  const call = usePromise(getActiveCall, [], { onError: () => {} });
  const callError = call.error ? classifyError(call.error) : undefined;
  const noActiveCall = callError?.kind === TupleErrorKind.NoActiveCall;
  const realError = callError && !noActiveCall ? callError : undefined;
  const activeCall = callError ? undefined : call.data;

  const contacts = useTupleJson<Contact[]>(["contacts", "list", "--status", "online"], {
    execute: Boolean(activeCall),
  });
  const sidebars = usePromise((callId: string) => listSidebars(callId), [activeCall?.call_id ?? ""], {
    execute: Boolean(activeCall?.presence),
    onError: () => {},
  });

  if (realError) {
    return (
      <MenuBarExtra isLoading={call.isLoading} icon={{ source: Icon.Warning, tintColor: Color.Red }} tooltip="Tuple">
        <MenuBarExtra.Item title={realError.message} />
        <MenuBarExtra.Item title="Refresh" icon={Icon.ArrowClockwise} onAction={call.revalidate} />
      </MenuBarExtra>
    );
  }

  if (!activeCall) {
    return (
      <MenuBarExtra isLoading={call.isLoading} icon={Icon.VideoDisabled} tooltip="Tuple — no active call">
        <MenuBarExtra.Item title="No Active Call" />
      </MenuBarExtra>
    );
  }

  const others = callPeople(activeCall.participants);
  const onlineContacts = contacts.data ?? [];
  const presence = presenceOption(activeCall.presence);
  const location =
    !sidebars.error && sidebars.data?.call_id === activeCall.call_id
      ? currentSidebarGroup(sidebars.data.groups)
      : undefined;

  return (
    <MenuBarExtra
      isLoading={call.isLoading}
      icon={{ source: Icon.Video, tintColor: Color.Green }}
      title={memberSummary(others)}
      tooltip="Tuple — in a call"
    >
      {others.length > 0 && (
        <MenuBarExtra.Section title="In a Call">
          {others.map((person, index) => (
            <MenuBarExtra.Item
              key={person.id || person.email || index}
              title={personName(person)}
              icon={
                person.avatar_url
                  ? { source: person.avatar_url, mask: Image.Mask.Circle, fallback: Icon.Person }
                  : Icon.Person
              }
            />
          ))}
        </MenuBarExtra.Section>
      )}
      <MenuBarExtra.Section>
        <MenuBarExtra.Item
          title={activeCall.muted ? "Unmute" : "Mute"}
          icon={activeCall.muted ? Icon.MicrophoneDisabled : Icon.Microphone}
          onAction={() => runAction(activeCall.muted ? unmuteCall : muteCall, call.revalidate)}
        />
        <MenuBarExtra.Item
          title={activeCall.transcribing ? "Stop Capture" : "Start Capture"}
          icon={activeCall.transcribing ? Icon.Stop : Icon.SpeechBubble}
          onAction={() => runAction(activeCall.transcribing ? stopCapture : startCapture, call.revalidate)}
        />
        <MenuBarExtra.Item
          title="Stop Webcam"
          icon={Icon.VideoDisabled}
          onAction={() =>
            runAction(async () => {
              await stopWebcam(activeCall.call_id);
              await showHUD("Asked Tuple to stop your webcam");
            }, call.revalidate)
          }
        />
        {presence && (
          <MenuBarExtra.Item
            title={`Presence: ${presence.title}`}
            subtitle="Change Presence…"
            icon={presenceIcon(presence.value)}
            onAction={() => launchCommand({ name: "change-presence", type: LaunchType.UserInitiated })}
          />
        )}
        {location && (
          <MenuBarExtra.Item
            title={`Location: ${sidebarGroupLabel(location)}`}
            subtitle="Manage Sidebars…"
            icon={location.is_main ? Icon.House : Icon.TwoPeople}
            onAction={() => launchCommand({ name: "manage-sidebars", type: LaunchType.UserInitiated })}
          />
        )}
        {presence && !location && !sidebars.isLoading && (
          <MenuBarExtra.Item
            title="Location Unavailable"
            icon={Icon.Warning}
            onAction={() => launchCommand({ name: "manage-sidebars", type: LaunchType.UserInitiated })}
          />
        )}
        <AddPersonSubmenu contacts={onlineContacts} onChange={call.revalidate} />
        <MenuBarExtra.Item
          title="Copy AI Context"
          icon={Icon.Clipboard}
          onAction={() => copyCallContext(activeCall.call_id)}
        />
        <MenuBarExtra.Item
          title="Leave Call"
          icon={Icon.PhoneRinging}
          onAction={() => runAction(hangUpCall, call.revalidate)}
        />
      </MenuBarExtra.Section>
    </MenuBarExtra>
  );
}

/** Online contacts the user can add to the current call. */
function AddPersonSubmenu({ contacts, onChange }: { contacts: Contact[]; onChange: () => void }) {
  if (contacts.length === 0) {
    return null;
  }

  return (
    <MenuBarExtra.Submenu title="Add Person" icon={Icon.AddPerson}>
      {contacts.map((contact) => (
        <MenuBarExtra.Item
          key={contact.id}
          title={contact.full_name}
          icon={
            contact.avatar_url
              ? { source: contact.avatar_url, mask: Image.Mask.Circle, fallback: Icon.Person }
              : Icon.Person
          }
          onAction={() => runAction(() => addToCall(contact.email), onChange)}
        />
      ))}
    </MenuBarExtra.Submenu>
  );
}

/** Copy an AI prompt describing the active call. Reached only from the in-call menu, so no idle guard. */
async function copyCallContext(callId: string) {
  try {
    const prompt = await captureContext(callId);
    await Clipboard.copy(prompt);
    await showHUD("Copied call context for AI");
  } catch (error) {
    await showFailureToast(error, { title: "Could Not Copy Call Context" });
  }
}

async function runAction(action: () => Promise<void>, onChange: () => void) {
  try {
    await action();
    onChange();
  } catch (error) {
    await showFailureToast(error, { title: "Tuple Action Failed" });
  }
}

function personName(person: CallViewParticipant): string {
  return person.name || person.email || "Participant";
}

function memberSummary(people: CallViewParticipant[]): string | undefined {
  if (people.length === 0) {
    return undefined;
  }
  const [first] = people;
  const name = first.name || first.email || "In call";
  return people.length === 1 ? name : `${name} +${people.length - 1}`;
}
