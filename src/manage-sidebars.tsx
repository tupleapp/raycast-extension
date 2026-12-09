import { Action, ActionPanel, Form, Icon, List, showToast, Toast, useNavigation } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import { useState } from "react";
import { TupleErrorEmptyView } from "./lib/empty-state";
import {
  confirmSidebarChange,
  confirmSidebarInvite,
  goBackToMain,
  inviteToSidebar,
  joinSidebar,
  listSidebars,
  setSidebarTitle,
  startSidebar,
} from "./lib/tuple";
import {
  currentSidebarGroup,
  sidebarDisambiguators,
  sidebarGroupLabel,
  sidebarGroupName,
  sidebarMemberNames,
  sidebarPeople,
  sidebarPersonName,
  SidebarGroup,
  SidebarInvite,
  SidebarList,
  SidebarPerson,
  TupleErrorKind,
} from "./lib/types";

export default function ManageSidebars() {
  const sidebars = usePromise(listSidebars, [], { onError: () => {} });
  const [acting, setActing] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string>();
  const list = sidebars.error ? undefined : sidebars.data;
  const current = list ? currentSidebarGroup(list.groups) : undefined;
  const people = list ? sidebarPeople(list.groups) : [];
  const disambiguators = list ? sidebarDisambiguators(list.groups) : undefined;

  async function refreshAndSelectCurrent() {
    const updated = await sidebars.revalidate();
    if (updated instanceof Error) return;
    const updatedCurrent = currentSidebarGroup(updated.groups);
    if (updatedCurrent) setSelectedItemId(`group-${updatedCurrent.id}`);
  }

  async function runSidebarAction(action: () => Promise<void>, success: string) {
    if (acting) return;
    setActing(true);
    try {
      await action();
      await showToast({ style: Toast.Style.Success, title: success });
    } catch (error) {
      await showFailureToast(error, { title: "Sidebar Action Failed" });
    } finally {
      await refreshAndSelectCurrent();
      setActing(false);
    }
  }

  async function joinGroup(list: SidebarList, id: number) {
    await joinSidebar(id, list.call_id);
    await confirmSidebarChange(list.call_id, id);
  }

  return (
    <List
      isLoading={sidebars.isLoading || acting}
      searchBarPlaceholder="Search sidebars or people"
      selectedItemId={selectedItemId}
    >
      {list && list.invites.length > 0 ? (
        <List.Section title="Pending Invites">
          {list.invites.map((invite) => (
            <InviteItem
              key={invite.id}
              invite={invite}
              list={list}
              onJoin={(id) => runSidebarAction(() => joinGroup(list, id), "Joined sidebar")}
            />
          ))}
        </List.Section>
      ) : null}
      {list ? (
        <List.Section title="On This Call" subtitle={people.length === 0 ? "No one else is on this call" : undefined}>
          {list.groups.map((group) => (
            <SidebarGroupItem
              key={group.id}
              callId={list.call_id}
              group={group}
              current={current?.id === group.id}
              currentGroup={current}
              people={people}
              disambiguator={disambiguators?.get(group.id)}
              revalidate={sidebars.revalidate}
              refreshAndSelectCurrent={refreshAndSelectCurrent}
              onJoin={() => runSidebarAction(() => joinGroup(list, group.id), `Joined ${sidebarGroupName(group)}`)}
              onLeave={() =>
                runSidebarAction(async () => {
                  await goBackToMain(list);
                }, "Back in Main")
              }
            />
          ))}
        </List.Section>
      ) : null}
      {sidebars.error ? <SidebarErrorView error={sidebars.error} onRetry={sidebars.revalidate} /> : null}
    </List>
  );
}

function SidebarErrorView({ error, onRetry }: { error: Error; onRetry: () => void }) {
  if ((error as { kind?: TupleErrorKind }).kind === TupleErrorKind.CapabilityUnavailable) {
    return (
      <List.EmptyView
        icon={Icon.TwoPeople}
        title="Sidebars Unavailable"
        description={error.message}
        actions={
          <ActionPanel>
            <Action title="Refresh Sidebars" icon={Icon.ArrowClockwise} onAction={onRetry} />
          </ActionPanel>
        }
      />
    );
  }
  return <TupleErrorEmptyView error={error} onRetry={onRetry} />;
}

