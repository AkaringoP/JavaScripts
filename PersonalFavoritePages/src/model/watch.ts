// Feature C: which saved pages can be watched for new items.
import {classify} from './url';

/**
 * Whether a saved address may be watched: a post search or a list. C.2
 * narrows this to the lists Danbooru orders by id.
 * @param url A stored address.
 */
export function canHoldWatch(url: string): boolean {
  const type = classify(url);
  return type === 'post-search' || type === 'list';
}
