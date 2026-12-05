import type { ReactNode } from "react";
import { Button } from "../primitives/Button";
import { Dialog } from "./Dialog";

export interface ConfirmDialogProps {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmTone?: "primary" | "danger";
  busy?: boolean;
  dismissible?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel = "確認",
  cancelLabel = "取消",
  confirmTone = "primary",
  busy = false,
  dismissible = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog
      className="cy-stack-top"
      open={open}
      title={title}
      description={description}
      onClose={onCancel}
      dismissible={dismissible&&!busy}
      showCloseButton={false}
      size="small"
      footer={
        <div className="cy-dialog-action-row">
          <Button type="button" tone="secondary" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button type="button" tone={confirmTone} busy={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      {children}
    </Dialog>
  );
}
