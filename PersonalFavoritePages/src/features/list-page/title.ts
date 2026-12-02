// The list page's tab title (phase 2, T2.4 #10; Resolved 25).

/**
 * The tab title the page had before retitleListPage replaced it, so the
 * list page can give it back when it stands down (no 404 page there).
 */
export let titleBeforeList: string | null = null;

/**
 * Sets the list page's tab title the moment the parser creates <title>,
 * instead of at DOMContentLoaded, so "Page not found" never shows in the
 * tab. Gives up once the document has loaded.
 */
export function retitleListPage(): void {
  const title = 'Favorite Pages | Danbooru';
  const apply = () => {
    if (document.title === title) return document.readyState !== 'loading';
    if (document.querySelector('title')) {
      if (titleBeforeList === null) titleBeforeList = document.title;
      document.title = title;
    }
    return false;
  };
  if (apply()) return;
  const observer = new MutationObserver(() => {
    if (apply()) observer.disconnect();
  });
  observer.observe(document, {childList: true, subtree: true});
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      apply();
      observer.disconnect();
    },
    {once: true},
  );
}
