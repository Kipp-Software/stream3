import { StatusRegion } from "../ui/StatusRegion";
import { type LayerStylePatch, type OverlayLayer } from "@stream3/contracts";
import { Spinner } from "../ui/Spinner";
import { Section } from "../ui/Section";
import { Keycap } from "../ui/Keycap";
import { codeEditorTheme } from "./code-editor-theme";
import { SegmentedControl } from "../ui/SegmentedControl";
import * as stylex from "@stylexjs/stylex";
import { colors, syntax, space, type } from "../ui/tokens.stylex";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";
import {
  type RefObject,
  useId,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Annotation, EditorState, StateField } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  drawSelection,
  Decoration,
  WidgetType,
} from "@codemirror/view";
import { css } from "@codemirror/lang-css";
import {
  syntaxHighlighting,
  HighlightStyle,
  bracketMatching,
  indentOnInput,
} from "@codemirror/language";
import {
  autocompletion,
  acceptCompletion,
  completionStatus,
  selectedCompletion,
  startCompletion,
  closeBrackets,
  closeBracketsKeymap,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  setDiagnostics,
  forEachDiagnostic,
  type Diagnostic,
} from "@codemirror/lint";
import { tags } from "@lezer/highlight";
import { Check, CircleAlert, Code2 } from "lucide-react";
import { motionCssDiagnostic } from "./motion-css-diagnostics";
import {
  layerCssSuggestions,
  layerToCss,
  layerVocabulary,
  parseLayerCss,
  reconcileLayerCss,
  styleNumbers,
} from "./layer-css";
import { frameVocabulary } from "./motion-css";

import {
  type CssDraftKeys,
  acknowledgeCssDraft,
  readCssDraft,
  unfinishedCssDraft,
  writeCssDraft,
} from "./css-draft-recovery";

const savedDocument = Annotation.define<boolean>();

