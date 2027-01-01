import type { AccountProvider } from "@stream3/contracts";
import { SegmentedControl } from "./SegmentedControl";
import { PlatformIcon } from "./PlatformIcon";
export const providerNames = {
  twitch: "Twitch",
  youtube: "YouTube",
  kick: "Kick",
} as const;
export type ProviderTabsProps<P extends AccountProvider> = {
  providers: readonly P[];
  disabled?: boolean;
  label?: string;
} & (
  | {
      all: true;
      value: NoInfer<P> | "all";
      onValueChange: (value: NoInfer<P> | "all") => void;
    }
  | {
      all?: false;
      value: NoInfer<P>;
      onValueChange: (value: NoInfer<P>) => void;
    }
);
/** Callers supply connected, supported providers. Aggregate selection is explicit. */
export function ProviderTabs<P extends AccountProvider>(
  props: ProviderTabsProps<P>,
) {
  const options = props.providers.map((provider) => ({
    value: provider,
    label: (
      <>
        <PlatformIcon platform={provider} size={12} decorative />
        {providerNames[provider]}
      </>
    ),
  }));
  return props.all ? (
    <SegmentedControl<P | "all">
      label={props.label ?? "Provider"}
      value={props.value}
      disabled={props.disabled}
      options={
        props.providers.length > 1
          ? [{ value: "all", label: <>All</> }, ...options]
          : options
      }
      onValueChange={props.onValueChange}
    />
  ) : (
    <SegmentedControl<P>
      label={props.label ?? "Provider"}
      value={props.value}
      disabled={props.disabled}
      options={options}
      onValueChange={props.onValueChange}
    />
  );
}
