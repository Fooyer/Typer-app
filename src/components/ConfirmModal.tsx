import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

export interface ConfirmOptions {
  title: string;
  /** Extra lines under the title (document, connection · namespace, SQL excerpt…). */
  details?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  /** Shows the "don't ask again this session" checkbox. */
  allowSkip?: boolean;
}

export interface ConfirmResult {
  confirmed: boolean;
  skipSession: boolean;
}

function ConfirmModal({ options, onDone }: { options: ConfirmOptions; onDone: (r: ConfirmResult) => void }) {
  const [skip, setSkip] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);
  const answer = (confirmed: boolean) => onDone({ confirmed, skipSession: confirmed && skip });

  return (
    <div
      className="modal-overlay"
      onClick={() => answer(false)}
      onKeyDown={(event) => {
        if (event.key === "Escape") answer(false);
        // Enter confirms, except on a focused button/checkbox (native behavior; Cancelar is the default focus).
        else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement) && !(event.target instanceof HTMLInputElement))
          answer(true);
      }}
    >
      <div className="modal confirm-modal" role="alertdialog" onClick={(event) => event.stopPropagation()}>
        <h4>{options.title}</h4>
        {options.details?.map((line, i) => (
          <p key={i} className="confirm-detail">
            {line}
          </p>
        ))}
        {options.allowSkip && (
          <label className="confirm-skip">
            <input type="checkbox" checked={skip} onChange={(event) => setSkip(event.target.checked)} /> Não
            perguntar de novo nesta sessão
          </label>
        )}
        <div className="modal-actions">
          <button type="button" ref={cancelRef} onClick={() => answer(false)}>
            {options.cancelLabel ?? "Cancelar"}
          </button>
          <button type="button" onClick={() => answer(true)}>
            {options.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Promise-based in-app confirm (native confirm() freezes the webview). Resolves on any answer. */
export function confirmDialog(options: ConfirmOptions): Promise<ConfirmResult> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const finish = (result: ConfirmResult) => {
      root.unmount();
      host.remove();
      resolve(result);
    };
    root.render(<ConfirmModal options={options} onDone={finish} />);
  });
}
