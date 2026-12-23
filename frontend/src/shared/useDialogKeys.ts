import { useEffect, type RefObject } from "react";

// Keep keyboard navigation within the active admin dialog.
export function useDialogKeys(
  open: boolean,
  ref: RefObject<HTMLElement | null>,
  dismiss: () => void,
) {
  useEffect(() => {
    if (open) ref.current?.focus();
  }, [open, ref]);
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    function handle(event: KeyboardEvent) {
      if (!dialog || event.defaultPrevented || event.isComposing) return;
      // A disabled refresh button can leave focus on body while data reloads.
      if (
        event.target !== document.body &&
        !dialog.contains(event.target as Node)
      )
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
        return;
      }
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (event.key === "Tab") {
        const list = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            "button:enabled,input:enabled,select:enabled,textarea:enabled,a[href],[tabindex='0']",
          ),
        ).filter((e) => e.tabIndex >= 0 && e.getClientRects().length);
        const first = list[0],
          last = list.at(-1);
        if (
          first &&
          last &&
          (event.shiftKey
            ? target === first || target === dialog || target === document.body
            : target === last || target === document.body)
        ) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
        return;
      }
      const bar = target.closest('[role="tablist"]');
      if (!bar || !target.matches('[role="tab"]')) return;
      const tabs = Array.from(
        bar.querySelectorAll<HTMLButtonElement>('button[role="tab"]:enabled'),
      );
      const i = tabs.findIndex((t) => t === target);
      const to: Record<string, number> = {
        ArrowRight: i + 1,
        ArrowLeft: i - 1,
        Home: 0,
        End: tabs.length - 1,
      };
      if (i < 0 || !Object.hasOwn(to, event.key)) return;
      event.preventDefault();
      const next = tabs[(to[event.key] + tabs.length) % tabs.length];
      next.focus();
      next.click();
    }
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [open, ref, dismiss]);
}
