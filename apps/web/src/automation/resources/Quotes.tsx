import {
  Quote,
  Plus,
  Save,
  X,
  RefreshCw,
  Trash2,
  ChevronRight,
} from "lucide-react";
import { sharingStyles } from "../sharing/sharing.styles";
import { automationForm } from "../form.styles";
import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import type {
  AutomationQuote,
  AutomationQuoteMetadata,
} from "@stream3/contracts";
import { Button, IconButton } from "../../ui/Button";
import { Field, Input, Textarea } from "../../ui/Field";
import { SharingSection } from "../sharing/SharingWorkspace";
import { Text } from "../../ui/Text";
import { Select } from "../../ui/Select";
import { space } from "../../ui/tokens.stylex";

export function Quotes({
  client,
  disabled,
  embedded = false,
  active = true,
}: {
  client: Stream3Client;
  disabled: boolean;
  embedded?: boolean;
  active?: boolean;
}) {
  const [open, setOpen] = useState(embedded);
  const [creating, setCreating] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [rows, setRows] = useState<AutomationQuote[]>([]);
  const [pages, setPages] = useState<Array<number | undefined>>([undefined]);
  const [next, setNext] = useState<number | null>(null);
  const [editing, setEditing] = useState<AutomationQuote | null>(null);
  const [text, setText] = useState("");
  const [author, setAuthor] = useState("");
  const [metadata, setMetadata] = useState<AutomationQuoteMetadata>(() => ({
    platform: "",
    userId: "",
    game: "",
    recordedAt: Date.now(),
  }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState("");
  const cursor = pages.at(-1);
  const unchanged =
    editing !== null &&
    text === editing.text &&
    author === editing.author &&
    metadata.platform === (editing.metadata?.platform ?? "") &&
    metadata.userId === (editing.metadata?.userId ?? "") &&
    metadata.game === (editing.metadata?.game ?? "") &&
    metadata.recordedAt === (editing.metadata?.recordedAt ?? editing.createdAt);
  useEffect(() => {
    if (!active || !open || disabled) return;
    const controller = new AbortController();
    void client
      .request(
        "/api/automations/quotes/list",
        { cursor, search },
        { signal: controller.signal },
      )
      .then(
        (result) => {
          if (!controller.signal.aborted) {
            setLoaded(true);
            setError("");
            setRows(result.quotes);
            setNext(result.nextCursor);
          }
        },
        (error) => {
          if (!controller.signal.aborted)
            setError(
              error instanceof Error ? error.message : "Could not load quotes.",
            );
        },
      );
    return () => controller.abort();
  }, [client, active, open, disabled, cursor, search, reload]);
  const clear = () => {
    setCreating(false);
    setEditing(null);
    setText("");
    setAuthor("");
    setMetadata({ platform: "", userId: "", game: "", recordedAt: Date.now() });
  };
  async function save() {
    setBusy(true);
    setError("");
    try {
      await client.request("/api/automations/quotes/save", {
        ...(editing ? { id: editing.id } : {}),
        text,
        author,
        metadata,
        expectedRevision: editing?.revision ?? 0,
      });
      clear();
      setReload((value) => value + 1);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not save quote.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function remove(quote: AutomationQuote) {
    setBusy(true);
    setError("");
    try {
      await client.request("/api/automations/quotes/remove", {
        id: quote.id,
        expectedRevision: quote.revision,
      });
      if (editing?.id === quote.id) clear();
      setReload((value) => value + 1);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not remove quote.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <SharingSection
      embedded={embedded}
      title={
        <span {...stylex.props(sharingStyles.heading)}>
          <Quote size={15} />
          Quotes
        </span>
      }
      expanded={open}
      onExpandedChange={setOpen}
    >
      <div {...stylex.props(styles.stack)}>
        <div {...stylex.props(sharingStyles.toolbar)}>
          <Button
            size="small"
            disabled={disabled || busy || creating || !!editing}
            onClick={() => setCreating(true)}
          >
            <Plus size={13} />
            New quote
          </Button>
          <IconButton
            variant="quiet"
            label="Refresh quotes"
            disabled={disabled || busy}
            onClick={() => setReload((value) => value + 1)}
          >
            <RefreshCw size={14} />
          </IconButton>
        </div>
        <Field label="Search quotes">
          <Input
            value={search}
            maxLength={200}
            placeholder="Quote text or author…"
            onChange={(event) => {
              setSearch(event.target.value);
              setPages([undefined]);
            }}
          />
        </Field>
        {error && (
          <Text role="alert" tone="danger">
            {error}
          </Text>
        )}
        {(creating || editing) && (
          <div {...stylex.props(sharingStyles.group)}>
            <Field label={editing ? `Quote #${editing.id}` : "New quote"}>
              <Textarea
                value={text}
                maxLength={2000}
                disabled={disabled || busy}
                onChange={(event) => setText(event.target.value)}
              />
            </Field>
            <Field label="Author" layout="row" xstyle={automationForm.field}>
              <Input
                value={author}
                maxLength={200}
                disabled={disabled || busy}
                onChange={(event) => setAuthor(event.target.value)}
              />
            </Field>
            <Field label="Platform" layout="row" xstyle={automationForm.field}>
              <Select
                value={metadata.platform}
                disabled={disabled || busy}
                options={[
                  { value: "", label: "Unspecified" },
                  { value: "twitch", label: "Twitch" },
                  { value: "youtube", label: "YouTube" },
                  { value: "kick", label: "Kick" },
                ]}
                onValueChange={(platform) => {
                  if (
                    platform === "" ||
                    platform === "twitch" ||
                    platform === "youtube" ||
                    platform === "kick"
                  )
                    setMetadata((current) => ({ ...current, platform }));
                }}
              />
            </Field>
            <Field label="User ID" layout="row" xstyle={automationForm.field}>
              <Input
                value={metadata.userId}
                maxLength={200}
                disabled={disabled || busy}
                onChange={(event) =>
                  setMetadata((current) => ({
                    ...current,
                    userId: event.target.value,
                  }))
                }
              />
            </Field>
            <Field
              label="Game / category"
              layout="row"
              xstyle={automationForm.field}
            >
              <Input
                value={metadata.game}
                maxLength={200}
                disabled={disabled || busy}
                onChange={(event) =>
                  setMetadata((current) => ({
                    ...current,
                    game: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label="Recorded" layout="row" xstyle={automationForm.field}>
              <Input
                type="datetime-local"
                value={localDate(metadata.recordedAt)}
                disabled={disabled || busy}
                onChange={(event) => {
                  const recordedAt = new Date(event.target.value).getTime();
                  if (Number.isFinite(recordedAt))
                    setMetadata((current) => ({ ...current, recordedAt }));
                }}
              />
            </Field>
            <div {...stylex.props(styles.row)}>
              <Button
                size="small"
                disabled={disabled || busy || !text.trim() || unchanged}
                onClick={() => void save()}
              >
                <Save size={13} />
                Save quote
              </Button>
              <Button
                size="small"
                variant="quiet"
                disabled={busy}
                onClick={clear}
              >
                <X size={13} />
                Cancel edit
              </Button>
            </div>
          </div>
        )}
        {!loaded && !error && (
          <Text tone="muted" size="small">
            Loading quotes…
          </Text>
        )}
        {loaded && !rows.length && (
          <Text size="small" tone="muted">
            {search ? "No matching quotes." : "No quotes yet."}
          </Text>
        )}
        <div {...stylex.props(sharingStyles.list)}>
          {rows.map((quote) => (
            <div
              key={quote.id}
              {...stylex.props(sharingStyles.entry, stylex.defaultMarker())}
            >
              <Button
                size="small"
                variant="quiet"
                xstyle={sharingStyles.select}
                disabled={
                  disabled ||
                  busy ||
                  creating ||
                  (editing !== null && (!unchanged || editing.id === quote.id))
                }
                onClick={() => {
                  setEditing(quote);
                  setText(quote.text);
                  setAuthor(quote.author);
                  setMetadata(
                    quote.metadata ?? {
                      platform: "",
                      userId: "",
                      game: "",
                      recordedAt: quote.createdAt,
                    },
                  );
                  setError("");
                }}
              >
                <span {...stylex.props(sharingStyles.content)}>
                  <Text
                    size="small"
                    title={quote.text}
                    xstyle={sharingStyles.name}
                  >
                    {quote.text}
                  </Text>
                  <span {...stylex.props(sharingStyles.metadata)}>
                    <Quote size={12} />#{quote.id}
                    {quote.author && <span>{quote.author}</span>}
                    {quote.metadata?.platform && (
                      <span>{quote.metadata.platform}</span>
                    )}
                    {quote.metadata?.game && <span>{quote.metadata.game}</span>}
                    <span>
                      {new Date(
                        quote.metadata?.recordedAt ?? quote.createdAt,
                      ).toLocaleDateString()}
                    </span>
                  </span>
                </span>
                <ChevronRight size={14} />
              </Button>
              <IconButton
                xstyle={sharingStyles.rowAction}
                variant="quiet"
                label={`Remove quote ${quote.id}`}
                disabled={
                  disabled || busy || (editing?.id === quote.id && !unchanged)
                }
                onClick={() => void remove(quote)}
              >
                <Trash2 size={13} />
              </IconButton>
            </div>
          ))}
        </div>
        {(pages.length > 1 || next !== null) && (
          <div {...stylex.props(styles.row)}>
            <Button
              size="small"
              disabled={pages.length <= 1 || busy}
              onClick={() => setPages((value) => value.slice(0, -1))}
            >
              Previous
            </Button>
            <Text size="small" tone="muted">
              Page {pages.length}
            </Text>
            <Button
              size="small"
              disabled={next === null || busy}
              onClick={() => {
                if (next !== null) setPages((value) => [...value, next]);
              }}
            >
              Next
            </Button>
          </div>
        )}
      </div>
    </SharingSection>
  );
}
const styles = stylex.create({
  stack: { display: "flex", flexDirection: "column", gap: space.md },
  row: {
    display: "flex",
    gap: space.sm,
    alignItems: "center",
    flexWrap: "wrap",
  },
  wrap: { overflowWrap: "anywhere", minWidth: 0 },
});

function localDate(timestamp: number) {
  const date = new Date(timestamp);
  return new Date(timestamp - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}
