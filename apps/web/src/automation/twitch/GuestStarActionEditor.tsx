import { useRef } from "react";
import {
  twitchGuestStarRequiredScopes,
  twitchGuestStarActionError,
  type AccountConnection,
  type TwitchGuestStarOperation,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { GuestStarSlotField } from "./GuestStarSlotField";
import {
  GuestStarFlagField,
  GuestStarNumberField,
} from "./GuestStarPatchFields";
import { automationForm } from "../form.styles";
const layouts = [
  "TILED_LAYOUT",
  "SCREENSHARE_LAYOUT",
  "HORIZONTAL_LAYOUT",
  "VERTICAL_LAYOUT",
] as const;
export function GuestStarActionEditor({
  operation: op,
  change,
  accounts,
}: {
  operation: TwitchGuestStarOperation;
  change: (operation: TwitchGuestStarOperation) => void;
  accounts: readonly AccountConnection[];
}) {
  const account = accounts.find((account) => account.provider === "twitch");
  const previousDestination = useRef<number | string>(
    op.type === "guest-star-slot-update" ? (op.destinationSlot ?? "") : "",
  );
  const read =
    op.type === "guest-star-settings-get" ||
    op.type === "guest-star-session-get" ||
    op.type === "guest-star-invites-get";
  const channelOnly =
    op.type === "guest-star-session-create" ||
    op.type === "guest-star-session-end" ||
    op.type === "guest-star-settings-update";
  const scopes = twitchGuestStarRequiredScopes(op);
  const login = (value: string, onChange: (value: string) => void) => (
    <Field label="User login" layout="row" xstyle={automationForm.field}>
      <TemplateInput
        label="Guest login"
        value={value}
        maxLength={2000}
        onChange={onChange}
      />
    </Field>
  );
  const controls = () => {
    switch (op.type) {
      case "guest-star-slot-assign":
        return (
          <>
            {login(op.userLogin, (userLogin) => change({ ...op, userLogin }))}
            <GuestStarSlotField
              label="Guest slot"
              value={op.slot}
              change={(slot) => change({ ...op, slot })}
              assignment
            />
          </>
        );
      case "guest-star-session-create":
        return null;
      case "guest-star-session-end":
        return null;
      case "guest-star-invite-send":
        return (
          <>
            {login(op.userLogin, (userLogin) => change({ ...op, userLogin }))}
          </>
        );
      case "guest-star-invite-delete":
        return (
          <>
            {login(op.userLogin, (userLogin) => change({ ...op, userLogin }))}
          </>
        );
      case "guest-star-slot-delete":
        return (
          <>
            {login(op.userLogin, (userLogin) => change({ ...op, userLogin }))}
            <GuestStarSlotField
              label="Guest slot"
              value={op.slot}
              change={(slot) => change({ ...op, slot })}
            />
          </>
        );
      case "guest-star-slot-update":
        return (
          <>
            <GuestStarSlotField
              label="Source slot"
              value={op.sourceSlot}
              change={(sourceSlot) => change({ ...op, sourceSlot })}
            />
            <Field
              label="Destination"
              layout="row"
              xstyle={automationForm.field}
            >
              <Select
                aria-label="Destination mode"
                value={
                  op.destinationSlot === undefined ? "unspecified" : "explicit"
                }
                options={[
                  { value: "unspecified", label: "Unspecified" },
                  { value: "explicit", label: "Exact slot" },
                ]}
                onValueChange={(mode) => {
                  if (op.destinationSlot !== undefined)
                    previousDestination.current = op.destinationSlot;
                  const { destinationSlot: _destination, ...rest } = op;
                  change(
                    mode === "unspecified"
                      ? rest
                      : {
                          ...rest,
                          destinationSlot: previousDestination.current,
                        },
                  );
                }}
              />
            </Field>
            {op.destinationSlot !== undefined ? (
              <GuestStarSlotField
                label="Destination slot"
                value={op.destinationSlot}
                change={(destinationSlot) => change({ ...op, destinationSlot })}
              />
            ) : null}
          </>
        );
      case "guest-star-settings-update": {
        const flag = (
          key:
            | "isModeratorSendLiveEnabled"
            | "isBrowserSourceAudioEnabled"
            | "regenerateBrowserSources",
          value: boolean | undefined,
        ) => {
          const next = { ...op };
          if (value === undefined) delete next[key];
          else next[key] = value;
          change(next);
        };
        return (
          <>
            <GuestStarFlagField
              label="Moderator live control"
              value={op.isModeratorSendLiveEnabled}
              change={(value) => flag("isModeratorSendLiveEnabled", value)}
            />
            <GuestStarNumberField
              label="Slot count"
              value={op.slotCount}
              change={(value) => {
                const next = { ...op };
                if (value === undefined) delete next.slotCount;
                else next.slotCount = value;
                change(next);
              }}
            />
            <GuestStarFlagField
              label="Browser source audio"
              value={op.isBrowserSourceAudioEnabled}
              change={(value) => flag("isBrowserSourceAudioEnabled", value)}
            />
            <Field
              label="Group layout"
              layout="row"
              xstyle={automationForm.field}
            >
              <Select
                aria-label="Group layout"
                value={op.groupLayout ?? "unchanged"}
                options={[
                  { value: "unchanged", label: "Unchanged" },
                  ...layouts.map((value) => ({
                    value,
                    label:
                      value === "TILED_LAYOUT"
                        ? "Tiled"
                        : value === "SCREENSHARE_LAYOUT"
                          ? "Screen share"
                          : value === "HORIZONTAL_LAYOUT"
                            ? "Horizontal"
                            : "Vertical",
                  })),
                ]}
                onValueChange={(value) => {
                  const next = { ...op };
                  if (value === "unchanged") delete next.groupLayout;
                  else {
                    const layout = layouts.find((layout) => layout === value);
                    if (!layout) return;
                    next.groupLayout = layout;
                  }
                  change(next);
                }}
              />
            </Field>
            <GuestStarFlagField
              label="Regenerate browser sources"
              enabledLabel="Regenerate"
              disabledLabel="Do not regenerate"
              unchangedLabel="Unspecified"
              value={op.regenerateBrowserSources}
              change={(value) => flag("regenerateBrowserSources", value)}
            />
            {op.regenerateBrowserSources === true && (
              <Text as="output" size="small" tone="warning">
                Regeneration immediately invalidates existing Guest Star browser
                sources. Replace their URLs afterward. This action does not
                return replacement links or update existing sources.
              </Text>
            )}
          </>
        );
      }
      case "guest-star-slot-settings-update": {
        const flag = (
          key: "isAudioEnabled" | "isVideoEnabled" | "isLive",
          value: boolean | undefined,
        ) => {
          const next = { ...op };
          if (value === undefined) delete next[key];
          else next[key] = value;
          change(next);
        };
        return (
          <>
            <GuestStarSlotField
              label="Guest slot"
              value={op.slot}
              change={(slot) => change({ ...op, slot })}
            />
            <GuestStarFlagField
              label="Allow audio"
              value={op.isAudioEnabled}
              change={(value) => flag("isAudioEnabled", value)}
            />
            <GuestStarFlagField
              label="Allow video"
              value={op.isVideoEnabled}
              change={(value) => flag("isVideoEnabled", value)}
            />
            <GuestStarFlagField
              label="Live in browser sources"
              value={op.isLive}
              change={(value) => flag("isLive", value)}
            />
            <GuestStarNumberField
              label="Volume"
              value={op.volume}
              change={(value) => {
                const next = { ...op };
                if (value === undefined) delete next.volume;
                else next.volume = value;
                change(next);
              }}
            />
          </>
        );
      }
      case "guest-star-settings-get":
        return null;
      case "guest-star-session-get":
        return null;
      case "guest-star-invites-get":
        return null;
    }
  };
  const invalid = twitchGuestStarActionError(op);
  return (
    <>
      {controls()}
      {invalid && (
        <Text as="output" size="small" tone="warning">
          {invalid}
        </Text>
      )}

      {account?.status === "connected" &&
        !scopes.some((scope) => account.scopes.includes(scope)) && (
          <Text as="output" size="small" tone="warning">
            Update Twitch permissions in Connections for Guest Star{" "}
            {channelOnly
              ? "broadcaster manage"
              : read
                ? "read or manage"
                : "manage"}{" "}
            access.
          </Text>
        )}
    </>
  );
}
