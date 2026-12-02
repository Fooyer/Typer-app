import type * as Monaco from "monaco-editor";
import { OBJECTSCRIPT_LANGUAGE_IDS } from "./objectscript-language";
import { classifyDefinitionTarget } from "./definitionTarget";
import { resolveDefinition, type DefinitionHost, type DefinitionLocation } from "./definitionResolver";
import { resolveVariableType } from "./objectscriptTypeResolver";

const DEFINITION_SCHEME = "objectscript-def";

/** What App.tsx provides: access to other documents / the server, how to open a location (also
 * recording navigation history), and where to report a definition that couldn't be found. */
export interface DefinitionNavigator {
  host: Omit<DefinitionHost, "variableType">;
  open(location: DefinitionLocation): void;
  notify(message: string): void;
}

let navigator: DefinitionNavigator | null = null;

export function setDefinitionNavigator(next: DefinitionNavigator | null): void {
  navigator = next;
}

/** Go to Definition at `position` (F12 / Ctrl+click). Returns false when there's nothing
 * reference-like under the cursor. */
export async function goToDefinitionAt(
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
): Promise<boolean> {
  const lines = model.getLinesContent();
  const target = classifyDefinitionTarget(lines, position.lineNumber, position.column);
  if (!target) return false;
  const nav = navigator;
  const offline: Omit<DefinitionHost, "variableType"> = {
    fetchDocument: async () => null,
    memberOrigin: async () => null,
    propertyType: async () => null,
  };
  const host: DefinitionHost = {
    ...(nav?.host ?? offline),
    variableType: (name) => resolveVariableType(model, position, name),
  };
  const result = await resolveDefinition(target, lines, position.lineNumber, host);
  if ("error" in result) {
    if (nav) nav.notify(result.error);
    else console.warn(result.error);
    return true;
  }
  nav?.open(result.location);
  return true;
}

// Ctrl+click goes through Monaco's definition provider → editor opener. The provider must answer
// fast (it also runs on Ctrl+hover to draw the link), so it only classifies; the opener resolves.
const pending = new Map<string, { model: Monaco.editor.ITextModel; position: Monaco.Position }>();
let nextPendingId = 0;

let registered = false;

export function registerObjectScriptDefinition(monaco: typeof Monaco): void {
  if (registered) return;
  registered = true;

  monaco.languages.registerDefinitionProvider(OBJECTSCRIPT_LANGUAGE_IDS, {
    provideDefinition(model, position) {
      if (!classifyDefinitionTarget(model.getLinesContent(), position.lineNumber, position.column)) return null;
      const id = String(nextPendingId++);
      pending.set(id, { model, position });
      if (pending.size > 20) pending.delete(pending.keys().next().value!);
      return [
        {
          uri: monaco.Uri.from({ scheme: DEFINITION_SCHEME, path: `/${id}` }),
          range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
        },
      ];
    },
  });

  monaco.editor.registerEditorOpener({
    openCodeEditor(_source, resource) {
      if (resource.scheme !== DEFINITION_SCHEME) return false;
      const entry = pending.get(resource.path.replace(/^\//, ""));
      if (entry && !entry.model.isDisposed()) void goToDefinitionAt(entry.model, entry.position);
      return true;
    },
  });
}
