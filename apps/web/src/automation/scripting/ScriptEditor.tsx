import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { setDiagnostics } from "@codemirror/lint";
import { createScriptLanguageClient } from "./script-language-client";
import type { ScriptDiagnostic } from "./script-language";
import { javascript } from "@codemirror/lang-javascript";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import {
  autocompletion,
  completionKeymap,
  acceptCompletion,
} from "@codemirror/autocomplete";
import type { Stream3Client } from "@stream3/client";
import {
  developerOperationUsesConnection,
  developerOperationIds,
  type AutomationStep,
} from "@stream3/contracts";
import { codeEditorTheme } from "../../editor/code-editor-theme";
import { colors, syntax } from "../../ui/tokens.stylex";
import { Field, Input } from "../../ui/Field";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { CheckboxField } from "../../ui/Checkbox";
import { Section } from "../../ui/Section";
import { OperationPermissionInputs } from "../developer/OperationPermissionInputs";
const styles = stylex.create({
  editor: {
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: 4,
    minWidth: 0,
  },
  keyword: { color: syntax["--css-keyword"] },
  string: { color: syntax["--css-value"] },
  comment: { color: syntax["--css-comment"] },
  number: { color: syntax["--css-number"] },
});
type Script = Extract<AutomationStep, { type: "script" }>;
export function ScriptEditor({
  step,
  change,
  client,
}: {
  step: Script;
  change: (step: Script) => void;
  client: Stream3Client;
}) {
  const [operationFilter, setOperationFilter] = useState("");
  const element = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const language = useRef<ReturnType<typeof createScriptLanguageClient> | null>(
    null,
  );
  const current = useRef({ step, change, client });
  useEffect(() => {
    current.current = { step, change, client };
  });
  const [validation, setValidation] = useState<{
    source: string;
    error: string | null;
    diagnostics: ScriptDiagnostic[];
  } | null>(null);
  useEffect(() => {
    if (!element.current) return;
    const checker = createScriptLanguageClient();
    language.current = checker;
    let variableRequest: AbortController | undefined;
    const editor = new EditorView({
      parent: element.current,
      state: EditorState.create({
        doc: current.current.step.source,
        extensions: [
          codeEditorTheme,
          javascript({ typescript: true }),
          lineNumbers(),
          history(),
          EditorView.lineWrapping,
          syntaxHighlighting(
            HighlightStyle.define([
              {
                tag: tags.keyword,
                class: stylex.props(styles.keyword).className,
              },
              {
                tag: tags.string,
                class: stylex.props(styles.string).className,
              },
              {
                tag: tags.comment,
                class: stylex.props(styles.comment).className,
              },
              {
                tag: tags.number,
                class: stylex.props(styles.number).className,
              },
            ]),
          ),
          autocompletion({
            override: [
              async (context) => {
                const source = context.state.doc.toString();
                try {
                  const response = await checker.request({
                    type: "complete",
                    source,
                    position: context.pos,
                  });
                  if (context.aborted || response.type !== "complete")
                    return null;
                  const entries = response.completions;
                  // Scope and key-prefix hints augment the language service's typed members.
                  const variable = source
                    .slice(0, context.pos)
                    .match(
                      /ctx\.variables\.(?:get|set|increment|delete)\(\s*["']([^"']*)$/,
                    );
                  const key = source
                    .slice(0, context.pos)
                    .match(
                      /ctx\.variables\.(get|set|increment|delete)\(\s*["']([^"']+)["']\s*,\s*["']([^"']*)$/,
                    );
                  const hints = variable
                    ? current.current.step.capabilities.variables.map(
                        (rule) => ({
                          label: rule.scope,
                          type: "text",
                          detail: "Granted variable scope",
                          from: context.pos - variable[1].length,
                          to: context.pos,
                        }),
                      )
                    : key
                      ? current.current.step.capabilities.variables
                          .filter(
                            (rule) =>
                              rule.scope === key[2] &&
                              rule.keyPrefix &&
                              (key[1] === "get" ? rule.read : rule.write),
                          )
                          .map((rule) => ({
                            label: rule.keyPrefix,
                            type: "text",
                            detail: "Granted key prefix",
                            from: context.pos - key[3].length,
                            to: context.pos,
                          }))
                      : [];
                  if (key) {
                    const rules =
                      current.current.step.capabilities.variables.filter(
                        (rule) =>
                          rule.scope === key[2] &&
                          (key[1] === "get" ? rule.read : rule.write),
                      );
                    if (rules.length) {
                      variableRequest?.abort();
                      const abort = new AbortController();
                      variableRequest = abort;
                      context.addEventListener("abort", () => abort.abort(), {
                        onDocChange: true,
                      });
                      try {
                        const result = await current.current.client.request(
                          "/api/automations/values/list",
                          { scope: key[2] },
                          {
                            signal: AbortSignal.any([
                              abort.signal,
                              AbortSignal.timeout(2000),
                            ]),
                          },
                        );
                        const names = Object.keys(result.values)
                          .filter(
                            (name) =>
                              name.startsWith(key[3]) &&
                              rules.some((rule) =>
                                name.startsWith(rule.keyPrefix),
                              ),
                          )
                          .sort()
                          .slice(0, 200);
                        hints.unshift(
                          ...names.map((label) => ({
                            label,
                            type: "text",
                            detail: "Existing variable key",
                            from: context.pos - key[3].length,
                            to: context.pos,
                          })),
                        );
                      } catch {
                        // A disconnected owner still leaves declared-prefix suggestions available.
                      } finally {
                        if (variableRequest === abort)
                          variableRequest = undefined;
                      }
                    }
                  }
                  if (context.aborted) return null;
                  const options = [...hints, ...entries].filter(
                    (entry, index, all) =>
                      all.findIndex((item) => item.label === entry.label) ===
                      index,
                  );
                  if (!options.length) return null;
                  return {
                    from: options[0].from,
                    to: options[0].to,
                    validFor: /[\w.$-]*/,
                    options: options.map((entry) => ({
                      label: entry.label,
                      type: entry.type,
                      detail: entry.detail,
                    })),
                  };
                } catch {
                  return null;
                }
              },
            ],
          }),
          keymap.of([
            { key: "Tab", run: acceptCompletion },
            ...completionKeymap,
            ...defaultKeymap,
            ...historyKeymap,
            indentWithTab,
          ]),
          EditorView.contentAttributes.of({
            "aria-label": "TypeScript source",
            spellcheck: "false",
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const source = update.state.doc.toString();
              if (source !== current.current.step.source)
                current.current.change({
                  ...current.current.step,
                  source,
                  artifact: undefined,
                });
            }
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      view.current = null;
      language.current = null;
      variableRequest?.abort();
      checker.dispose();
      editor.destroy();
    };
  }, []);
  useEffect(() => {
    const editor = view.current;
    if (editor && editor.state.doc.toString() !== step.source)
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: step.source },
      });
  }, [step.source]);
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void Promise.all([
        client.request(
          "/api/automations/script/check",
          { source: step.source },
          { signal: abort.signal },
        ),
        language.current!.request({ type: "check", source: step.source }),
      ])
        .then(([result, checked]) => {
          if (abort.signal.aborted) return;
          const diagnostics =
            checked.type === "check" ? checked.diagnostics : [];
          setValidation({
            source: step.source,
            error: result.error,
            diagnostics,
          });
          const editor = view.current;
          if (editor && editor.state.doc.toString() === step.source)
            editor.dispatch(
              setDiagnostics(
                editor.state,
                diagnostics.map((diagnostic) => ({
                  ...diagnostic,
                  severity: "error",
                })),
              ),
            );
        })
        .catch((error) => {
          if (!abort.signal.aborted) {
            const editor = view.current;
            if (editor && editor.state.doc.toString() === step.source)
              editor.dispatch(setDiagnostics(editor.state, []));
            setValidation({
              source: step.source,
              error:
                error instanceof Error
                  ? error.message
                  : "Could not check TypeScript",
              diagnostics: [],
            });
          }
        });
    }, 400);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [client, step.source]);
  const capabilities = (value: Script["capabilities"]) =>
    change({ ...step, capabilities: value });
  return (
    <>
      <Text size="small" tone="muted">
        Write the body of an async TypeScript action. Return{" "}
        {'{ type: "continue", output: {} }'} or {'{ type: "stop", output: {} }'}
        . Await every ctx call. Imports and direct network or file access are
        unavailable.
      </Text>
      <div ref={element} {...stylex.props(styles.editor)} />
      <Text
        size="small"
        tone={
          validation?.source === step.source &&
          (validation.error || validation.diagnostics.length)
            ? "danger"
            : "muted"
        }
        role={
          validation?.error || validation?.diagnostics.length
            ? "alert"
            : "status"
        }
      >
        {validation?.source === step.source
          ? (validation.error ??
            validation.diagnostics[0]?.message ??
            "Types checked. Save and enable to deploy this revision.")
          : "Checking TypeScript…"}
      </Text>
      {validation?.source === step.source &&
        validation.diagnostics.length > 0 && (
          <Button
            size="small"
            onClick={() => {
              const diagnostic = validation.diagnostics[0];
              view.current?.dispatch({
                selection: { anchor: diagnostic.from, head: diagnostic.to },
                effects: EditorView.scrollIntoView(diagnostic.from),
              });
              view.current?.focus();
            }}
          >
            Go to first error ({validation.diagnostics.length})
          </Button>
        )}
      <Text size="small" tone="muted">
        Ctrl+Space lists options. Tab accepts suggestions. Type diagnostics are
        editor guidance; deployment validates syntax. Preview uses empty
        simulated variables and operations.
      </Text>
      <Section title="Script permissions" open={false}>
        <Text size="small" tone="muted">
          Permissions are pinned with the deployed action. Editing a draft does
          not change queued runs. Use exact global or viewer scopes; prefix
          temporary: for temporary values.
        </Text>
        {step.capabilities.variables.map((rule, index) => (
          <div key={index}>
            <Field label={`Variable scope ${index + 1}`} layout="row">
              <Input
                value={rule.scope}
                onChange={(event) =>
                  capabilities({
                    ...step.capabilities,
                    variables: step.capabilities.variables.map((r, i) =>
                      i === index ? { ...r, scope: event.target.value } : r,
                    ),
                  })
                }
              />
            </Field>
            <Field label={`Key prefix ${index + 1}`} layout="row">
              <Input
                value={rule.keyPrefix}
                onChange={(event) =>
                  capabilities({
                    ...step.capabilities,
                    variables: step.capabilities.variables.map((r, i) =>
                      i === index ? { ...r, keyPrefix: event.target.value } : r,
                    ),
                  })
                }
              />
            </Field>
            <CheckboxField
              label={`Read scope ${index + 1}`}
              checked={rule.read}
              onCheckedChange={(read) =>
                capabilities({
                  ...step.capabilities,
                  variables: step.capabilities.variables.map((r, i) =>
                    i === index ? { ...r, read } : r,
                  ),
                })
              }
            />
            <CheckboxField
              label={`Write scope ${index + 1}`}
              checked={rule.write}
              onCheckedChange={(write) =>
                capabilities({
                  ...step.capabilities,
                  variables: step.capabilities.variables.map((r, i) =>
                    i === index ? { ...r, write } : r,
                  ),
                })
              }
            />
            <Button
              size="small"
              onClick={() =>
                capabilities({
                  ...step.capabilities,
                  variables: step.capabilities.variables.filter(
                    (_, i) => i !== index,
                  ),
                })
              }
            >
              Remove variable scope {index + 1}
            </Button>
          </div>
        ))}
        <Button
          size="small"
          disabled={step.capabilities.variables.length >= 16}
          onClick={() =>
            capabilities({
              ...step.capabilities,
              variables: [
                ...step.capabilities.variables,
                { scope: "global", keyPrefix: "", read: true, write: false },
              ],
            })
          }
        >
          Add variable scope
        </Button>
        <Text size="small" tone="muted">
          Each permission grants the named operation's resource inputs. Desktop
          commands, files, HTTP and raw engine requests can grant broad host
          access.
        </Text>
        <Field label="Find operation">
          <Input
            value={operationFilter}
            onChange={(event) => setOperationFilter(event.target.value)}
          />
        </Field>
        {developerOperationIds
          .filter((id) => id.includes(operationFilter.toLowerCase()))
          .map((id) => {
            const rule = step.capabilities.operations.find(
              (rule) => rule.id === id,
            );
            return (
              <div key={id}>
                <CheckboxField
                  label={`Allow ${id}`}
                  checked={!!rule}
                  onCheckedChange={(checked) =>
                    capabilities({
                      ...step.capabilities,
                      operations: checked
                        ? [
                            ...step.capabilities.operations,
                            {
                              id,
                              ...(developerOperationUsesConnection(id)
                                ? {
                                    connectionId: "",
                                  }
                                : {}),
                            },
                          ]
                        : step.capabilities.operations.filter(
                            (rule) => rule.id !== id,
                          ),
                    })
                  }
                />
                {rule && (
                  <OperationPermissionInputs
                    operation={id}
                    inputs={rule.inputs}
                    onChange={(inputs) =>
                      capabilities({
                        ...step.capabilities,
                        operations: step.capabilities.operations.map((entry) =>
                          entry === rule ? { ...entry, inputs } : entry,
                        ),
                      })
                    }
                  />
                )}
                {rule && developerOperationUsesConnection(id) && (
                  <Field label={`${id} connection`} layout="row">
                    <Input
                      value={rule.connectionId ?? ""}
                      onChange={(event) =>
                        capabilities({
                          ...step.capabilities,
                          operations: step.capabilities.operations.map((r) =>
                            r.id === id
                              ? { ...r, connectionId: event.target.value }
                              : r,
                          ),
                        })
                      }
                    />
                  </Field>
                )}
              </div>
            );
          })}
      </Section>
    </>
  );
}
