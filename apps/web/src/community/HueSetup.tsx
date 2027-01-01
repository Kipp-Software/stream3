import { useState, useEffect, useRef } from "react";
import {
  privateBridgeAddress,
  type ApiInput,
  type ApiOutput,
  type CommunityConfiguration,
  type HueCertificate,
  type HueResource,
} from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import { Text } from "../ui/Text";
import { CheckboxField } from "../ui/Checkbox";
import { Button } from "../ui/Button";
import { Field, Input } from "../ui/Field";
import { OperationError } from "../ui/OperationError";
import { ActionGroup } from "../ui/ActionGroup";
import type { SettingsDraft } from "./CommunitySettings";

type Offer = ApiOutput<"/api/community-settings/hue-connect">;
export type HueDraft = {
  address: string;
  certificate?: HueCertificate;
  approved?: boolean;
  offer?: Offer;
  selected?: readonly string[];
} | null;
export function hueApproval(
  pending: HueDraft | undefined,
): ApiInput<"/api/community-settings/save">["hue"] {
  if (pending === null) return null;
  if (
    !pending?.offer ||
    !pending.selected?.length ||
    pending.selected.length > 64 ||
    !pending.approved ||
    pending.address !== pending.certificate?.address
  )
    return;
  return { ticket: pending.offer.ticket, selected: pending.selected };
}
export function pendingHue(
  configuration: CommunityConfiguration,
  draft: SettingsDraft | null,
) {
  return (
    !!configuration.hue &&
    draft?.hue !== undefined &&
    hueApproval(draft.hue) === undefined
  );
}
function label(row: HueResource) {
  return row.kind === "switch"
    ? row.name + " · Button " + row.button
    : row.name +
        " · " +
        (row.color ? "Color light" : row.dimming ? "Dimmable light" : "Light");
}
export function HueSetup({
  configuration,
  draft,
  disabled,
  client,
  edit,
}: {
  configuration: CommunityConfiguration;
  draft: SettingsDraft | null;
  disabled: boolean;
  client: Stream3Client;
  edit: (draft: SettingsDraft | null) => void;
}) {
  const pending = draft?.hue;
  const [probe, setProbe] = useState<{
    draft: typeof pending;
    busy?: boolean;
    error?: string;
  }>();
  const active = probe?.draft === pending ? probe : undefined;
  const busy = !!active?.busy;
  const error = active?.error;
  const [addresses, setAddresses] = useState<readonly string[]>([]);
  const [query, setQuery] = useState("");
  const latest = useRef(draft);
  useEffect(() => {
    latest.current = draft;
  }, [draft]);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => controller.current?.abort();
  }, [pending]);
  const device = configuration.hue;
  if (!device) return null;
  const { binding } = device;
  const address = pending?.address ?? binding?.address ?? "";
  const certificate = pending?.certificate;
  const catalog = pending?.offer?.catalog.resources;
  const selected = pending?.selected ?? [];
  const locked = disabled || busy;
  const update = (hue: HueDraft) => {
    const current = latest.current;
    edit({
      ...current,
      revision: configuration.revision,
      values: current?.values ?? configuration.values,
      secrets: current?.secrets ?? {},
      hue,
    });
  };
  const request = async (
    action: "discover" | "inspect" | "pair" | "refresh",
  ) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const { signal } = abort;
    const owner = {
      appId: configuration.appId,
      expectedRevision: configuration.revision,
    };
    setProbe({ draft: pending, busy: true });
    let failure: string | undefined;
    try {
      if (action === "discover") {
        const reply = await client.request(
          "/api/community-settings/hue-discover",
          owner,
          { signal },
        );
        if (signal.aborted) return;
        setAddresses(reply.addresses);
        if (!reply.addresses.length)
          failure = "No bridges found. Enter the address manually.";
      } else if (action === "inspect") {
        const reply = await client.request(
          "/api/community-settings/hue",
          { ...owner, address },
          { signal },
        );
        if (!signal.aborted) update({ address, certificate: reply });
      } else {
        if (action === "pair" && (!certificate || !pending?.approved)) return;
        const offer = await client.request(
          "/api/community-settings/hue-connect",
          {
            ...owner,
            connection:
              action === "pair" && certificate
                ? { type: "pair", certificate }
                : { type: "refresh" },
          },
          { signal },
        );
        if (signal.aborted) return;
        const choices =
          action === "refresh" ? binding?.resources.map((r) => r.id) : [];
        setQuery("");
        update({
          address,
          certificate: action === "pair" ? certificate : binding,
          approved: true,
          offer,
          selected: offer.catalog.resources
            .filter((row) => choices?.includes(row.id))
            .map((row) => row.id),
        });
      }
    } catch (cause) {
      if (!signal.aborted)
        failure =
          cause instanceof Error
            ? cause.message
            : "Could not contact Hue. Check the bridge and try again.";
    } finally {
      if (!signal.aborted) setProbe({ draft: pending, error: failure });
    }
  };
  return (
    <>
      <Text size="small">Philips Hue · local HTTPS</Text>
      {binding && (
        <Text size="small" tone="muted">
          {pending === null ? "Disconnects on save" : "Approved"} ·{" "}
          {binding.address} · {binding.resources.map(label).join(", ")}
        </Text>
      )}
      {pending !== null && (
        <>
          <Field
            label="Hue bridge address"
            layout="row"
            error={
              address && !privateBridgeAddress(address)
                ? "Use a private IPv4 address without a port."
                : undefined
            }
          >
            <Input
              placeholder="192.168.1.42"
              value={address}
              maxLength={15}
              disabled={disabled}
              onChange={(e) => update({ address: e.target.value.trim() })}
            />
          </Field>
          <Text size="small" tone="muted">
            Enter the local address or use Philips Hue discovery. Discovery
            contacts discovery.meethue.com.
          </Text>
          <ActionGroup>
            <Button
              size="small"
              disabled={locked}
              onClick={() => void request("discover")}
            >
              Find bridges
            </Button>
            <Button
              size="small"
              disabled={locked || !privateBridgeAddress(address)}
              onClick={() => void request("inspect")}
            >
              Inspect bridge
            </Button>
            {binding && (
              <>
                <Button
                  size="small"
                  disabled={locked || address !== binding.address}
                  onClick={() => void request("refresh")}
                >
                  Refresh devices
                </Button>
                <Button
                  size="small"
                  variant="quiet"
                  disabled={disabled}
                  onClick={() => update(null)}
                >
                  Disconnect bridge
                </Button>
              </>
            )}
          </ActionGroup>
          {!!addresses.length && (
            <ActionGroup>
              {addresses.map((ip) => (
                <Button
                  key={ip}
                  size="small"
                  disabled={locked}
                  onClick={() => {
                    setAddresses([]);
                    update({ address: ip });
                  }}
                >
                  {ip}
                </Button>
              ))}
            </ActionGroup>
          )}
          {error && <OperationError message={error} />}
          {pending && certificate && (
            <>
              <Text size="small">
                {certificate.identity} · SHA-256{" "}
                {certificate.fingerprint.match(/.{1,8}/g)?.join(" ")}
              </Text>
              <CheckboxField
                label={
                  "I verified the certificate for " +
                  address +
                  " on a trusted network"
                }
                checked={!!pending.approved}
                disabled={locked}
                onCheckedChange={(approved) =>
                  update({ address, certificate, approved })
                }
              />
              {pending.approved && !catalog && (
                <>
                  <Text size="small" tone="muted">
                    Press the physical link button, then pair within 30 seconds.
                    Pairing creates a bridge key. Only saved devices are
                    available to this plugin.
                  </Text>
                  <ActionGroup>
                    <Button
                      size="small"
                      disabled={locked}
                      onClick={() => void request("pair")}
                    >
                      Pair bridge
                    </Button>
                  </ActionGroup>
                </>
              )}
              {catalog && (
                <>
                  <Text size="small">
                    Allow control of selected lights and events from selected
                    buttons. Save within 10 minutes. {selected.length} of 64
                    selected.
                  </Text>
                  {catalog.length > 8 && (
                    <Field label="Filter devices" layout="row">
                      <Input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </Field>
                  )}
                  {catalog
                    .filter((row) =>
                      label(row)
                        .toLowerCase()
                        .includes(query.trim().toLowerCase()),
                    )
                    .map((row) => {
                      const checked = selected.includes(row.id);
                      return (
                        <CheckboxField
                          key={row.id}
                          label={label(row) + " · " + row.id.slice(-8)}
                          checked={checked}
                          disabled={
                            locked || (!checked && selected.length >= 64)
                          }
                          onCheckedChange={(on) =>
                            update({
                              ...pending,
                              selected: on
                                ? [...selected, row.id]
                                : selected.filter((id) => id !== row.id),
                            })
                          }
                        />
                      );
                    })}
                </>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