function InviteItem({
  invite,
  list,
  onJoin,
}: {
  invite: SidebarInvite;
  list: SidebarList;
  onJoin: (id: number) => void;
}) {
  const sender = invite.sender?.user;
  const senderName = sender?.full_name || sender?.email || invite.sender?.name || "Someone";
  const sidebars = sender
    ? list.groups.filter((group) => !group.is_main && group.members.some((member) => member.id === sender.id))
    : [];
  const target = sidebars.length === 1 ? sidebars[0] : undefined;

  return (
    <List.Item
      title={`${senderName} invited you`}
      subtitle={target ? sidebarGroupLabel(target) : "Join their sidebar from the list below"}
      icon={Icon.Envelope}
      keywords={["invite", senderName, ...(target ? [sidebarGroupName(target)] : [])]}
      actions={
        target ? (
          <ActionPanel>
            <Action title="Join Their Sidebar" icon={Icon.ArrowRight} onAction={() => onJoin(target.id)} />
          </ActionPanel>
        ) : undefined
      }
    />
  );
}

function SidebarGroupItem({
  callId,
  group,
  current,
  currentGroup,
  people,
  disambiguator,
  revalidate,
  refreshAndSelectCurrent,
  onJoin,
  onLeave,
}: {
  callId: string;
  group: SidebarGroup;
  current: boolean;
  currentGroup: SidebarGroup | undefined;
  people: SidebarPerson[];
  disambiguator?: string;
  revalidate: () => void;
  refreshAndSelectCurrent: () => Promise<void>;
  onJoin: () => void;
  onLeave: () => void;
}) {
  const members = sidebarMemberNames(group);
  const invited = group.invited.map(sidebarPersonName);
  const subtitle = [
    group.is_main ? members.join(", ") || "No one" : "",
    disambiguator,
    invited.length ? `Invited: ${invited.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const inviteCandidates = currentGroup
    ? people.filter(
        (person) =>
          !currentGroup.members.some((member) => member.id === person.id) &&
          !currentGroup.invited.some((invitee) => invitee.id === person.id),
      )
    : [];

  return (
    <List.Item
      id={`group-${group.id}`}
      title={sidebarGroupLabel(group)}
      subtitle={subtitle || undefined}
      icon={group.is_main ? Icon.House : Icon.TwoPeople}
      keywords={[sidebarGroupName(group), "sidebar", group.is_main ? "main" : "group", ...members, ...invited]}
      accessories={current ? [{ text: "Current", icon: Icon.CheckCircle }] : []}
      actions={
        <ActionPanel>
          {current ? (
            group.is_main ? (
              people.length > 0 ? (
                <Action.Push
                  title="Start Sidebar"
                  icon={Icon.Plus}
                  target={<StartSidebarForm callId={callId} people={people} onComplete={refreshAndSelectCurrent} />}
                />
              ) : null
            ) : (
              <Action title="Go Back to Main" icon={Icon.House} onAction={onLeave} />
            )
          ) : group.is_main ? (
            <Action title="Go Back to Main" icon={Icon.House} onAction={onLeave} />
          ) : (
            <Action title="Join Sidebar" icon={Icon.ArrowRight} onAction={onJoin} />
          )}
          {people.length > 0 && !(current && group.is_main) ? (
            <Action.Push
              title="Start Sidebar…"
              icon={Icon.Plus}
              target={<StartSidebarForm callId={callId} people={people} onComplete={refreshAndSelectCurrent} />}
            />
          ) : null}
          {current && !group.is_main && inviteCandidates.length > 0 ? (
            <Action.Push
              title="Invite to Sidebar…"
              icon={Icon.AddPerson}
              target={
                <InviteSidebarForm
                  callId={callId}
                  groupId={group.id}
                  people={inviteCandidates}
                  onComplete={refreshAndSelectCurrent}
                />
              }
            />
          ) : null}
          {current && !group.is_main ? (
            <Action.Push
              title="Rename Sidebar…"
              icon={Icon.Pencil}
              target={<RenameSidebarForm callId={callId} group={group} onComplete={refreshAndSelectCurrent} />}
            />
          ) : null}
          <Action title="Refresh Sidebars" icon={Icon.ArrowClockwise} onAction={revalidate} />
        </ActionPanel>
      }
    />
  );
}

function StartSidebarForm({
  callId,
  people,
  onComplete,
}: {
  callId: string;
  people: SidebarPerson[];
  onComplete: () => void;
}) {
  const { pop } = useNavigation();
  const [submitting, setSubmitting] = useState(false);

  return (
    <Form
      navigationTitle="Start Sidebar"
      isLoading={submitting}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Start Sidebar"
            icon={Icon.Plus}
            onSubmit={async (values: { person: string; title: string }) => {
              const person = people.find((candidate) => String(candidate.id) === values.person);
              if (!person) return;
              if (values.title.trim().length > 60) {
                await showToast({ style: Toast.Style.Failure, title: "Sidebar titles are limited to 60 characters" });
                return;
              }
              setSubmitting(true);
              try {
                const title = values.title.trim();
                const groupId = await startSidebar(person.email, title || undefined, callId);
                await confirmSidebarChange(callId, groupId, title || undefined);
                await showToast({
                  style: Toast.Style.Success,
                  title: "Sidebar started",
                });
                pop();
                onComplete();
              } catch (error) {
                await showFailureToast(error, { title: "Could Not Start Sidebar" });
                onComplete();
              } finally {
                setSubmitting(false);
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.Description text="Move into a new sidebar and invite someone on the call. You both stay on the call." />
      <Form.Dropdown id="person" title="Person" defaultValue={String(people[0]?.id ?? "")}>
        {people.map((person) => (
          <Form.Dropdown.Item
            key={`${person.id}-${person.session_id ?? "self"}`}
            value={String(person.id)}
            title={sidebarPersonName(person)}
          />
        ))}
      </Form.Dropdown>
      <Form.TextField id="title" title="Title" placeholder="Optional sidebar title" />
    </Form>
  );
}

function InviteSidebarForm({
  callId,
  groupId,
  people,
  onComplete,
}: {
  callId: string;
  groupId: number;
  people: SidebarPerson[];
  onComplete: () => void;
}) {
  const { pop } = useNavigation();
  const [submitting, setSubmitting] = useState(false);

  return (
    <Form
      navigationTitle="Invite to Sidebar"
      isLoading={submitting}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Invite to Sidebar"
            icon={Icon.AddPerson}
            onSubmit={async (values: { person: string }) => {
              const person = people.find((candidate) => String(candidate.id) === values.person);
              if (!person) return;
              setSubmitting(true);
              try {
                if (currentSidebarGroup((await listSidebars(callId)).groups)?.id !== groupId) {
                  throw new Error("You are no longer in that sidebar. Refresh and try again.");
                }
                await inviteToSidebar(person.email, callId);
                await confirmSidebarInvite(callId, groupId, person.id);
                await showToast({
                  style: Toast.Style.Success,
                  title: `${sidebarPersonName(person)} invited to your sidebar`,
                });
                pop();
                onComplete();
              } catch (error) {
                await showFailureToast(error, { title: "Could Not Invite to Sidebar" });
                onComplete();
              } finally {
                setSubmitting(false);
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.Description text="Invite someone already on the call to your current sidebar." />
      <Form.Dropdown id="person" title="Person" defaultValue={String(people[0]?.id ?? "")}>
        {people.map((person) => (
          <Form.Dropdown.Item
            key={`${person.id}-${person.session_id ?? "self"}`}
            value={String(person.id)}
            title={sidebarPersonName(person)}
          />
        ))}
      </Form.Dropdown>
    </Form>
  );
}

function RenameSidebarForm({
  callId,
  group,
  onComplete,
}: {
  callId: string;
  group: SidebarGroup;
  onComplete: () => void;
}) {
  const { pop } = useNavigation();
  const [submitting, setSubmitting] = useState(false);

  return (
    <Form
      navigationTitle={`Rename ${sidebarGroupName(group)}`}
      isLoading={submitting}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save Sidebar Title"
            icon={Icon.Check}
            onSubmit={async (values: { title: string }) => {
              const title = values.title.trim();
              if (title.length > 60) {
                await showToast({ style: Toast.Style.Failure, title: "Sidebar titles are limited to 60 characters" });
                return;
              }
              setSubmitting(true);
              try {
                if (currentSidebarGroup((await listSidebars(callId)).groups)?.id !== group.id) {
                  throw new Error("You are no longer in that sidebar. Refresh and try again.");
                }
                await setSidebarTitle(title, callId);
                await confirmSidebarChange(callId, group.id, title);
                await showToast({
                  style: Toast.Style.Success,
                  title: title ? `Sidebar titled “${title}”` : "Sidebar title cleared",
                });
                pop();
                onComplete();
              } catch (error) {
                await showFailureToast(error, { title: "Could Not Rename Sidebar" });
                onComplete();
              } finally {
                setSubmitting(false);
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.Description text="The title is shown to everyone on the call. Leave it empty to clear the title." />
      <Form.TextField id="title" title="Title" defaultValue={group.title} placeholder="Optional sidebar title" />
    </Form>
  );
}
