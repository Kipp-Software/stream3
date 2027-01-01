import { useState, type RefObject } from "react";
import * as stylex from "@stylexjs/stylex";
import { Radio } from "lucide-react";
import {
  destinationReadiness,
  formatLabels,
  type AccountConnection,
  type Destination,
} from "@stream3/contracts";
import {
  Popover,
  PopoverTrigger,
  PopoverPanel,
  PopoverFooter,
} from "../ui/Popover";
import { Button } from "../ui/Button";
import { colors, space, shape, type } from "../ui/tokens.stylex";
import { PlatformIcon } from "./shared";

export function GoLiveReview({
  destinations,
  accounts,
  disabled,
  pending,
  fallbackFocus,
  onStart,
  onChoose,
}: {
  destinations: Destination[];
  accounts: readonly AccountConnection[];
  disabled: boolean;
  pending: boolean;
  fallbackFocus?: RefObject<HTMLButtonElement | null>;
  onStart: () => Promise<boolean>;
  onChoose: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const reviewed = destinations.map((destination) => ({
    destination,
    problem: destinationReadiness(destination, accounts),
  }));
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          setOpen(next);
          setFailed(false);
        }
      }}
    >
      <PopoverTrigger
        render={<Button size="small" variant="primary" disabled={disabled} />}
      >
        <Radio size={13} /> Go live
      </PopoverTrigger>
      {/* A replacement snapshot unmounts the open review and its trigger.
          Ordinary dismissals keep the popover's default focus behavior. */}
      <PopoverPanel
        title="Go live destinations"
        showHeader={false}
        width={340}
        finalFocus={open ? fallbackFocus : undefined}
      >
        <div {...stylex.props(styles.body)}>
          <strong>Stream from the built-in engine</strong>
          <p {...stylex.props(styles.caption)}>
            {destinations.length
              ? `${destinations.length} destination${destinations.length === 1 ? "" : "s"} selected`
              : "Choose a destination to go live. Link an account or enter a custom stream URL."}
          </p>
          {reviewed.map(({ destination, problem }) => (
            <div key={destination.id} {...stylex.props(styles.row)}>
              <span {...stylex.props(styles.icon)}>
                {destination.kind === "account" ? (
                  <PlatformIcon platform={destination.provider} />
                ) : (
                  <Radio size={16} />
                )}
              </span>
              <div {...stylex.props(styles.content)}>
                <strong {...stylex.props(styles.name)} title={destination.name}>
                  {destination.name}
                </strong>
                <span {...stylex.props(styles.detail)}>
                  {formatLabels[destination.feed]}
                </span>
                {destination.kind === "account" &&
                  destination.provider === "youtube" &&
                  destination.youtube && (
                    <span {...stylex.props(styles.detail)}>
                      {`${destination.youtube.privacy} · ${destination.youtube.title} · ${destination.youtube.madeForKids ? "Made for kids" : "Not made for kids"}`}
                    </span>
                  )}
                {problem && (
                  <span {...stylex.props(styles.failure)}>
                    {problem} in Destinations.
                  </span>
                )}
              </div>
            </div>
          ))}
          {failed && (
            <p role="alert" {...stylex.props(styles.failure)}>
              Could not start the broadcast. Check the stream status before
              retrying.
            </p>
          )}
        </div>
        <PopoverFooter>
          <Button
            variant="quiet"
            size="small"
            disabled={pending}
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
          {destinations.length ? (
            <Button
              variant="primary"
              size="small"
              loading={pending}
              disabled={
                disabled || reviewed.some(({ problem }) => problem !== null)
              }
              onClick={async () => {
                setFailed(false);
                if (await onStart()) setOpen(false);
                else setFailed(true);
              }}
            >
              <Radio size={13} /> Start broadcast
            </Button>
          ) : (
            <Button
              variant="primary"
              size="small"
              disabled={disabled}
              onClick={() => {
                setOpen(false);
                onChoose();
              }}
            >
              Choose destinations
            </Button>
          )}
        </PopoverFooter>
      </PopoverPanel>
    </Popover>
  );
}
const styles = stylex.create({
  body: {
    paddingBlock: space.md,
    paddingInline: space.md,
    overflowY: "auto",
    minHeight: 0,
  },
  caption: {
    marginBlock: space.sm,
    marginInline: space.md,
    fontSize: type.label,
    color: colors["--muted"],
  },
  row: {
    display: "flex",
    alignItems: "flex-start",
    gap: space.md,
    paddingBlock: space.md,
    paddingInline: space.md,
    borderRadius: shape.control,
  },
  icon: {
    width: 22,
    height: 20,
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    minWidth: 0,
    flex: 1,
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
  },
  name: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: type.body,
    fontWeight: 500,
  },
  detail: {
    fontSize: type.label,
    color: colors["--muted"],
    overflowWrap: "anywhere",
  },
  failure: { fontSize: type.label, color: colors["--danger"] },
});
