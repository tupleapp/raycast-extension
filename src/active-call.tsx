import { Clipboard, Color, Icon, Image, LaunchType, launchCommand, MenuBarExtra, showHUD } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import { captureContext } from "./lib/ai";
import { useTupleJson } from "./lib/hooks";
import { presenceOptions, presenceOption } from "./lib/presence";
import { presenceIcon } from "./lib/presence-icon";
import {
  addToCall,
  getActiveCall,
  classifyError,
  hangUpCall,
  joinSidebar,
  leaveSidebar,
  listSidebars,
  muteCall,
  setCallPresence,
  startCapture,
  stopCapture,
  stopWebcam,
  unmuteCall,
} from "./lib/tuple";
import {
  callPeople,
  CallPresence,
  CallViewParticipant,
  Contact,
  currentSidebarGroup,
  sidebarGroupName,
  sidebarPersonName,
  SidebarList,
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
        <PresenceSubmenu current={activeCall.presence} onChange={call.revalidate} />
        <SidebarSubmenu
          list={sidebars.error ? undefined : sidebars.data}
          onChange={() => {
            sidebars.revalidate();
            call.revalidate();
          }}
        />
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

/** Presence controls appear only when Tuple's state says this team room call supports them. */
function PresenceSubmenu({ current, onChange }: { current: CallPresence | undefined; onChange: () => void }) {
  const currentOption = presenceOption(current);
  if (!currentOption) return null;

  return (
    <MenuBarExtra.Submenu title={`Presence: ${currentOption.title}`} icon={presenceIcon(currentOption.value)}>
      {presenceOptions.map((option) => {
        const selected = option.value === currentOption.value;
        return (
          <MenuBarExtra.Item
            key={option.value}
            title={option.title}
            subtitle={selected ? `Current — ${option.description}` : option.description}
            icon={presenceIcon(option.value)}
            onAction={() =>
              runAction(async () => {
                await setCallPresence(option.value);
                await showHUD(option.hud);
              }, onChange)
            }
          />
        );
      })}
    </MenuBarExtra.Submenu>
  );
}

/** Sidebar movement appears only on team room calls whose Tuple build exposes groups. */
function SidebarSubmenu({ list, onChange }: { list: SidebarList | undefined; onChange: () => void }) {
  if (!list) return null;
  const current = currentSidebarGroup(list.groups);
  if (!current) return null;

  return (
    <MenuBarExtra.Submenu
      title={`Location: ${current.is_main ? "Main" : sidebarGroupName(current)}`}
      icon={current.is_main ? Icon.House : Icon.TwoPeople}
    >
      {list.groups.map((group) => {
        const selected = group.id === current.id;
        const members = group.members.map((person) => (person.is_self ? "You" : sidebarPersonName(person)));
        const subtitle = `${selected ? "Current — " : ""}${members.join(", ") || "No one"}`;
        return (
          <MenuBarExtra.Item
            key={group.id}
            title={sidebarGroupName(group)}
            subtitle={subtitle}
            icon={group.is_main ? Icon.House : Icon.TwoPeople}
            onAction={() => {
              if (selected) return;
              runAction(async () => {
                if (group.is_main) {
                  await leaveSidebar();
                  await showHUD("Back in Main");
                } else {
                  await joinSidebar(group.id);
                  await showHUD(`Joined ${sidebarGroupName(group)}`);
                }
              }, onChange);
            }}
          />
        );
      })}
      <MenuBarExtra.Item
        title="Manage Sidebars…"
        icon={Icon.Pencil}
        onAction={() => launchCommand({ name: "manage-sidebars", type: LaunchType.UserInitiated })}
      />
    </MenuBarExtra.Submenu>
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
