import * as stylex from "@stylexjs/stylex";
import { ListItemButton } from "../ui/ListItemButton";
import { EmptyState } from "../ui/EmptyState";
import { colors, space, type } from "../ui/tokens.stylex";
import { FileClock, FilePenLine } from "lucide-react";
import type { Revision, RevisionSummary } from "@stream3/contracts";

function dateHeading(timestamp: string) {
  const date = new Date(timestamp);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
  });
}

export function VersionsPanel({
  history,
  viewedVersion,
  publishedVersion,
  dirty,
  draftChanged,
  disabled,
  onSelect,
}: {
  history: readonly RevisionSummary[];
  viewedVersion: Revision | null;
  publishedVersion: number | null;
  dirty: boolean;
  draftChanged: boolean;
  disabled: boolean;
  onSelect: (version: RevisionSummary | null) => void;
}) {
  return (
    <div {...stylex.props(styles.root)}>
      <ListItemButton
        selected={!viewedVersion}
        disabled={disabled}
        aria-current={!viewedVersion ? "true" : undefined}
        onClick={() => onSelect(null)}
        leading={<FilePenLine size={15} aria-hidden="true" />}
        title="Current draft"
        description={
          dirty
            ? "Unsaved changes"
            : draftChanged
              ? "Ready to publish"
              : "Up to date"
        }
      />
      <div {...stylex.props(styles.heading)}>
        <span>Versions</span>
        <span>{history.length}</span>
      </div>
      {history.length ? (
        <>
          <p {...stylex.props(styles.hint)}>
            Preview a version. Your draft stays intact.
          </p>
          <ul
            {...stylex.props(styles.list)}
            aria-label="Versions, newest first"
          >
            {history.map((version, index) => {
              const heading = dateHeading(version.createdAt);
              const showHeading =
                index === 0 ||
                heading !== dateHeading(history[index - 1].createdAt);
              const live = version.version === publishedVersion;
              const selected = viewedVersion?.version === version.version;
              const label = version.label;
              return (
                <li key={version.version}>
                  {showHeading && (
                    <div {...stylex.props(styles.date)}>{heading}</div>
                  )}
                  <ListItemButton
                    selected={selected}
                    disabled={disabled}
                    aria-current={selected ? "true" : undefined}
                    onClick={() => onSelect(version)}
                    leading={<FileClock size={15} aria-hidden="true" />}
                    title={
                      <span
                        title={`${version.label} | ${new Date(version.createdAt).toLocaleString()}`}
                      >
                        Version {version.version}
                      </span>
                    }
                    description={label}
                    trailing={
                      <span {...stylex.props(styles.meta)}>
                        <time dateTime={version.createdAt}>
                          {new Date(version.createdAt).toLocaleTimeString([], {
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </time>
                        {live ? (
                          <span {...stylex.props(styles.status, styles.live)}>
                            <i
                              aria-hidden="true"
                              {...stylex.props(styles.dot)}
                            />
                            Published
                          </span>
                        ) : index === 0 ? (
                          <span {...stylex.props(styles.status)}>Latest</span>
                        ) : null}
                      </span>
                    }
                  />
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <EmptyState icon={<FileClock size={20} />} title="No versions">
          Publish your draft to start a version history.
        </EmptyState>
      )}
    </div>
  );
}

const styles = stylex.create({
  root: { fontSize: type.label },
  heading: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: space.xl,
    marginInline: space.sm,
    paddingTop: space.lg,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    color: colors["--muted"],
  },
  hint: {
    color: colors["--muted"],
    fontSize: type.caption,
    lineHeight: 1.5,
    marginBlock: space.sm,
    marginInline: space.sm,
  },
  list: {
    listStyle: "none",
    marginBlock: 0,
    marginInline: 0,
    paddingBlock: 0,
    paddingInline: 0,
  },
  date: {
    paddingTop: 10,
    paddingBottom: space.sm,
    paddingInline: space.sm,
    fontSize: type.caption,
    color: colors["--muted"],
  },
  meta: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    gap: 2,
  },
  status: { display: "inline-flex", alignItems: "center", gap: space.xs },
  live: { color: colors["--text"] },
  dot: {
    width: 4,
    height: 4,
    borderRadius: "50%",
    backgroundColor: colors["--accent"],
  },
});
