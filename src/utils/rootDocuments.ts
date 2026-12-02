import type { AtelierDocNameEntry } from "../platform/types";
import { collectFiles, rehomeDocName, type TreeNode } from "./documentTree";

function isClassDoc(name: string): boolean {
  return name.toLowerCase().endsWith(".cls");
}

/** Names of the `.cls` documents in a root's document list (what the export dialog offers). */
export function classDocNames(docs: AtelierDocNameEntry[]): string[] {
  return docs.filter((doc) => isClassDoc(doc.name)).map((doc) => doc.name);
}

/** Class names (no `.cls`) of a root's document list, as fed to the editor's class index. */
export function classIndexNames(docs: AtelierDocNameEntry[]): string[] {
  return classDocNames(docs).map((name) => name.replace(/\.cls$/i, ""));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** When a `.cls` document is renamed, fixes the name on its `Class …` declaration line. Returns the
 * same array when nothing changes, a copy otherwise. */
export function rewriteClassDeclaration(
  lines: string[],
  oldDocName: string,
  newDocName: string,
): string[] {
  if (!isClassDoc(oldDocName)) return lines;
  const oldFullName = oldDocName.replace(/\.cls$/i, "");
  const newFullName = newDocName.replace(/\.cls$/i, "");
  const declIndex = lines.findIndex((line) => /^\s*Class\s+/i.test(line));
  if (declIndex < 0) return lines;
  const copy = [...lines];
  copy[declIndex] = copy[declIndex].replace(new RegExp(escapeRegExp(oldFullName)), newFullName);
  return copy;
}

/** Old/new doc name for every file under `node` when its folder path `fromPath` becomes `toPath`
 * (folder rename or drag-and-drop move). */
export function buildRehomePairs(
  node: TreeNode,
  fromPath: string,
  toPath: string,
): { oldDocName: string; newDocName: string }[] {
  return collectFiles(node).map((file) => ({
    oldDocName: file.docName,
    newDocName: rehomeDocName(file.docName, fromPath, toPath),
  }));
}
