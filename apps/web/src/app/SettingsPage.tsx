import { AppVersion } from "@stream3/contracts";
import {
  ArrowUpRight,
  Braces,
  Monitor,
  Moon,
  Settings2,
  Sun,
} from "lucide-react";
import { DocumentPage, DocumentSection } from "../ui/DocumentPage";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";
import { Wordmark } from "../ui/Wordmark";
import { SegmentedControl } from "../ui/SegmentedControl";
import { Keycap } from "../ui/Keycap";
import { WorkspaceChooser } from "./WorkspaceChooser";
import type { WorkspaceControls } from "./preferences";

export function SettingsPage({
  theme,
  onTheme,
  onOpenValues,
  onSetup,
  preferences,
  onPreferences,
}: WorkspaceControls & {
  theme: string;
  onTheme: (value: string) => void;
  onOpenValues: () => void;
  onSetup: () => void;
}) {
  return (
    <DocumentPage title="Settings">
      <DocumentSection
        title="Appearance"
        icon={<Monitor size={17} />}
        status={
          <SegmentedControl
            label="Theme"
            value={theme}
            onValueChange={onTheme}
            options={[
              {
                value: "dark",
                label: (
                  <>
                    <Moon size={14} /> Dark
                  </>
                ),
              },
              {
                value: "light",
                label: (
                  <>
                    <Sun size={14} /> Light
                  </>
                ),
              },
            ]}
          />
        }
      >
        <Text tone="muted">
          Use{" "}
          <Keycap>
            {navigator.platform.startsWith("Mac") ? "⌘ K" : "Ctrl K"}
          </Keycap>{" "}
          to jump to a page, connection or overlay.
        </Text>
      </DocumentSection>
      <DocumentSection
        title="Workspace choices"
        icon={<Settings2 size={17} />}
        description="Personalize Home and your sidebar on this device. All tools remain available."
        status={
          preferences?.includes("native") && (
            <Button variant="secondary" onClick={onSetup}>
              Review setup <ArrowUpRight size={14} />
            </Button>
          )
        }
      >
        <WorkspaceChooser
          preferences={preferences}
          onPreferences={onPreferences}
        />
      </DocumentSection>
      <DocumentSection
        title="Variables and metrics"
        icon={<Braces size={17} />}
        description="Manage shared values in Automations."
        status={
          <Button variant="secondary" onClick={onOpenValues}>
            Open values <ArrowUpRight size={14} />
          </Button>
        }
      />
      <DocumentSection
        title="About stream3"
        description={`Version ${AppVersion}`}
        status={<Wordmark theme={theme} width={90} />}
      >
        <Text tone="muted">
          Closing this window leaves the local host running.
        </Text>
      </DocumentSection>
    </DocumentPage>
  );
}
