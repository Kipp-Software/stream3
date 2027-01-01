import { SearchSelect } from "../ui/SearchSelect";
import { Text } from "../ui/Text";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import {
  platformNames,
  type AccountProvider,
  type StreamCategory,
} from "@stream3/contracts";
import type { Request } from "./shared";

type SearchState =
  | { status: "idle" | "loading" }
  | { status: "ready"; categories: StreamCategory[] }
  | { status: "error"; message: string };

export function CategorySelect({
  provider,
  value,
  online,
  saving,
  request,
  onSelect,
}: {
  provider: AccountProvider;
  value: string;
  online: boolean;
  saving: boolean;
  request: Request;
  onSelect: (category: StreamCategory) => Promise<boolean>;
}) {
  const requestRef = useRef(request);
  useLayoutEffect(() => {
    requestRef.current = request;
  });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<SearchState>({ status: "idle" });
  const [retry, setRetry] = useState(0);
  const selecting = useRef(false);
  const categories = search.status === "ready" ? search.categories : [];
  const [previousRequestInputs, setPreviousRequestInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousRequestInputs === null ||
    !Object.is(previousRequestInputs[0], provider) ||
    !Object.is(previousRequestInputs[1], query) ||
    !Object.is(previousRequestInputs[2], open) ||
    !Object.is(previousRequestInputs[3], online) ||
    !Object.is(previousRequestInputs[4], retry)
  ) {
    setPreviousRequestInputs([provider, query, open, online, retry]);
    setSearch({
      status:
        !open || !online || (provider !== "youtube" && query.trim().length < 3)
          ? "idle"
          : "loading",
    });
  }
  useEffect(() => {
    if (
      !open ||
      !online ||
      (provider !== "youtube" && query.trim().length < 3)
    ) {
      return;
    }
    const controller = new AbortController();

    const timer = window.setTimeout(() => {
      void requestRef
        .current(
          "/api/accounts/live/categories",
          {
            provider,
            query,
            region:
              new Intl.Locale(navigator.language).maximize().region ?? "US",
          },
          { signal: controller.signal },
        )
        .then((result) => {
          if (controller.signal.aborted) return;
          setSearch({ status: "ready", categories: result.categories });
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted)
            setSearch({ status: "error", message: (cause as Error).message });
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [provider, query, open, online, retry]);
  async function choose(category: StreamCategory) {
    if (saving || selecting.current || !online) return;
    selecting.current = true;
    try {
      if (await onSelect(category)) {
        setOpen(false);
        setQuery("");
      }
    } finally {
      selecting.current = false;
    }
  }
  return (
    <SearchSelect
      label={`${platformNames[provider]} category`}
      value={value}
      query={query}
      open={open}
      items={categories}
      onOpenChange={setOpen}
      disabled={!online}
      readOnly={saving}
      busy={search.status === "loading"}
      onQueryChange={(next) => {
        setQuery(next);
      }}
      onSelect={(category) => void choose(category)}
      onRetry={
        search.status === "error"
          ? () => setRetry((count) => count + 1)
          : undefined
      }
    >
      {!online ? (
        <Text as="output" paragraph size="small" tone="muted">
          Reconnect to search categories.
        </Text>
      ) : search.status === "loading" ? (
        <Text as="output" paragraph size="small" tone="muted">
          Searching…
        </Text>
      ) : search.status === "error" ? (
        <Text as="p" size="small" tone="danger" role="alert">
          {search.message} Press Enter to retry.
        </Text>
      ) : search.status === "idle" ? (
        <Text as="output" paragraph size="small" tone="muted">
          Type at least 3 characters to search.
        </Text>
      ) : !categories.length ? (
        <Text as="output" paragraph size="small" tone="muted">
          No categories found. Try another search.
        </Text>
      ) : null}
      {provider === "youtube" && (
        <Text as="p" size="small" tone="muted">
          YouTube video categories; individual games aren’t listed.
        </Text>
      )}
    </SearchSelect>
  );
}
