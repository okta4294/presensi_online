"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
}

interface ConfirmDialogProps {
  state: ConfirmState | null;
  onClose: () => void;
}

export function ConfirmDialog({ state, onClose }: ConfirmDialogProps) {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!state) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    cancelBtnRef.current?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "Tab") {
        const focusables = [cancelBtnRef.current, confirmBtnRef.current].filter(
          Boolean
        ) as HTMLElement[];
        if (focusables.length < 2) return;
        e.preventDefault();
        const nextIdx = document.activeElement === focusables[0] ? 1 : 0;
        focusables[nextIdx].focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prevFocused?.focus();
    };
  }, [state, onClose]);

  if (!state) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-xl border border-border bg-card p-5 shadow-lg space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-1.5">
          <h2 id="confirm-dialog-title" className="text-base font-bold text-foreground">
            {state.title}
          </h2>
          <p className="text-sm text-muted-foreground">{state.message}</p>
        </div>
        <div className="flex justify-end gap-2">
          <Button ref={cancelBtnRef} type="button" variant="outline" onClick={onClose}>
            Batal
          </Button>
          <Button
            ref={confirmBtnRef}
            type="button"
            variant={state.destructive ? "destructive" : "default"}
            onClick={() => {
              const fn = state.onConfirm;
              onClose();
              fn();
            }}
          >
            {state.confirmLabel || "Lanjutkan"}
          </Button>
        </div>
      </div>
    </div>
  );
}
