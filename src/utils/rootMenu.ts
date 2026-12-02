// Pure model of the explorer root-header context menu (labels are pt-BR UI strings).

/** Actions that need the root's RootExplorer handle (mounted lazily). */
export type RootMenuAction = "refresh" | "newFile" | "newClass" | "export";

export type RootMenuItemId = RootMenuAction | "namespace" | "readOnly" | "remove";

export interface RootMenuItem {
  id: RootMenuItemId;
  label: string;
  disabled?: boolean;
  /** Present on checkbox items. */
  checked?: boolean;
  /** True for the "Trocar namespace" item, which opens a submenu. */
  submenu?: boolean;
}

export interface NamespaceMenuItem {
  id: string;
  label: string;
  disabled?: boolean;
  checked?: boolean;
  /** Set on selectable items only. */
  namespace?: string;
}

export function buildRootMenu(input: {
  root: { readOnly?: boolean };
  missing: boolean;
  namespaces: string[];
  loading: boolean;
}): RootMenuItem[] {
  const { root, missing } = input;
  return [
    { id: "refresh", label: "Atualizar", disabled: missing },
    { id: "newFile", label: "Novo arquivo…", disabled: missing },
    { id: "newClass", label: "Nova classe…", disabled: missing },
    { id: "export", label: "Exportar…", disabled: missing },
    { id: "namespace", label: "Trocar namespace", disabled: missing, submenu: true },
    { id: "readOnly", label: "Só leitura", disabled: missing, checked: !!root.readOnly },
    { id: "remove", label: "Remover do workspace" },
  ];
}

export function flattenNamespaceItems(input: {
  namespaces: string[];
  current: string;
  loading: boolean;
}): NamespaceMenuItem[] {
  if (input.namespaces.length === 0) {
    return input.loading
      ? [{ id: "ns:loading", label: "Carregando…", disabled: true }]
      : [{ id: "ns:empty", label: "Nenhum namespace", disabled: true }];
  }
  return input.namespaces.map((ns) => ({
    id: `ns:${ns}`,
    label: ns,
    checked: ns === input.current,
    namespace: ns,
  }));
}
