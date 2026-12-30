/** iPhones and iPads lay the on-screen keyboard over the page instead of making room for it. This tells dialogs how much can really be seen, so their buttons stay in reach. */
export const followKeyboard = () => {
  const view = window.visualViewport;
  if (!view) return;
  const root = document.documentElement;
  const measure = () => {
    const open = view.scale < 1.05 && root.clientHeight - view.height > 120;
    root.toggleAttribute('data-keyboard', open);
    root.style.setProperty('--seen-top', `${Math.max(0, view.offsetTop)}px`);
    root.style.setProperty('--seen-height', `${view.height}px`);
  };
  view.addEventListener('resize', measure);
  view.addEventListener('scroll', measure);
};
