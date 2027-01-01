import { accessibility } from "../ui/accessibility.stylex";
import { streamTrigger } from "../ui/markers.stylex";
import * as stylex from "@stylexjs/stylex";
import { colors, space, type } from "../ui/tokens.stylex";
import { Popover, PopoverTrigger, PopoverPanel } from "../ui/Popover";
import { Section } from "../ui/Section";
import { Text } from "../ui/Text";
import { Fieldset } from "../ui/Fieldset";
import { CheckboxField } from "../ui/Checkbox";
import { Select } from "../ui/Select";
import {
  useEffectEvent,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import {
  liveCapabilities,
  platformNames,
  titleLimits,
  streamSettingsError,
  twitchContentLabels,
  type AccountConnection,
} from "@stream3/contracts";
import { Button } from "../ui/Button";
import { Field, Input, Textarea } from "../ui/Field";
import { CategorySelect } from "./CategorySelect";
import type { Request } from "./shared";

import {
  transitionStreamDetails,
  hasStreamDetailsEdits,
  type StreamDetailsEvent,
  type StreamDetailsEditor,
} from "./stream-details-state";
export {
  emptyStreamDetails,
  type StreamDetailsState,
  type StreamDetailsEditor,
} from "./stream-details-state";
export function StreamDetails({
  editor,
  account,
  title,
  online,
  request,
  onConnections,
  open,
  nested = false,
  onOpenChange,
  children,
}: {
  editor: StreamDetailsEditor;
  account: AccountConnection;
  title: unknown;
  online: boolean;
  request: Request;
  onConnections: () => void;
  open: boolean;
  nested?: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const { session, operation } = editor.state;
  const [reload, setReload] = useState(0);
  const loadedReload = useRef(0);
  const requestRef = useRef(request);
  useLayoutEffect(() => {
    requestRef.current = request;
  });
  const sessionRef = useRef(session);
  useLayoutEffect(() => {
    sessionRef.current = session;
  });
  const saving = useRef(false);
  const dirty = hasStreamDetailsEdits(session);
  const transition = (event: StreamDetailsEvent) =>
    editor.update((current) => transitionStreamDetails(current, event));
  const readTransition = useEffectEvent(transition);
  const capable = liveCapabilities(account).settings;
  const busy = operation.status === "saving" || operation.status === "loading";
  const draft = session?.draft;
  const validation = draft ? streamSettingsError(draft) : undefined;
  useEffect(() => {
    if (!open || !online || saving.current) return;
    // Closing a popout preserves drafts; reopening does not replace them.
    const previous = sessionRef.current;
    const explicitReload = loadedReload.current !== reload;
    loadedReload.current = reload;
    if (hasStreamDetailsEdits(previous) && !explicitReload) return;
    const controller = new AbortController();
    readTransition({ type: "reloadStarted" });
    void requestRef
      .current(
        "/api/accounts/live/settings",
        { provider: account.provider },
        { signal: controller.signal },
      )
      .then((value) => {
        if (controller.signal.aborted) return;
        readTransition({ type: "reloadSucceeded", settings: value });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          readTransition({
            type: "reloadFailed",
            message: (cause as Error).message,
          });
      });
    return () => {
      controller.abort();
      readTransition({ type: "reloadCancelled" });
    };
  }, [open, online, account.provider, reload]);
  async function save() {
    if (!session || !online || !capable || validation || saving.current || busy)
      return;
    saving.current = true;
    transition({ type: "saveStarted" });
    const submitted = { ...session.draft, title: session.draft.title.trim() };
    try {
      await requestRef.current("/api/accounts/live", {
        provider: account.provider,
        action: "settings",
        baseline: session.baseline,
        settings: submitted,
        id: crypto.randomUUID(),
        issuedAt: Date.now(),
      });
      transition({ type: "saveSucceeded", submitted });
    } catch (cause) {
      transition({ type: "saveFailed", message: (cause as Error).message });
    } finally {
      saving.current = false;
    }
  }
  const provider = account.provider;
  const dashboard =
    provider === "twitch"
      ? "https://dashboard.twitch.tv"
      : provider === "youtube"
        ? "https://studio.youtube.com"
        : "https://dashboard.kick.com";
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <div {...stylex.props(streamTrigger, styles.triggerWrapper)}>
        <PopoverTrigger
          render={<Button variant="quiet" xstyle={styles.trigger} />}
          title={
            session?.baseline.title ??
            (typeof title === "string" ? title : "Stream settings")
          }
        >
          {children}
          {dirty && (
            <span {...stylex.props(styles.unsaved)} title="Unsaved changes">
              <span aria-hidden="true">•</span>
              <span {...stylex.props(accessibility.visuallyHidden)}>
                Unsaved changes
              </span>
            </span>
          )}
          <span {...stylex.props(accessibility.visuallyHidden)}>
            Edit {platformNames[provider]} stream details
          </span>
          <ChevronDown
            size={12}
            {...stylex.props(styles.chevron, open && styles.chevronOpen)}
          />
        </PopoverTrigger>
      </div>
      <PopoverPanel
        title={`${platformNames[provider]} stream details`}
        showHeader={false}
        attached={!nested}
        side={nested ? "right" : "bottom"}
      >
        <form
          {...stylex.props(styles.form)}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div {...stylex.props(styles.body)}>
            {!session && (
              <output>
                {operation.status === "loading"
                  ? "Loading stream details…"
                  : "Stream details are unavailable."}
              </output>
            )}
            {!capable && (
              <Button
                type="button"
                size="small"
                onClick={() => onConnections()}
              >
                Reconnect {platformNames[provider]}
              </Button>
            )}
            {session && draft && (
              <Fieldset
                xstyle={styles.fields}
                disabled={busy || !online || !capable}
              >
                <Field label="Title" layout="row">
                  <Input
                    value={draft.title}
                    maxLength={titleLimits[provider]}
                    onChange={(event) =>
                      transition({
                        type: "titleChanged",
                        value: event.target.value,
                      })
                    }
                  />
                </Field>
                <Field label="Category" layout="row">
                  <CategorySelect
                    provider={provider}
                    value={
                      draft.categoryName ||
                      (draft.categoryId ? `Category ${draft.categoryId}` : "")
                    }
                    online={online && capable}
                    saving={busy}
                    request={request}
                    onSelect={async (selected) => {
                      transition({
                        type: "categoryChanged",
                        id: selected.id,
                        name: selected.name,
                      });
                      return true;
                    }}
                  />
                </Field>
                {draft.provider === "youtube" && (
                  <Field label="Description">
                    <Textarea
                      rows={4}
                      value={draft.description}
                      onChange={(event) =>
                        transition({
                          type: "descriptionChanged",
                          value: event.target.value,
                        })
                      }
                    />
                  </Field>
                )}
                <Field label="Tags">
                  <Textarea
                    rows={2}
                    value={session.tags}
                    placeholder="One tag per line"
                    onChange={(event) =>
                      transition({
                        type: "tagsChanged",
                        text: event.target.value,
                      })
                    }
                  />
                  <Text tone="muted" size="small">
                    {provider === "youtube"
                      ? "Up to 500 characters total."
                      : "Up to 10 tags."}{" "}
                    One tag per line.
                  </Text>
                </Field>
                {draft.provider !== "kick" && (
                  <Field label="Language">
                    <Input
                      value={draft.language}
                      placeholder={provider === "twitch" ? "en" : "en-US"}
                      onChange={(event) =>
                        transition({
                          type: "languageChanged",
                          value: event.target.value,
                        })
                      }
                    />
                    <Text tone="muted" size="small">
                      {provider === "twitch"
                        ? "Two-letter code, e.g. en. Use other for other languages."
                        : "Language code, e.g. en or en-US. Leave empty to unset."}
                    </Text>
                  </Field>
                )}
                {draft.provider === "twitch" && (
                  <>
                    <CheckboxField
                      label={<> Branded content </>}
                      disabled={busy || !online || !capable}
                      checked={draft.branded}
                      onCheckedChange={(nextChecked) =>
                        transition({
                          type: "brandedChanged",
                          value: nextChecked,
                        })
                      }
                    />
                    <Section title="Content labels" open={false}>
                      <div {...stylex.props(styles.labels)}>
                        {Object.entries(twitchContentLabels).map(
                          ([id, label]) => (
                            <CheckboxField
                              key={id}
                              label={<> {label} </>}
                              disabled={busy || !online || !capable}
                              checked={draft.contentLabels.includes(id)}
                              onCheckedChange={(nextChecked) =>
                                transition({
                                  type: "contentLabelChanged",
                                  id,
                                  checked: nextChecked,
                                })
                              }
                            />
                          ),
                        )}
                        {draft.contentLabels
                          .filter(
                            (id) => !Object.hasOwn(twitchContentLabels, id),
                          )
                          .map((id) => (
                            <Text tone="muted" size="small" key={id}>
                              {id} · Managed by Twitch
                            </Text>
                          ))}
                      </div>
                    </Section>
                  </>
                )}
                {draft.provider === "youtube" && (
                  <>
                    <Field label="Visibility">
                      <Select
                        disabled={busy || !online || !capable}
                        value={draft.privacy}
                        onValueChange={(selectedValue) => {
                          if (
                            selectedValue === "public" ||
                            selectedValue === "unlisted" ||
                            selectedValue === "private"
                          )
                            transition({
                              type: "privacyChanged",
                              value: selectedValue,
                            });
                        }}
                        options={[
                          { value: "public", label: "Public" },
                          { value: "unlisted", label: "Unlisted" },
                          { value: "private", label: "Private" },
                        ]}
                      />
                    </Field>
                    <CheckboxField
                      label={<> Made for kids </>}
                      disabled={busy || !online || !capable}
                      checked={draft.madeForKids}
                      onCheckedChange={(nextChecked) =>
                        transition({
                          type: "madeForKidsChanged",
                          value: nextChecked,
                        })
                      }
                    />
                    <CheckboxField
                      label={<> Allow embedding </>}
                      disabled={busy || !online || !capable}
                      checked={draft.embeddable}
                      onCheckedChange={(nextChecked) =>
                        transition({
                          type: "embeddableChanged",
                          value: nextChecked,
                        })
                      }
                    />
                    <Text tone="muted" size="small">
                      Changes apply to your active broadcast.
                    </Text>
                  </>
                )}
                {draft.provider === "kick" && (
                  <p {...stylex.props(styles.note)}>
                    Language: {draft.language || "Not set"} · Mature content:{" "}
                    {draft.mature ? "On" : "Off"}. Manage these in Kick.
                  </p>
                )}
              </Fieldset>
            )}
            <a
              {...stylex.props(styles.external)}
              href={dashboard}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => {
                if (!window.stream3) return;
                event.preventDefault();
                void window.stream3.openExternal(dashboard).catch((cause) => {
                  transition({
                    type: "externalLinkFailed",
                    message: `Could not open the browser: ${(cause as Error).message}`,
                  });
                });
              }}
            >
              Open {platformNames[provider]}{" "}
              {provider === "youtube" ? "Studio" : "dashboard"}
              <ExternalLink size={12} />
            </a>
            {provider === "twitch" && (
              <Text tone="muted" size="small">
                Edit your go-live notification in Twitch Stream Manager.
              </Text>
            )}
          </div>
          <footer {...stylex.props(styles.footer)}>
            <div {...stylex.props(styles.status)} aria-live="polite">
              {!online ? (
                "Reconnecting…"
              ) : operation.status === "error" ? (
                <Text role="alert" tone="danger">
                  {operation.message}
                </Text>
              ) : validation && dirty ? (
                <Text role="alert" tone="danger">
                  {validation}
                </Text>
              ) : operation.status === "saving" ? (
                "Saving…"
              ) : operation.status === "loading" ? (
                "Loading…"
              ) : operation.status === "saved" ? (
                "Saved"
              ) : dirty ? (
                "Unsaved changes"
              ) : (
                ""
              )}
            </div>
            <div {...stylex.props(styles.actions)}>
              {dirty && (
                <Button
                  size="small"
                  variant="quiet"
                  disabled={busy}
                  onClick={() => {
                    transition({ type: "discard" });
                    setReload((value) => value + 1);
                  }}
                >
                  Discard
                </Button>
              )}
              <Button
                size="small"
                variant="quiet"
                disabled={busy || !online}
                onClick={() => setReload((value) => value + 1)}
              >
                Reload
              </Button>
              <Button
                type="submit"
                size="small"
                variant="primary"
                disabled={!dirty || busy || !online || !capable || !!validation}
              >
                Save changes
              </Button>
            </div>
          </footer>
        </form>
      </PopoverPanel>
    </Popover>
  );
}

