import { useEffect, useRef } from "react";
import type { HookEventDefinition } from "@perfectly/contracts";
import { basicSetup } from "codemirror";
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { classHighlighter } from "@lezer/highlight";
import { javascript } from "@codemirror/lang-javascript";
import { autocompletion } from "@codemirror/autocomplete";
import { setDiagnostics } from "@codemirror/lint";

export default function HookCode({ value, definition, change, error }: {
  value: string; definition: HookEventDefinition; change: (value: string) => void; error: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>();
  useEffect(() => {
    const options = [
      ...Object.entries(definition.parameters).flatMap(([object, paths]) => [object, ...paths.split(", ").map(key => object + "." + key)])
        .map(label => ({ label, type: "property" })),
      ...definition.methods.map(method => ({ label: method.split("(")[0], detail: method, type: "function" })),
    ];
    const editor = new EditorView({ parent: container.current!, state: EditorState.create({ doc: value, extensions: [
      basicSetup, javascript(),
      // Keep the default light palette and expose stable token classes for dark mode.
      syntaxHighlighting(defaultHighlightStyle), syntaxHighlighting(classHighlighter),
      EditorView.contentAttributes.of({ "aria-label": "回调脚本", spellcheck: "false" }),
      autocompletion({ override: [context => {
        const word = context.matchBefore(/[\w.]*/);
        if (!word || (word.from === word.to && !context.explicit)) return null;
        return { from: word.from, options, validFor: /^[\w.]*$/ };
      }] }),
      EditorView.updateListener.of(update => { if (update.docChanged) change(update.state.doc.toString()); }),
    ] }) });
    view.current = editor;
    return () => { editor.destroy(); view.current = undefined; };
  }, [definition.event]);
  useEffect(() => {
    const editor = view.current;
    if (editor && value !== editor.state.doc.toString()) editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
  }, [value]);
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const at = /第(\d+)行第(\d+)列/.exec(error);
    if (!at) { editor.dispatch(setDiagnostics(editor.state, [])); return; }
    const line = editor.state.doc.line(Math.min(editor.state.doc.lines, Number(at[1])));
    const from = Math.min(line.to, line.from + Number(at[2]) - 1);
    editor.dispatch(setDiagnostics(editor.state, [{ from, to: Math.min(line.to, from + 1), severity: "error", message: error }]));
    editor.dispatch({ selection: { anchor: from }, scrollIntoView: true });
    editor.focus();
  }, [error]);
  return <div ref={container} className="hook-source" />;
}
