import { defineCatalog } from "../automation-catalog-core";
import { defineFieldEvent } from "../automation-event-fields";
import { integrationConnectionFields } from "./shared-fields";
export const integrationsAutomationEvents = defineCatalog({
  "streamelements:streamelements.connected": defineFieldEvent({
    source: "streamelements",
    event: "streamelements.connected",
    visibility: "public",
    delivery: "durable",
    fields: integrationConnectionFields,
    presets: [
      {
        placement: { root: "streamelements", group: "events" },
        key: "streamelements.connected",
        label: "Connected",
        event: "streamelements.connected",
        source: "streamelements",
      },
    ],
  }),
  "streamelements:streamelements.disconnected": defineFieldEvent({
    source: "streamelements",
    event: "streamelements.disconnected",
    visibility: "public",
    delivery: "durable",
    fields: integrationConnectionFields,
    presets: [
      {
        placement: { root: "streamelements", group: "events" },
        key: "streamelements.disconnected",
        label: "Disconnected",
        event: "streamelements.disconnected",
        source: "streamelements",
      },
    ],
  }),
  "streamlabs:streamlabs.connected": defineFieldEvent({
    source: "streamlabs",
    event: "streamlabs.connected",
    visibility: "public",
    delivery: "durable",
    fields: integrationConnectionFields,
    presets: [
      {
        placement: { root: "streamlabs", group: "events" },
        key: "streamlabs.connected",
        label: "Connected",
        event: "streamlabs.connected",
        source: "streamlabs",
      },
    ],
  }),
  "streamlabs:streamlabs.disconnected": defineFieldEvent({
    source: "streamlabs",
    event: "streamlabs.disconnected",
    visibility: "public",
    delivery: "durable",
    fields: integrationConnectionFields,
    presets: [
      {
        placement: { root: "streamlabs", group: "events" },
        key: "streamlabs.disconnected",
        label: "Disconnected",
        event: "streamlabs.disconnected",
        source: "streamlabs",
      },
    ],
  }),
});
