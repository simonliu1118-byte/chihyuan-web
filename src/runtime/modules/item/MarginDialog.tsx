import { useState, type ReactNode } from "react";
import { Dialog, type DialogSize } from "../../../ui/overlays/Dialog";

/** A small button that opens a dialog; the only way this area explains itself (no hover tips). */
export function MarginDialogButton({ label, buttonText, title, size = "small", className = "cy-op-button compact soft", dialogClassName, children }: {
  label: string; buttonText: ReactNode; title: ReactNode; size?: DialogSize; className?: string; dialogClassName?: string; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={className} aria-label={label} onClick={() => setOpen(true)}>{buttonText}</button>
    <Dialog open={open} title={title} size={size} className={dialogClassName} showCloseButton={false} onClose={() => setOpen(false)}
      footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={() => setOpen(false)}>關閉</button></div>}>
      {children}
    </Dialog>
  </>;
}