class Ghost extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(other: Ghost) {
    return this.text === other.text;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = stylex.props(styles.ghost).className ?? "";
    span.textContent = this.text;
    span.setAttribute("aria-hidden", "true");
    return span;
  }
}
const ghost = StateField.define({
  create: () => Decoration.none,
  update: (_, tr) => {
    const completion = selectedCompletion(tr.state);
    const pos = tr.state.selection.main.head;
    const prefix =
      tr.state.doc.sliceString(0, pos).match(/[\w.#@%-]*$/)?.[0] ?? "";
    if (!completion || !prefix || !completion.label.startsWith(prefix))
      return Decoration.none;
    const suffix = completion.label.slice(prefix.length);
    return suffix
      ? Decoration.set([
          Decoration.widget({ widget: new Ghost(suffix), side: 1 }).range(pos),
        ])
      : Decoration.none;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export type PreviewCss = {
  change: (patch: LayerStylePatch) => void;
  problem: (message: string) => void;
};

type PreviewSource = { base: string; source: string };

export type LayerStyleProps =
  | {
      previewCss: PreviewCss;
      dirty?: never;
      storageKey?: never;
      saveCss?: never;
    }
  | {
      previewCss?: never;
      dirty: boolean;
      storageKey: CssDraftKeys;
      saveCss: (patch: LayerStylePatch) => Promise<void>;
    };

export function LayerStyleEditor({
  layer,
  children,
  previewOpen,
  ...props
}: {
  layer: OverlayLayer;
  children: ReactNode;
  previewOpen?: boolean;
} & LayerStyleProps) {
  const [mode, setMode] = useState<"visual" | "css">("visual");
  const convertRef = useRef<() => void>(() => {});
  // Formatting survives Visual / CSS switches only for the life of this preview.
  const previewSource = useRef<PreviewSource | null>(null);
  // Returning to CSS with a newly dirty draft would start its autosave.
  if (previewOpen && mode === "css") setMode("visual");
  if (layer.kind === "obs-source")
    return <section {...stylex.props(styles.root)}>{children}</section>;
  return (
    <section {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.heading)}>
        <span>Edit layer</span>
        <SegmentedControl
          label="Layer editing mode"
          value={mode}
          options={[
            { value: "visual", label: "Visual" },
            { value: "css", label: "CSS" },
          ]}
          onValueChange={(next) => {
            if (next === "visual" && mode === "css") convertRef.current();
            else if (next === "css") setMode(next);
          }}
        />
      </div>
      {mode === "visual" ? (
        children
      ) : (
        <CssLayerEditor
          {...props}
          convertRef={convertRef}
          layer={layer}
          previewSource={previewSource}
          onVisual={() => setMode("visual")}
        />
      )}
    </section>
  );
}
function CssLayerEditor({
  layer,
  previewSource,
  onVisual,
  convertRef,
  ...props
}: {
  convertRef: RefObject<() => void>;
  layer: Exclude<OverlayLayer, { kind: "obs-source" }>;
  previewSource: RefObject<PreviewSource | null>;
  onVisual: () => void;
} & LayerStyleProps) {
  const helpId = useId();
  const inPreview = !!props.previewCss;
  const storageKey = props.storageKey?.scoped;
  const legacyKey = props.storageKey?.legacy;
  const mount = useRef<HTMLDivElement>(null),
    view = useRef<EditorView | null>(null);
  const [footerHost, setFooterHost] = useState<Element | null>(null);
  const [initialDirty] = useState(!!props.dirty);
  const latest = useRef({ layer, props });
  useLayoutEffect(() => {
    latest.current = { layer, props };
  });
  const [diagnostic, setDiagnostic] = useState<Diagnostic | null>(null);
  const [checking, setChecking] = useState(true);
  const [saveStatus, setSaveStatus] = useState<
    "saved" | "unsaved" | "saving" | "error"
  >(initialDirty ? "unsaved" : "saved");
  const [saveError, setSaveError] = useState("");
  const [legacyAvailable, setLegacyAvailable] = useState(false);
  const recoverLegacy = useRef<() => void>(() => {});
  const [review, setReview] = useState(false);
  const applyReview = useRef<() => Promise<boolean>>(async () => false);
  const discardCss = useRef<() => void>(() => {});
  const flush = useRef<() => Promise<boolean>>(async () => false);
  const revealError = () => {
    const editor = view.current;
    if (!editor) return;
    let range: { anchor: number; head: number } | undefined;
    forEachDiagnostic(editor.state, (_, from, to) => {
      range ??= { anchor: from, head: to };
    });
    if (!range) return;
    editor.focus();
    editor.dispatch({
      selection: range,
      effects: EditorView.scrollIntoView(range.anchor, {
        y: "center",
        yMargin: 40,
      }),
    });
  };
  useLayoutEffect(() => {
    convertRef.current = () => {
      void flush.current().then((ok) => {
        if (ok) onVisual();
      });
    };
    return () => {
      convertRef.current = () => {};
    };
  }, [convertRef, onVisual]);
  useEffect(() => {
    if (!inPreview)
      setFooterHost(
        mount.current
          ?.closest("[data-inspector]")
          ?.querySelector("[data-inspector-css-footer]") ?? null,
      );
    let alive = true,
      timer: ReturnType<typeof setTimeout> | undefined,
      savingNow = false;
    let base = layerToCss(latest.current.layer),
      accepted = initialDirty ? "" : base;
    let source = base;
    if (inPreview) {
      if (previewSource.current?.base === base)
        source = previewSource.current.source;
      accepted = source;
    }
    const stored = storageKey ? readCssDraft(storageKey) : null;
    let recovery: typeof stored = null;
    setLegacyAvailable(!!legacyKey && !stored && !!readCssDraft(legacyKey));
    let reviewing =
      unfinishedCssDraft(stored) &&
      (stored.review === true || stored.base !== base);
    if (stored && (stored.base === base || reviewing)) {
      recovery = stored;
      base = stored.base;
      source = stored.source;
      if (reviewing || (!initialDirty && stored.savedSource === source))
        accepted = stored.savedSource;
    }
    setReview(reviewing);
    setSaveStatus(!reviewing && source === accepted ? "saved" : "unsaved");
    let lastText = source;
    const persist = (text: string) => {
      if (!storageKey) return;
      recovery = writeCssDraft(storageKey, {
        base,
        source: text,
        savedSource: accepted,
        review: reviewing,
      });
    };
    const validate = (text: string) => {
      try {
        const patch = reviewing
          ? reconcileLayerCss(text, base, latest.current.layer)
          : parseLayerCss(text, latest.current.layer);
        if (alive) {
          latest.current.props.previewCss?.problem("");
          setChecking(false);
          setDiagnostic(null);
          editor.dispatch(setDiagnostics(editor.state, []));
        }
        return patch;
      } catch (error) {
        const diagnostic = motionCssDiagnostic(error, text);
        if (alive) {
          latest.current.props.previewCss?.problem(diagnostic.message);
          setChecking(false);
          setDiagnostic(diagnostic);
          editor.dispatch(setDiagnostics(editor.state, [diagnostic]));
        }
        return null;
      }
    };
    const save = async (apply = false) => {
      clearTimeout(timer);
      if (savingNow || !alive) return false;
      const target = latest.current.props;
      if (target.previewCss) {
        const text = editor.state.doc.toString();
        const patch = validate(text);
        if (!patch) return false;
        if (text !== accepted) {
          const next = { ...latest.current.layer, ...patch };
          previewSource.current = { base: layerToCss(next), source: text };
          accepted = text;
          target.previewCss.change(patch);
        }
        return true;
      }
      if (layerToCss(latest.current.layer) !== base) {
        reviewing = true;
        setReview(true);
      }
      const text = editor.state.doc.toString(),
        patch = validate(text);
      if (!patch) {
        setSaveStatus("unsaved");
        return false;
      }
      if (reviewing && !apply) return false;
      if (!reviewing && text === accepted) {
        setSaveStatus("saved");
        return true;
      }
      savingNow = true;
      setSaveStatus("saving");
      setSaveError("");
      const submittedDraft = recovery;
      const submittedLayer = latest.current.layer;
      const mergedReview = reviewing && base !== layerToCss(submittedLayer);
      try {
        await target.saveCss(patch);
        const savedBase = layerToCss({ ...submittedLayer, ...patch });
        const savedSource = mergedReview ? savedBase : text;
        acknowledgeCssDraft(target.storageKey.scoped, submittedDraft, {
          base: savedBase,
          source: savedSource,
          savedSource,
        });
        if (!alive) return true;
        if (reviewing && editor.state.doc.toString() !== text) return false;
        if (reviewing) {
          reviewing = false;
          setReview(false);
        }
        if (mergedReview) {
          base = savedBase;
          accepted = savedBase;
          editor.dispatch({
            annotations: savedDocument.of(true),
            changes: {
              from: 0,
              to: editor.state.doc.length,
              insert: savedBase,
            },
          });
          clearTimeout(timer);
          setChecking(false);
        } else {
          accepted = text;
          base = savedBase;
        }
        setSaveStatus(
          editor.state.doc.toString() === accepted ? "saved" : "unsaved",
        );
      } catch (error) {
        if (alive && editor.state.doc.toString() === text) {
          setSaveStatus("error");
          setSaveError((error as Error).message);
        }
        return false;
      } finally {
        savingNow = false;
        if (alive && lastText !== text) {
          clearTimeout(timer);
          timer = setTimeout(() => void save(), 0);
        }
      }
      return lastText === accepted;
    };
    const editor = new EditorView({
      parent: mount.current!,
      state: EditorState.create({
        doc: source,
        extensions: [
          codeEditorTheme,
          css(),
          syntaxHighlighting(
            HighlightStyle.define([
              {
                tag: tags.comment,
                class: stylex.props(highlights.comment).className,
              },
              {
                tag: [tags.keyword, tags.definitionKeyword, tags.modifier],
                class: stylex.props(highlights.keyword).className,
              },
              {
                tag: [tags.number, tags.unit],
                class: stylex.props(highlights.number).className,
              },
              {
                tag: [
                  tags.className,
                  tags.labelName,
                  tags.tagName,
                  tags.attributeName,
                ],
                class: stylex.props(highlights.selector).className,
              },
              {
                tag: [tags.propertyName, tags.variableName],
                class: stylex.props(highlights.property).className,
              },
              {
                tag: [tags.atom, tags.string, tags.color],
                class: stylex.props(highlights.value).className,
              },
              {
                tag: tags.operatorKeyword,
                class: stylex.props(highlights.function).className,
              },
              {
                tag: [tags.punctuation, tags.brace, tags.paren, tags.operator],
                class: stylex.props(highlights.punctuation).className,
              },
            ]),
          ),
          lineNumbers(),
          history(),
          drawSelection({ cursorBlinkRate: 0 }),
          bracketMatching(),
          indentOnInput(),
          closeBrackets(),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({
            "aria-label": "Layer CSS",
            "aria-describedby": helpId,
            spellcheck: "false",
          }),
          autocompletion({
            override: [
              (context) => {
                const before = context.state.doc.sliceString(0, context.pos);
                const word = context.matchBefore(/[\w.#@%-]*/)!;
                if (!context.explicit && !word.text) return null;
                return {
                  from: word.from,
                  options: layerCssSuggestions(
                    before,
                    latest.current.layer,
                  ).map((label) => ({
                    label,
                    type: label.includes(":") ? "property" : "keyword",
                    detail: "Supported layer CSS",
                  })),
                };
              },
            ],
            activateOnTyping: true,
            defaultKeymap: true,
          }),
          ghost,
          keymap.of([
            {
              key: "Tab",
              run: (v) =>
                completionStatus(v.state) === "active"
                  ? acceptCompletion(v)
                  : indentWithTab.run!(v),
            },
            { key: "Ctrl-Space", run: startCompletion },
            {
              key: "Mod-s",
              run: () => {
                void save();
                return true;
              },
            },
            ...defaultKeymap,
            ...historyKeymap,
            ...closeBracketsKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            const text = update.state.doc.toString();
            lastText = text;
            if (update.transactions.some((tr) => tr.annotation(savedDocument)))
              return;
            setLegacyAvailable(false);
            persist(text);
            clearTimeout(timer);
            setChecking(true);
            latest.current.props.previewCss?.problem("Checking CSS…");
            setSaveStatus(
              savingNow ? "saving" : text === accepted ? "saved" : "unsaved",
            );
            timer = setTimeout(
              () => {
                if (alive) void save();
              },
              inPreview ? 0 : 400,
            );
          }),
        ],
      }),
    });
    view.current = editor;
    flush.current = save;
    applyReview.current = () => save(true);
    discardCss.current = () => {
      if (!alive || savingNow) return;
      reviewing = false;
      setReview(false);
      base = layerToCss(latest.current.layer);
      accepted = base;
      if (inPreview) previewSource.current = null;
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: base },
      });
      clearTimeout(timer);
      persist(base);
      validate(base);
      setSaveError("");
      setSaveStatus("saved");
    };
    recoverLegacy.current = () => {
      if (!legacyKey || !storageKey) return;
      const legacy = readCssDraft(legacyKey);
      setLegacyAvailable(false);
      if (!legacy || readCssDraft(storageKey)) return;
      reviewing = true;
      setReview(true);
      base = legacy.base;
      accepted = legacy.savedSource ?? base;
      editor.dispatch({
        changes: {
          from: 0,
          to: editor.state.doc.length,
          insert: legacy.source,
        },
      });
      clearTimeout(timer);
      persist(legacy.source);
      validate(legacy.source);
      setSaveStatus("unsaved");
    };
    validate(source);
    if (source !== accepted) timer = setTimeout(() => void save(), 400);
    return () => {
      alive = false;
      clearTimeout(timer);
      editor.destroy();
      view.current = null;
    };
  }, [storageKey, legacyKey, initialDirty, inPreview, previewSource, helpId]);
  const footer = (
    <div {...stylex.props(styles.footer)}>
      <StatusRegion xstyle={styles.validation}>
        {checking ? (
          <span {...stylex.props(styles.status)}>
            <Spinner size={12} />
            Checking CSS…
          </span>
        ) : diagnostic ? (
          <Button
            type="button"
            variant="quiet"
            xstyle={[styles.status, styles.statusButton, styles.error]}
            onClick={revealError}
            title={diagnostic.message}
            aria-label={`Go to CSS error: ${diagnostic.message}`}
          >
            <CircleAlert size={12} aria-hidden="true" />
            <span {...stylex.props(styles.errorText)}>
              {diagnostic.message}
            </span>
          </Button>
        ) : (
          <span {...stylex.props(styles.status)}>
            <Check size={12} aria-hidden="true" />
            Valid CSS
          </span>
        )}
      </StatusRegion>
      {!inPreview && (
        <StatusRegion xstyle={styles.saveStatus}>
          {saveStatus === "error" ? (
            <Button
              type="button"
              onClick={() => void flush.current()}
              title={`Not saved: ${saveError}`}
              variant="quiet"
              xstyle={styles.statusButton}
            >
              Retry save
            </Button>
          ) : saveStatus === "saving" ? (
            <>
              <Spinner size={12} />
              Saving…
            </>
          ) : saveStatus === "saved" ? (
            "Saved"
          ) : (
            "Unsaved"
          )}
        </StatusRegion>
      )}
    </div>
  );
  return (
    <div {...stylex.props(styles.document)}>
      <div {...stylex.props(styles.documentHeading)}>
        <Code2 size={14} aria-hidden="true" />
        <span>Layer styles</span>
        <span {...stylex.props(styles.language)}>CSS</span>
      </div>
      {legacyAvailable && (
        <Button
          size="small"
          variant="quiet"
          onClick={() => recoverLegacy.current()}
        >
          Review CSS saved before host tracking
        </Button>
      )}
      {review && (
        <StatusRegion>
          <Text as="p" size="small">
            Review the recovered CSS before applying its edited properties to
            the current layer.
          </Text>
          <Button
            size="small"
            disabled={checking || !!diagnostic || saveStatus === "saving"}
            onClick={() => void applyReview.current()}
          >
            Apply CSS changes
          </Button>
        </StatusRegion>
      )}
      {(review || diagnostic || saveStatus === "error") && (
        <Button
          size="small"
          variant="quiet"
          disabled={saveStatus === "saving"}
          onClick={() => discardCss.current()}
        >
          Discard CSS edit
        </Button>
      )}
      <div {...stylex.props(styles.mount)} ref={mount} />
      <p id={helpId} {...stylex.props(styles.help)}>
        <span {...stylex.props(styles.shortcut)}>
          <Keycap>Ctrl</Keycap>+<Keycap>Space</Keycap>
        </span>{" "}
        lists options. <Keycap>Tab</Keycap> accepts suggestions.
      </p>
      <div {...stylex.props(styles.reference)}>
        <Section title="All supported CSS" open={false}>
          <Text as="p" tone="default" size="small">
            Edit layout, appearance, and animation in .layer. Colors use six- or
            eight-digit hex values or transparent. Sizes and positions use px.
          </Text>
          {Object.entries(layerVocabulary(layer)).map(([name, values]) => {
            const numeric = styleNumbers[name as keyof typeof styleNumbers];
            return (
              <Text as="p" tone="default" size="small" key={name}>
                <code>{name}</code>:{" "}
                {numeric
                  ? `${numeric.min}–${numeric.max}${numeric.unit}`
                  : values.join(" | ")}
              </Text>
            );
          })}
          <Text as="p" tone="default" size="small">
            Animation uses @keyframes motion with 2–32 unique frames, including
            0% and 100%. Each frame declares{" "}
            {Object.keys(frameVocabulary).join(" and ")}. Duration: 16–600000ms;
            delay: 0–600000ms (s also supported). Iterations: integers 1–1000 or
            infinite. Translate X: ±3840px, Y: ±2160px; rotate: ±36000deg;
            scale: 0–10; opacity: 0–1. Transforms use translate → rotate → scale
            order. Each frame must declare transform and opacity. Comments are
            supported. Other selectors, properties, shorthands, functions and
            at-rules are rejected so conversion is lossless.
          </Text>
        </Section>
      </div>
      {footerHost ? createPortal(footer, footerHost) : footer}
    </div>
  );
}

const highlights = stylex.create({
  comment: { color: syntax["--css-comment"] },
  keyword: { color: syntax["--css-keyword"] },
  number: { color: syntax["--css-number"] },
  selector: { color: syntax["--css-selector"] },
  property: { color: syntax["--css-property"] },
  value: { color: syntax["--css-value"] },
  function: { color: syntax["--css-function"] },
  punctuation: { color: syntax["--css-punctuation"] },
});
const styles = stylex.create({
  root: { minWidth: 0 },
  document: {
    minWidth: 0,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: 7,
    backgroundColor: colors["--input"],
    overflow: "clip",
  },
  documentHeading: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    paddingTop: space.lg,
    paddingInline: 14,
    paddingBottom: space.sm,
    color: colors["--muted"],
    fontSize: type.label,
  },
  language: {
    marginLeft: "auto",
    fontSize: type.caption,
    letterSpacing: "0.06em",
  },
  mount: { minWidth: 0, overflow: "clip" },
  footer: {
    position: "sticky",
    bottom: "calc(-1 * var(--inspector-bottom-inset, 0px))",
    zIndex: 3,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.lg,
    minHeight: 30,
    paddingBlock: 5,
    paddingInline: 10,
    backgroundColor: colors["--input"],
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    color: colors["--muted"],
    fontSize: type.caption,
  },
  validation: { minWidth: 0 },
  status: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    marginBlock: 0,
    marginInline: 0,
    color: colors["--muted"],
    fontSize: "inherit",
    lineHeight: 1.8,
  },
  statusButton: {
    maxWidth: "100%",
    paddingBlock: 0,
    paddingInline: 0,
    borderWidth: 0,
    borderRadius: 2,
    backgroundColor: "transparent",
    fontSize: "inherit",
    textAlign: "left",
    textDecoration: { default: "none", ":hover": "underline" },
  },
  error: { color: colors["--danger"] },
  errorText: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  saveStatus: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    flexShrink: 0,
    whiteSpace: "nowrap",
  },
  help: {
    marginBlock: 0,
    marginInline: 0,
    paddingInline: 14,
    paddingBottom: space.lg,
    color: colors["--muted"],
    fontSize: type.caption,
    lineHeight: 1.8,
  },
  shortcut: {
    display: "inline-flex",
    alignItems: "center",
    gap: 2,
    whiteSpace: "nowrap",
  },
  reference: { paddingInline: 14 },
  ghost: { color: colors["--muted"], opacity: 0.6 },
  heading: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    fontSize: type.label,
    fontWeight: 500,
    paddingBlock: space.md,
  },
});
