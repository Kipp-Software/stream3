import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { X } from "lucide-react";
import type { Stream3Client } from "@stream3/client";
import type {
  LocalUserGroupsFilter,
  LocalUserGroupList,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { SearchPicker } from "../../ui/SearchPicker";
import { space } from "../../ui/tokens.stylex";
import { automationForm } from "../form.styles";
export function RandomUserGroupsField({
  client,
  active,
  value,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  value: LocalUserGroupsFilter;
  change: (value: LocalUserGroupsFilter) => void;
}) {
  const [groups, setGroups] = useState<LocalUserGroupList | null>(null),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  const [remembered, setRemembered] = useState<readonly string[]>([]);
  if (value.mode !== "all" && remembered !== value.names)
    setRemembered(value.names);
  const selected = value.mode === "all" ? remembered : value.names;
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], value.mode) ||
    !Object.is(previousInputs[3], refresh)
  ) {
    setPreviousInputs([client, active, value.mode, refresh]);
    setGroups(null);
    setError("");
  }
  useEffect(() => {
    const controller = new AbortController();

    if (active && value.mode !== "all")
      void client
        .request("/api/user-groups/list", {}, { signal: controller.signal })
        .then(
          (value) => {
            if (!controller.signal.aborted) setGroups(value);
          },
          () => {
            if (!controller.signal.aborted)
              setError(
                "Group discovery is unavailable. Saved selections are retained.",
              );
          },
        );
    return () => controller.abort();
  }, [client, active, value.mode, refresh]);
  return (
    <>
      <Field label="Groups" layout="row" xstyle={automationForm.field}>
        <Select
          aria-label="Groups"
          value={value.mode}
          options={[
            { value: "all", label: "All users" },
            { value: "include", label: "Only selected groups" },
            { value: "exclude", label: "Exclude selected groups" },
          ]}
          onValueChange={(mode) => {
            if (mode !== "all" && mode !== "include" && mode !== "exclude")
              return;
            change(mode === "all" ? { mode } : { mode, names: selected });
          }}
        />
      </Field>
      {value.mode !== "all" && (
        <>
          <Field label="Add group" layout="row" xstyle={automationForm.field}>
            <SearchPicker
              label="Choose random-user group"
              disabled={selected.length >= 20}
              searchLabel="Search local groups"
              fallback="Choose a group"
              options={(groups?.records ?? [])
                .filter((group) => !selected.includes(group.name))
                .map((group) => ({ key: group.id, label: group.name }))}
              onSelect={(group) => {
                if (selected.length < 20)
                  change({ ...value, names: [...selected, group.label] });
              }}
            />
          </Field>
          {selected.map((name) => (
            <div key={name} {...stylex.props(styles.group)}>
              <span title={name} {...stylex.props(styles.name)}>
                {name}
              </span>
              <Button
                aria-label={`Remove group ${name}`}
                title={`Remove ${name}`}
                onClick={() => {
                  change({
                    ...value,
                    names: selected.filter((value) => value !== name),
                  });
                }}
              >
                <X size={12} />
              </Button>
            </div>
          ))}
          {error && (
            <Text role="alert" size="small" tone="warning">
              {error}
            </Text>
          )}
          {!groups && !error && active && (
            <Text size="small" tone="muted">
              Loading groups…
            </Text>
          )}
          {groups &&
            selected.some(
              (name) => !groups.records.some((group) => group.name === name),
            ) && (
              <Text size="small" tone="warning">
                A saved group is missing. Refresh or change the selection.
              </Text>
            )}
          <Button onClick={() => setRefresh((value) => value + 1)}>
            Refresh groups
          </Button>
        </>
      )}
    </>
  );
}
const styles = stylex.create({
  group: { display: "flex", alignItems: "center", gap: space.md, minWidth: 0 },
  name: {
    minWidth: 0,
    flexGrow: 1,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
});