const styles = stylex.create({
  triggerWrapper: { minWidth: 0 },
  chevronOpen: { opacity: 1, transform: "translateX(0)" },
  trigger: {
    display: "block",
    position: "relative",
    width: "100%",
    minWidth: 0,
    borderWidth: 0,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    paddingBlock: space.md,
    paddingLeft: space.md,
    paddingRight: 36,
    textAlign: "left",
    color: colors["--text"],
    backgroundColor: {
      default: "transparent",
      ":hover": colors["--hover"],
      ":is([data-popup-open])": colors["--hover"],
    },
  },
  unsaved: {
    position: "absolute",
    right: 24,
    top: "50%",
    transform: "translateY(-50%)",
    color: colors["--accent"],
  },
  chevron: {
    position: "absolute",
    right: 8,
    top: "50%",
    marginTop: -6,
    opacity: {
      default: 0,
      [stylex.when.ancestor(":hover", streamTrigger)]: 1,
      [stylex.when.ancestor(":focus-within", streamTrigger)]: 1,
      "@media (hover: none)": 1,
    },
    transform: {
      default: "translateX(4px)",
      [stylex.when.ancestor(":hover", streamTrigger)]: "translateX(0)",
      [stylex.when.ancestor(":focus-within", streamTrigger)]: "translateX(0)",
      "@media (hover: none)": "translateX(0)",
    },
    transitionProperty: "opacity, transform",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  form: { display: "flex", flexDirection: "column", minHeight: 0 },
  body: {
    paddingTop: 0,
    paddingBottom: space.md,
    paddingInline: space.md,
    overflowY: "auto",
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    gap: space.md,
  },
  fields: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    borderWidth: 0,
    marginBlock: 0,
    marginInline: 0,
    paddingBlock: 0,
    paddingInline: 0,
    minWidth: 0,
  },
  labels: { display: "flex", flexDirection: "column", gap: space.md },
  note: {
    color: colors["--muted"],
    fontSize: type.label,
    lineHeight: 1.5,
    marginBlock: 0,
    marginInline: 0,
  },
  external: {
    color: colors["--muted"],
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    fontSize: type.label,
  },
  footer: {
    flexShrink: 0,
    paddingBlock: space.md,
    paddingInline: space.md,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    display: "flex",
    alignItems: "center",
    gap: space.md,
  },
  status: {
    flex: 1,
    minWidth: 0,
    fontSize: type.label,
    color: colors["--muted"],
    ":empty": { display: "none" },
  },
  actions: {
    display: "flex",
    flexShrink: 0,
    marginLeft: "auto",
    justifyContent: "flex-end",
    gap: space.sm,
  },
});
