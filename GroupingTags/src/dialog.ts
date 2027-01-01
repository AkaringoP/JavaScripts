/** @fileoverview What the script's windows have in common. */

export function makeButton(
  text: string,
  kind: 'primary' | 'outline',
): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  // Danbooru's own classes.
  el.className =
    kind === 'primary'
      ? 'button-primary button-sm'
      : 'button-outline-primary button-sm';
  el.textContent = text;
  return el;
}

export interface Dialog {
  dialog: HTMLDialogElement;
  title: HTMLHeadingElement;
  /** What stands between the title and the status. */
  body: HTMLDivElement;
  /** Replaces the paragraphs. */
  setTexts(texts: string[]): void;
  /** A line under the paragraphs, which is read out when it changes. */
  setStatus(text: string, isError?: boolean): void;
  /** The row of buttons. */
  actions: HTMLDivElement;
}

let made = 0;

/** Makes a window, and does not open it yet. */
export function makeDialog(heading: string, texts: string[]): Dialog {
  const dialog = document.createElement('dialog');
  dialog.className = 'grouping-tags-dialog';
  const title = document.createElement('h2');
  // One window can open over another.
  title.id = `grouping-tags-dialog-title-${++made}`;
  title.textContent = heading;
  dialog.setAttribute('aria-labelledby', title.id);
  const body = document.createElement('div');
  const status = document.createElement('p');
  status.className = 'grouping-tags-dialog-status';
  status.setAttribute('role', 'status');
  const actions = document.createElement('div');
  actions.className = 'grouping-tags-dialog-actions';
  dialog.append(title, body, status, actions);

  const setTexts = (paragraphs: string[]) => {
    body.replaceChildren(
      ...paragraphs.map(text => {
        const p = document.createElement('p');
        p.textContent = text;
        return p;
      }),
    );
  };
  setTexts(texts);
  return {
    dialog,
    title,
    body,
    setTexts,
    setStatus: (text, isError = false) => {
      status.textContent = text;
      status.classList.toggle('gt-error', isError);
    },
    actions,
  };
}
