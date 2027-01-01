import {
  displayCommunitySettings,
  pluginRemoteMediaSummary,
  type CommunityConfiguration,
  type CommunitySettingValues,
  type InstalledPlugin,
  type PluginJson,
} from "@stream3/contracts";
import { Dialog } from "../ui/Dialog";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";
import { integrationStyles as layout } from "../ui/integration.styles";
import { AppComponentPreview } from "./AppComponentPreview";

export function SettingsPreview({
  configuration,
  values,
  plugins,
  samples,
  origin,
}: {
  configuration: CommunityConfiguration;
  values: CommunitySettingValues;
  plugins: readonly InstalledPlugin[];
  samples?: Readonly<Record<string, PluginJson>>;
  origin: string;
}) {
  return plugins.flatMap(({ manifest }) =>
    manifest.components.map((component) => {
      const bindings = Object.entries(component.inputs ?? {}).flatMap(
        ([alias, id]) => {
          const source = manifest.sources.find((s) => s.id === id);
          return source?.kind === "settings"
            ? [{ alias, keys: source.keys }]
            : [];
        },
      );
      if (!bindings.length) return null;
      const sample = samples?.[component.id];
      const data: Record<string, PluginJson> =
        sample && typeof sample === "object" && !Array.isArray(sample)
          ? { ...sample }
          : {};
      try {
        for (const { alias, keys } of bindings)
          data[alias] = displayCommunitySettings(
            configuration.fields,
            values,
            keys,
          );
      } catch {
        return (
          <Text key={component.id} size="small" tone="warning">
            Check the displayed fields to preview {component.name}.
          </Text>
        );
      }
      const remote =
        component.html && pluginRemoteMediaSummary(component.remoteMedia);
      return (
        <div key={component.id}>
          {remote && (
            <Text size="small" tone="warning">
              Preview contacts external hosts · {remote}
            </Text>
          )}
          <Dialog
            title={"Preview " + component.name}
            xstyle={layout.dialog}
            trigger={
              <Button size="small">Preview {component.name} settings</Button>
            }
          >
            <Text size="small">
              Draft settings and sample data. Saving changes the settings used
              by published components.
            </Text>
            <AppComponentPreview
              manifest={manifest}
              componentId={component.id}
              sample={data}
              origin={origin}
            />
          </Dialog>
        </div>
      );
    }),
  );
}
