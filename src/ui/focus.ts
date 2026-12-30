/* Dialogs here are opened by code (a shortcut, a menu, a search result), so there is no built-in trigger to return focus to.
   This remembers where the person was, which keeps keyboard and screen reader users in place. */
const OVERLAY = '[role="dialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper], .toasts';
let page: HTMLElement | null = null;
if (typeof document !== 'undefined')
  document.addEventListener('focusin', (e) => { if (e.target instanceof HTMLElement && !e.target.closest(OVERLAY)) page = e.target; });

/** Puts focus back on `from`, or on the last place used outside a menu or dialog if that is gone. */
export const returnFocus = (from: Element | null) => {
  const now = document.activeElement;
  if (now && now !== document.body) return; // Something else has taken over on purpose.
  const to = [from, page, document.getElementById('stage')].find((el): el is HTMLElement => el instanceof HTMLElement && el !== document.body && el.isConnected);
  to?.focus({ preventScroll: true });
};

/** A menu fades out after its command has run. If that opened a form, focus must stay there, or the first letters typed are lost. */
export const dontSteal = (e: Event) => { if (document.activeElement && document.activeElement !== document.body) e.preventDefault(); };
