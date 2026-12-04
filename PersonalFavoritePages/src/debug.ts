/**
 * @param event
 * @return Whether the person caused the event (a click, a key), not a
 *     script on the page: what deletes something asks for it (final
 *     review R17). A test build takes every event, as jsdom's are never
 *     trusted; the published build is tested for it by itself
 *     (sync-settings.test.mjs).
 */
export function isUserEvent(event: Event): boolean {
  return event.isTrusted || import.meta.env.MODE === 'test';
}

/**
 * The test build's hook (vite build --mode test). The tests in test/ run the
 * bundle in jsdom and reach the script's internals by name through
 * `window.pfpProbe(expression)`, which evaluates the expression with the
 * names given here in scope. Only a test build calls this: a production
 * build drops the call, and with it this function.
 * @param names The names the tests may use. A value that changes is given
 *     as a getter, read again on every call.
 */
export function exposeForTests(names: Record<string, unknown>): void {
  const keys = Object.keys(names);
  (window as unknown as {pfpProbe: (expr: string) => unknown}).pfpProbe = (
    expr: string,
  ) =>
    new Function(...keys, `return (${expr});`)(...keys.map(key => names[key]));
}
