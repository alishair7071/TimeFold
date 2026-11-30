import { useEffect, useId, useRef, type ReactNode } from "react";

interface DialogProps {
  title: string;
  children: ReactNode;
  onClose: () => void;
}

/**
 * A question in front of everything. The browser's own <dialog>: it keeps the
 * keyboard inside, gives the focus back afterwards, and closes on Escape.
 */
export function Dialog({ title, children, onClose }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-auto w-[460px] rounded-card border border-border bg-surface p-7 text-body text-ink shadow-card backdrop:bg-ink/30"
    >
      <h2 id={titleId} className="text-[18px] font-bold">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </dialog>
  );
}
