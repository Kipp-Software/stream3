import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { ApiOutput } from "@stream3/contracts";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { Field, Input } from "../ui/Field";
import { Text } from "../ui/Text";
import { colors, space } from "../ui/tokens.stylex";

type Row =
  ApiOutput<"/api/automations/control-options">["options"][string][number];
const pageSize = 8;
const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
export function OwnerTable({
  label,
  description,
  columns,
  choices,
  selected,
  select,
  disabled,
  error,
}: {
  label: string;
  description?: string;
  columns: readonly { key: string; label: string }[];
  choices: readonly Row[];
  selected?: Row;
  select: (row: Row) => void;
  disabled: boolean;
  error?: string;
}) {
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<{ index: number; descending: boolean }>();
  const [page, setPage] = useState(0);
  const search = filter.toLocaleLowerCase().trim();
  const rows = choices.filter((item) =>
    item.label.toLocaleLowerCase().includes(search),
  );
  if (sort)
    rows.sort(
      (a, b) =>
        collator.compare(
          a.cells?.[sort.index] ?? "",
          b.cells?.[sort.index] ?? "",
        ) * (sort.descending ? -1 : 1),
    );
  const pages = Math.ceil(rows.length / pageSize);
  const current = Math.max(0, Math.min(page, pages - 1));
  return (
    <section {...stylex.props(styles.stack)} aria-label={label}>
      <Field label={label + " *"} description={description} error={error}>
        <Input
          aria-label={"Search " + label}
          placeholder="Search rows"
          disabled={disabled}
          value={filter}
          onChange={(event) => {
            setFilter(event.currentTarget.value);
            setPage(0);
          }}
        />
      </Field>
      <div {...stylex.props(styles.viewport)}>
        <table aria-label={label} {...stylex.props(styles.table)}>
          <thead>
            <tr>
              {columns.map((column, index) => (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={
                    sort?.index === index
                      ? sort.descending
                        ? "descending"
                        : "ascending"
                      : "none"
                  }
                >
                  <Button
                    size="small"
                    variant="quiet"
                    disabled={disabled}
                    onClick={() => {
                      setSort({
                        index,
                        descending: sort?.index === index && !sort.descending,
                      });
                      setPage(0);
                    }}
                  >
                    {column.label}
                    {sort?.index === index
                      ? sort.descending
                        ? " ↓"
                        : " ↑"
                      : ""}
                  </Button>
                </th>
              ))}
              <th scope="col">Target</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .slice(pageSize * current, pageSize * (current + 1))
              .map((row) => (
                <tr key={row.value}>
                  {columns.map((column, index) => (
                    <td key={column.key} {...stylex.props(styles.cell)}>
                      {row.cells?.[index]}
                    </td>
                  ))}
                  <td {...stylex.props(styles.cell)}>
                    <Button
                      size="small"
                      aria-pressed={row.token === selected?.token}
                      aria-label={"Select " + row.label}
                      variant={
                        row.token === selected?.token ? "primary" : "secondary"
                      }
                      disabled={disabled}
                      onClick={() => select(row)}
                    >
                      {row.token === selected?.token ? "Selected" : "Select"}
                    </Button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!rows.length && (
        <Text size="small" tone="muted">
          {disabled ? "Loading rows…" : "No matching rows"}
        </Text>
      )}
      {pages > 1 && (
        <ActionGroup>
          <Button
            size="small"
            disabled={disabled || current === 0}
            onClick={() => setPage(current - 1)}
          >
            Previous
          </Button>
          <Text size="small">
            {current + 1} / {pages}
          </Text>
          <Button
            size="small"
            disabled={disabled || current + 1 === pages}
            onClick={() => setPage(current + 1)}
          >
            Next
          </Button>
        </ActionGroup>
      )}
      <Text as="output" xstyle={styles.selected} size="small" tone="muted">
        {selected
          ? "Selected · " + selected.label
          : "Choose a row to continue."}
      </Text>
    </section>
  );
}
const styles = stylex.create({
  stack: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: space.md,
    minWidth: 0,
  },
  viewport: { overflowX: "auto" },
  table: { width: "100%", textAlign: "left", borderCollapse: "collapse" },
  cell: {
    borderTopWidth: 1,
    borderTopColor: colors["--line"],
    borderTopStyle: "solid",
    paddingBlock: space.xs,
    paddingInline: space.xs,
    overflowWrap: "anywhere",
    minWidth: 70,
  },
  selected: { overflowWrap: "anywhere" },
});
