import { useEffect, useRef } from "react";
import * as monaco from "monaco-editor";
import { registerObjectScriptLanguage, getObjectScriptLanguageId } from "../monaco/objectscript-language";
import { registerAllBuiltinThemes } from "../themes/registry";

interface DiffEditorViewProps {
  /** Document name, used to pick the ObjectScript grammar. */
  docName: string;
  original: string;
  modified: string;
  theme?: string;
}

/** Read-only side-by-side diff (Monaco DiffEditor): original on the left, modified on the right. */
function DiffEditorView({ docName, original, modified, theme = "vs-dark" }: DiffEditorViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const editorRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    let cancelled = false;
    let disposeAll: (() => void) | null = null;
    registerAllBuiltinThemes(monaco);
    registerObjectScriptLanguage(monaco).then(() => {
      if (cancelled || !containerRef.current) return;
      const language = getObjectScriptLanguageId(docName);
      const originalModel = monaco.editor.createModel(original, language);
      const modifiedModel = monaco.editor.createModel(modified, language);
      const editor = monaco.editor.createDiffEditor(containerRef.current, {
        automaticLayout: true,
        readOnly: true,
        originalEditable: false,
        renderSideBySide: true,
        fontSize: 14,
        theme: themeRef.current,
      });
      editor.setModel({ original: originalModel, modified: modifiedModel });
      editorRef.current = editor;
      disposeAll = () => {
        editor.dispose();
        originalModel.dispose();
        modifiedModel.dispose();
      };
    });
    return () => {
      cancelled = true;
      editorRef.current = null;
      disposeAll?.();
    };
  }, [docName, original, modified]);

  useEffect(() => {
    monaco.editor.setTheme(theme);
  }, [theme]);

  return <div ref={containerRef} style={{ width: "100%", height: "100%" }} />;
}

export default DiffEditorView;
