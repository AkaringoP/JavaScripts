// Site map link (PLAN D9-E) (phase 2, T2.4 #11).
import {LIST_PATH, LOG_PREFIX} from '../config';
import {makeElement} from '../ui/dom';

/**
 * Lists the page in the site map's Profile section (/static/site_map, the
 * navbar's "More »"), right under "Favorite groups" (Resolved 21).
 */
export function initSiteMapLink(): void {
  if (location.pathname !== '/static/site_map') return;
  if (document.querySelector('.pfp-sitemap-link')) return;
  const heading = [...document.querySelectorAll('ul > li > h2')].find(
    h2 => h2.textContent!.trim() === 'Profile',
  );
  const list = heading && heading.closest('ul');
  if (!list) {
    console.warn(LOG_PREFIX, 'site map Profile section not found');
    return;
  }
  const item = makeElement('li', {className: 'pfp-sitemap-link'}, [
    makeElement('a', {href: LIST_PATH, text: 'Favorite pages'}),
  ]);
  const groups = list.querySelector('a[href="/favorite_groups"]');
  if (groups) {
    groups.closest('li')!.after(item);
  } else {
    console.warn(LOG_PREFIX, 'site map "Favorite groups" link not found');
    list.appendChild(item);
  }
}
