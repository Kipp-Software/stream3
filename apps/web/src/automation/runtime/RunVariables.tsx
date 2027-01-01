import { useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { AutomationRun } from "@stream3/contracts";
import { Input } from "../../ui/Field";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { Section } from "../../ui/Section";
import { colors, space } from "../../ui/tokens.stylex";
import { filterRunVariables, inspectRunVariables } from "./run-variables";
const pageSize = 50;
export function RunVariables({ run }: { run: AutomationRun }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const rows = useMemo(() => inspectRunVariables(run), [run]);
  const matches = useMemo(
    () => filterRunVariables(rows, search),
    [rows, search],
  );
  const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  return (
    <Section title="Variables" hint={`${rows.length}`} open={false}>
      <Input
        aria-label="Search run variables"
        placeholder="Search name, value, type or step…"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setPage(0);
        }}
      />
      <Text size="small" tone="muted">
        Recorded values by step and scope.
      </Text>
      <ul aria-label="Recorded run variables">
        {matches
          .slice(currentPage * pageSize, (currentPage + 1) * pageSize)
          .map((row) => (
            <li
              key={row.id}

              {...stylex.props(styles.variable)}
            >
              <div {...stylex.props(styles.row)}>
                <code title={row.name} {...stylex.props(styles.name)}>
                  {row.name}
                </code>
                <span {...stylex.props(styles.kind)}>{row.kind}</span>
              </div>
              {JSON.stringify(row.value).length > 160 ? (
                <Section
                  variant="item"
                  open={false}
                  title={
                    <code {...stylex.props(styles.value)}>
                      {JSON.stringify(row.value).slice(0, 160)}…
                    </code>
                  }
                >
                  <code {...stylex.props(styles.value)}>
                    {JSON.stringify(row.value, null, 2)}
                  </code>
                </Section>
              ) : (
                <code {...stylex.props(styles.value)}>
                  {JSON.stringify(row.value)}
                </code>
              )}
              <Text size="small" tone="muted">
                {row.source}
              </Text>
            </li>
          ))}
      </ul>
      {!matches.length && (
        <Text size="small" tone="muted">
          {rows.length ? "No matching variables." : "No recorded variables."}
        </Text>
      )}
      {matches.length > pageSize && (
        <div {...stylex.props(styles.row)}>
          <Button
            size="small"
            variant="quiet"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous
          </Button>
          <Text size="small" tone="muted">
            {currentPage * pageSize + 1}–
            {Math.min((currentPage + 1) * pageSize, matches.length)} of{" "}
            {matches.length}
          </Text>
          <Button
            size="small"
            variant="quiet"
            disabled={currentPage === lastPage}
            onClick={() => setPage(currentPage + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </Section>
  );
}
const styles = stylex.create({
  variable: {
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
    paddingBlock: space.sm,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
    minWidth: 0,
  },
  row: { display: "flex", alignItems: "center", gap: space.md, minWidth: 0 },
  name: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    flex: 1,
    minWidth: 0,
    fontSize: 12,
  },
  kind: { fontSize: 11, color: colors["--muted"], flexShrink: 0 },
  value: { fontSize: 12, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
});
