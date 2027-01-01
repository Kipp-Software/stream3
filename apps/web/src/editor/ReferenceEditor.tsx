import { focusStyles } from "../ui/focus.styles";
import { accessibility } from "../ui/accessibility.stylex";
import * as stylex from "@stylexjs/stylex";
import { colors, space, shape, type } from "../ui/tokens.stylex";
import { Keycap } from "../ui/Keycap";
import { useControlDisabled } from "../ui/Fieldset";
import {
  referenceEditorTheme,
  multilineReferenceTheme,
} from "./code-editor-theme";
import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  Annotation,
  Compartment,
  EditorState,
  StateEffect,
  StateField,
  Transaction,
  Prec,
} from "@codemirror/state";
import { Decoration, EditorView, keymap, placeholder } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  completeReference,
  referenceBackspace,
  referenceDiagnostics,
  referenceReplacement,
  type Reference,
  type ReferenceCompletion,
  type ReferenceDiagnostic,
  type ReferenceMode,
} from "./reference-editing";
import type { VariableDefinition } from "@stream3/contracts";

const internal = Annotation.define<boolean>();
const diagnosticsEffect = StateEffect.define<ReferenceDiagnostic[]>();
const diagnosticsField = StateField.define({
  create: () => Decoration.none,
  update: (decorations, transaction) => {
    for (const effect of transaction.effects)
      if (effect.is(diagnosticsEffect)) {
        // Ranges may overlap (a syntax error and an unknown key); each mark has its own explanation.
        return Decoration.set(
          effect.value
            .filter((error) => error.to > error.from)
            .map((error) =>
              Decoration.mark({
                class: stylex.props(styles.error).className,
                attributes: { title: error.message },
              }).range(error.from, error.to),
            ),
          true,
        );
      }
    return decorations.map(transaction.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});
export type ReferenceEditorHandle = {
  focus: () => void;
  insert: (text: string) => void;
  getSelection: () => { start: number; end: number };
  setSelectionRange: (start: number, end: number) => void;
};
type Props = {
  value: string;
  onChange: (value: string) => void;
  onCommit?: () => void;
  label: string;
  mode?: ReferenceMode;
  references: readonly Reference[];
  definitions?: readonly VariableDefinition[];
  ownName?: string;
  disabled?: boolean;
  multiline?: boolean;
  allowEmpty?: boolean;
  maxLength?: number;
  placeholder?: string;
  describedBy?: string;
  onSelectionChange?: (selection: { start: number; end: number }) => void;
};
/** One editor for arithmetic references and brace templates. Previews never reach draft history. */
export const ReferenceEditor = forwardRef<ReferenceEditorHandle, Props>(
  function ReferenceEditor(inputProps, forwardedRef) {
    const disabled = useControlDisabled(inputProps.disabled);
    const props = { ...inputProps, disabled };
    const latest = useRef(props);
    useLayoutEffect(() => {
      latest.current = props;
    });
    const mount = useRef<HTMLDivElement>(null);
    const suggestions = useRef<HTMLDivElement>(null);
    const appearance = useRef(new Compartment());
    const view = useRef<EditorView | null>(null);
    const session = useRef<ReferenceCompletion | null>(null);
    const close = useRef<(restore?: boolean) => void>(() => {});
    const accept = useRef<(index: number) => void>(() => {});
    const attrs = useRef(new Compartment());
    const editable = useRef(new Compartment());
    const listId = useId();
    const [menu, setMenu] = useState<{
      completion: ReferenceCompletion;
      left: number;
      top: number;
      width: number;
      above: boolean;
    } | null>(null);
    const errors =
      props.allowEmpty && !props.value.trim()
        ? []
        : referenceDiagnostics(
            menu && menu.completion.index >= 0
              ? referenceReplacement(menu.completion, menu.completion.index)
                  .text
              : props.value,
            props.mode ?? "expression",
            props.references,
            props.definitions,
            props.ownName,
          );
    const diagnosticSignature = JSON.stringify(errors);
    const referenceSignature = JSON.stringify(props.references);
    useImperativeHandle(
      forwardedRef,
      () => ({
        focus: () => view.current?.focus(),
        insert: (text) => {
          const editor = view.current;
          if (!editor || latest.current.disabled) return;
          close.current(true);
          editor.dispatch(editor.state.replaceSelection(text), {
            userEvent: "input.complete",
            scrollIntoView: true,
          });
          editor.focus();
        },
        getSelection: () => {
          const selection = view.current?.state.selection.main;
          return session.current?.index !== -1 && session.current
            ? { start: session.current.cursor, end: session.current.cursor }
            : { start: selection?.from ?? 0, end: selection?.to ?? 0 };
        },
        setSelectionRange: (start, end) => {
          close.current(true);
          const editor = view.current;
          if (editor)
            editor.dispatch({
              selection: {
                anchor: Math.min(start, editor.state.doc.length),
                head: Math.min(end, editor.state.doc.length),
              },
            });
        },
      }),
      [],
    );
    useEffect(() => {
      const publishMenu = (completion: ReferenceCompletion | null) => {
        session.current = completion;
        if (
          !completion ||
          !editor.hasFocus ||
          editor.composing ||
          latest.current.disabled
        ) {
          setMenu(null);
          return;
        }
        const caret = editor.coordsAtPos(editor.state.selection.main.head);
        const box = editor.dom.getBoundingClientRect();
        if (!caret) {
          setMenu(null);
          return;
        }
        const width = Math.min(
          Math.max(box.width, 280),
          430,
          window.innerWidth - 16,
        );
        setMenu({
          completion: { ...completion },
          width,
          left: Math.max(
            8,
            Math.min(caret.left, window.innerWidth - width - 8),
          ),
          top:
            window.innerHeight - caret.bottom < 240
              ? caret.top - 5
              : caret.bottom + 5,
          above: window.innerHeight - caret.bottom < 240,
        });
      };
      const replace = (text: string, cursor: number) =>
        editor.dispatch({
          changes: { from: 0, to: editor.state.doc.length, insert: text },
          selection: { anchor: cursor },
          annotations: [internal.of(true), TransactionNoHistory],
          effects: diagnosticsEffect.of(
            latest.current.allowEmpty && !text.trim()
              ? []
              : referenceDiagnostics(
                  text,
                  latest.current.mode ?? "expression",
                  latest.current.references,
                  latest.current.definitions,
                  latest.current.ownName,
                ),
          ),
        });
      const diagnose = () =>
        editor.dispatch({
          effects: diagnosticsEffect.of(
            latest.current.allowEmpty && !editor.state.doc.toString().trim()
              ? []
              : referenceDiagnostics(
                  editor.state.doc.toString(),
                  latest.current.mode ?? "expression",
                  latest.current.references,
                  latest.current.definitions,
                  latest.current.ownName,
                ),
          ),
        });
      const suggest = (explicit = false) => {
        const selection = editor.state.selection.main;
        publishMenu(
          selection.empty
            ? completeReference(
                editor.state.doc.toString(),
                selection.head,
                latest.current.mode ?? "expression",
                latest.current.references,
                explicit,
              )
            : null,
        );
      };
      close.current = (restore = false) => {
        const current = session.current;
        session.current = null;
        setMenu(null);
        if (restore && current && current.index >= 0)
          replace(current.text, current.cursor);
      };
      accept.current = (index) => {
        const current = session.current;
        if (!current) return;
        const next = referenceReplacement(current, index, true);
        if (next.text.length > (latest.current.maxLength ?? 500)) return;
        close.current();
        replace(current.text, current.cursor);
        // Confirmation is one real edit. The parent controls autosave and overlay draft history.
        editor.dispatch({
          changes: { from: 0, to: editor.state.doc.length, insert: next.text },
          selection: { anchor: next.cursor },
          annotations: internal.of(true),
          userEvent: "input.complete",
        });
        latest.current.onChange(next.text);
        editor.focus();
        diagnose();
      };
      const editor = new EditorView({
        parent: mount.current!,
        state: EditorState.create({
          doc: latest.current.value,
          extensions: [
            referenceEditorTheme,
            appearance.current.of(
              latest.current.multiline ? multilineReferenceTheme : [],
            ),
            history(),
            keymap.of([...defaultKeymap, ...historyKeymap]),
            diagnosticsField,
            EditorView.lineWrapping,
            placeholder(latest.current.placeholder ?? ""),
            attrs.current.of(
              EditorView.contentAttributes.of({
                "aria-label": latest.current.label,
              }),
            ),
            editable.current.of([
              EditorView.editable.of(!latest.current.disabled),
              EditorState.readOnly.of(!!latest.current.disabled),
            ]),
            EditorState.transactionFilter.of((transaction) => {
              if (transaction.newDoc.length > (latest.current.maxLength ?? 500))
                return [];
              if (
                !latest.current.multiline &&
                transaction.docChanged &&
                /[\r\n]/.test(transaction.newDoc.toString())
              ) {
                const text = transaction.newDoc
                  .toString()
                  .replace(/[\r\n]+/g, " ");
                return {
                  changes: {
                    from: 0,
                    to: transaction.startState.doc.length,
                    insert: text,
                  },
                  selection: {
                    anchor: Math.min(
                      transaction.newSelection.main.head,
                      text.length,
                    ),
                  },
                };
              }
              return transaction;
            }),
            EditorView.updateListener.of((update) => {
              if (
                update.docChanged &&
                !update.transactions.some((transaction) =>
                  transaction.annotation(internal),
                )
              ) {
                session.current = null;
                latest.current.onChange(update.state.doc.toString());
                // Decorations are updated in the React effect; no nested dispatch during an update.
                requestAnimationFrame(() => {
                  if (view.current === editor) {
                    diagnose();
                    suggest();
                  }
                });
              } else if (
                update.selectionSet &&
                !update.transactions.some((transaction) =>
                  transaction.annotation(internal),
                )
              ) {
                close.current();
                requestAnimationFrame(() => {
                  if (view.current === editor) suggest();
                });
              }
              if (update.selectionSet)
                latest.current.onSelectionChange?.({
                  start: update.state.selection.main.from,
                  end: update.state.selection.main.to,
                });
            }),
            Prec.highest(
              EditorView.domEventHandlers({
                keydown: (event) => {
                  if (event.isComposing || latest.current.disabled)
                    return false;
                  if (
                    (event.ctrlKey || event.metaKey) &&
                    event.code === "Space"
                  ) {
                    event.preventDefault();
                    close.current(true);
                    suggest(true);
                    return true;
                  }
                  const current = session.current;
                  if (
                    !current &&
                    event.key === "Enter" &&
                    latest.current.onCommit
                  ) {
                    event.preventDefault();
                    latest.current.onCommit();
                    return true;
                  }
                  if (!current) return false;
                  if (event.altKey || event.ctrlKey || event.metaKey) {
                    close.current(true);
                    return false;
                  }
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    const direction = event.key === "ArrowDown" ? 1 : -1;
                    const index =
                      current.index < 0
                        ? direction === 1
                          ? 0
                          : current.items.length - 1
                        : (current.index + direction + current.items.length) %
                          current.items.length;
                    const next = referenceReplacement(current, index);
                    if (next.text.length <= (latest.current.maxLength ?? 500)) {
                      replace(next.text, next.cursor);
                      publishMenu({ ...current, index });
                    }
                    return true;
                  }
                  if ([" ", "Enter", "Tab"].includes(event.key)) {
                    event.preventDefault();
                    accept.current(Math.max(0, current.index));
                    return true;
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    close.current(true);
                    return true;
                  }
                  if (current.index >= 0 && event.key === "Backspace") {
                    event.preventDefault();
                    const next = referenceBackspace(current);
                    close.current();
                    replace(current.text, current.cursor);
                    editor.dispatch({
                      changes: {
                        from: 0,
                        to: editor.state.doc.length,
                        insert: next.text,
                      },
                      selection: { anchor: next.cursor },
                      userEvent: "delete.backward",
                    });
                    return true;
                  }
                  if (current.index >= 0) {
                    if (
                      ["+", "-", "*", "/", ")"].includes(event.key) &&
                      (latest.current.mode ?? "expression") === "expression"
                    )
                      accept.current(current.index);
                    else close.current(true);
                  }
                  return false;
                },
                blur: () => {
                  close.current(true);
                  latest.current.onCommit?.();
                  return false;
                },
                pointerdown: () => {
                  close.current(true);
                  return false;
                },
                compositionstart: () => {
                  close.current(true);
                  return false;
                },
              }),
            ),
          ],
        }),
      });
      view.current = editor;
      diagnose();
      const hide = (event: Event) => {
        if (
          event.target instanceof Element &&
          suggestions.current?.contains(event.target)
        )
          return;
        if (event.type === "scroll" && session.current) {
          publishMenu(session.current);
          return;
        }
        close.current(true);
      };
      window.addEventListener("resize", hide);
      window.addEventListener("scroll", hide, true);
      return () => {
        window.removeEventListener("resize", hide);
        window.removeEventListener("scroll", hide, true);
        view.current = null;
        editor.destroy();
      };
    }, []);
    useEffect(() => {
      const editor = view.current;
      if (!editor) return;
      // The parent holds typed text while a keyboard suggestion is only previewed.
      if (
        props.value !== editor.state.doc.toString() &&
        props.value !== session.current?.text
      ) {
        close.current();
        editor.dispatch({
          changes: {
            from: 0,
            to: editor.state.doc.length,
            insert: props.value,
          },
          selection: {
            anchor: Math.min(
              editor.state.selection.main.head,
              props.value.length,
            ),
          },
          annotations: [internal.of(true), TransactionNoHistory],
        });
      }
      if (session.current?.index === undefined || session.current.index < 0)
        editor.dispatch({
          effects: diagnosticsEffect.of(JSON.parse(diagnosticSignature)),
        });
    }, [props.value, diagnosticSignature]);
    useEffect(() => {
      const editor = view.current;
      if (!editor) return;
      editor.dispatch({
        effects: [
          appearance.current.reconfigure(
            props.multiline ? multilineReferenceTheme : [],
          ),
          editable.current.reconfigure([
            EditorView.editable.of(!props.disabled),
            EditorState.readOnly.of(!!props.disabled),
          ]),
          attrs.current.reconfigure(
            EditorView.contentAttributes.of({
              "aria-label": props.label,
              role: props.multiline ? "textbox" : "combobox",
              "aria-readonly": String(!!props.disabled),
              "aria-autocomplete": "list",
              "aria-haspopup": "listbox",
              ...(props.multiline ? {} : { "aria-expanded": String(!!menu) }),
              ...(props.describedBy ||
              errors.length ||
              props.multiline ||
              props.placeholder
                ? {
                    "aria-describedby": [
                      props.describedBy,
                      !props.multiline && props.placeholder
                        ? `${listId}-placeholder`
                        : "",
                      props.multiline ? `${listId}-suggestions` : "",
                      errors.length ? `${listId}-errors` : "",
                    ]
                      .filter(Boolean)
                      .join(" "),
                  }
                : {}),
              ...(errors.length ? { "aria-invalid": "true" } : {}),
              ...(menu ? { "aria-controls": listId } : {}),
              ...(menu && menu.completion.index >= 0
                ? {
                    "aria-activedescendant": `${listId}-${menu.completion.index}`,
                  }
                : {}),
            }),
          ),
        ],
      });
      // CodeMirror supplies textbox-only attributes. The combobox exposes its hint as a description.
      if (props.multiline) {
        editor.contentDOM.setAttribute("aria-multiline", "true");
        if (props.placeholder)
          editor.contentDOM.setAttribute("aria-placeholder", props.placeholder);
      } else {
        editor.contentDOM.removeAttribute("aria-multiline");
        editor.contentDOM.removeAttribute("aria-placeholder");
      }
      if (props.disabled) close.current(true);
    }, [
      props.disabled,
      props.label,
      props.multiline,
      props.placeholder,
      props.describedBy,
      menu,
      errors.length,
      listId,
    ]);
    useEffect(() => {
      close.current(true);
    }, [referenceSignature]);
    useEffect(() => {
      if (menu?.completion.index !== undefined && menu.completion.index >= 0)
        document
          .getElementById(`${listId}-${menu.completion.index}`)
          ?.scrollIntoView({ block: "nearest" });
    }, [menu?.completion.index, listId]);
    return (
      <>
        <div
          {...stylex.props(
            styles.editor,
            focusStyles.within,
            props.disabled && styles.disabled,
          )}
          ref={mount}
          title={errors[0]?.message}
        />
        {!props.multiline && props.placeholder && (
          <span
            {...stylex.props(accessibility.visuallyHidden)}
            id={`${listId}-placeholder`}
          >
            {props.placeholder}
          </span>
        )}
        {props.multiline && (
          <output
            {...stylex.props(accessibility.visuallyHidden)}
            id={`${listId}-suggestions`}
          >
            {menu ? "Suggestions open" : "Suggestions closed"}
          </output>
        )}
        {errors.length > 0 && (
          <span
            {...stylex.props(accessibility.visuallyHidden)}
            id={`${listId}-errors`}
          >
            {errors.map((error) => error.message).join(". ")}
          </span>
        )}
        {menu &&
          createPortal(
            <div
              ref={suggestions}
              {...stylex.props(
                styles.popup,
                styles.position(menu.left, menu.top, menu.width),
                menu.above && styles.above,
              )}
              role="presentation"
              onMouseDown={(event) => event.preventDefault()}
            >
              <div
                {...stylex.props(styles.list)}
                id={listId}
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- CodeMirror owns focus and previews rich options through aria-activedescendant; a native select cannot provide this interaction.
                role="listbox"
                aria-label={
                  props.mode === "automation-template"
                    ? "Available variables"
                    : "Metrics and variables"
                }
              >
                {menu.completion.items.map((ref, index) => (
                  <div
                    key={`${ref.kind}-${ref.name}`}
                    {...stylex.props(
                      styles.option,
                      menu.completion.index === index && styles.selected,
                    )}
                    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- This option belongs to the editor-owned ARIA listbox, not a native select.
                    role="option"
                    tabIndex={-1}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        accept.current(index);
                      }
                    }}
                    id={`${listId}-${index}`}
                    aria-selected={menu.completion.index === index}
                    title={`${ref.name} | ${ref.detail}`}
                    onClick={() => accept.current(index)}
                  >
                    <span {...stylex.props(styles.name)}>{ref.name}</span>
                    <small {...stylex.props(styles.detail)}>
                      {props.mode === "field" || ref.kind === "metric"
                        ? ref.detail
                        : ref.kind}
                    </small>
                  </div>
                ))}
              </div>
              <div {...stylex.props(styles.hint)}>
                <span>
                  <Keycap>↑</Keycap>
                  <Keycap>↓</Keycap> preview
                </span>
                <span>
                  <Keycap>Space</Keycap> confirm
                </span>
              </div>
            </div>,
            document.body,
          )}
      </>
    );
  },
);

