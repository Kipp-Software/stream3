import type { RewardCounterProvider } from "@stream3/contracts";
import { SegmentedControl } from "../ui/SegmentedControl";
import { PlatformIcon } from "../ui/PlatformIcon";
export const resourceNames = {
  twitch: "Twitch",
  kick: "Kick",
  "twitch-power-up": "Twitch Bits",
};
const options = [
  {
    value: "twitch",
    label: (
      <>
        <PlatformIcon platform="twitch" size={12} decorative />
        Twitch
      </>
    ),
  },
  {
    value: "kick",
    label: (
      <>
        <PlatformIcon platform="kick" size={12} decorative />
        Kick
      </>
    ),
  },
  { value: "twitch-power-up", label: "Bits power-ups" },
] as const;

export function RewardResourceTabs(props: {
  value: RewardCounterProvider;
  disabled?: boolean;
  onValueChange: (value: RewardCounterProvider) => void;
}) {
  return <SegmentedControl label="Provider" options={options} {...props} />;
}