// Keyboard previews and restores must not become independent undo steps.
const TransactionNoHistory = Transaction.addToHistory.of(false);

const styles = stylex.create({
  editor: {
    width: "100%",
    minWidth: 0,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.control,
    backgroundColor: colors["--input"],
    color: colors["--text"],
    fontSize: type.body,
  },
  disabled: { opacity: 0.5 },
  error: {
    textDecorationLine: "underline",
    textDecorationStyle: "wavy",
    textDecorationColor: colors["--danger"],
    textUnderlineOffset: 3,
    textDecorationSkipInk: "none",
  },
  popup: {
    position: "fixed",
    zIndex: 2000,
    backgroundColor: colors["--raised"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.control,
    boxShadow: "0 6px 20px #0003",
    color: colors["--text"],
    fontSize: type.body,
    overflow: "hidden",
  },
  position: (left: number, top: number, width: number) => ({
    left,
    top,
    width,
  }),
  above: { transform: "translateY(-100%)" },
  list: { maxHeight: "min(210px, 35vh)", overflowY: "auto" },
  option: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.lg,
    paddingBlock: space.sm,
    paddingInline: space.md,
    cursor: "pointer",
    backgroundColor: { default: "transparent", ":hover": colors["--hover"] },
  },
  selected: { backgroundColor: colors["--hover"] },
  name: { minWidth: 0, overflowWrap: "anywhere" },
  detail: { color: colors["--muted"], fontSize: type.caption },
  hint: {
    display: "flex",
    justifyContent: "space-between",
    gap: space.md,
    paddingBlock: space.xs,
    paddingInline: space.md,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    color: colors["--muted"],
    fontSize: type.caption,
  },
});
