/** All CSS of the script, put into the page once. */
export const GLOBAL_CSS = `
/* The on/off switch beside the heading of the tag box. The switch itself is
   Danbooru's (input.toggle-switch). */
.grouping-tags-switch {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  margin-left: 0.75rem;
}
/* As high as the letters beside it: its height is 1em. */
.grouping-tags-switch input {
  font-size: 0.75rem;
}
.grouping-tags-switch label {
  font-weight: bold;
  cursor: pointer;
}

.grouping-tags-view-switch {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  align-items: center;
  margin: 5px 0 10px;
}
.grouping-tags-view-switch select {
  width: auto;
  min-width: 80px;
  height: 24px;
  padding: 2px 4px;
  border: 1px solid #ccc;
  border-radius: 4px;
  background-color: #fff;
  color: #000;
  font-size: 14px;
}
.grouping-tags-dark .grouping-tags-view-switch select {
  background-color: #333;
  color: #fff;
}
/* Groups that only this browser has. */
.grouping-tags-status {
  color: #555;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.grouping-tags-dark .grouping-tags-status {
  color: #aaa;
}
/* The server refused the groups. */
.grouping-tags-status.gt-warn {
  color: #9a4b00;
}
.grouping-tags-dark .grouping-tags-status.gt-warn {
  color: #f0a050;
}
.grouping-tags-status:empty {
  display: none;
}
/* Danbooru styles every button: this one is a link. */
.grouping-tags-status button {
  margin: 0 0 0 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--link-color, #0075f8);
  font: inherit;
  cursor: pointer;
}
.grouping-tags-status button:hover {
  text-decoration: underline;
}
/* Each of them publishes something: a finger must not hit the wrong one. */
@media (hover: none) {
  .grouping-tags-status button {
    margin: 0 8px 0 4px;
    padding: 6px 2px;
    font-size: 13px;
  }
}

/* The view of the sidebar by group. */
.grouping-tags-heading {
  margin-top: 10px;
  margin-bottom: 2px;
  border-bottom: 1px solid #777;
  color: #555;
}
.grouping-tags-dark .grouping-tags-heading {
  color: #aaa;
}
/* A group: its name as the page's headings, its color in the line. */
.grouping-tags-heading.gt-group {
  border-bottom: 2px solid var(--group-color);
  color: inherit;
}
/* A gap between the characters and the general tags of a list. No line: the
   colors of the two differ already, and the headings have lines. */
#grouping-tags-custom-list li.tag-type-4 + li.tag-type-0 {
  margin-top: 8px;
}
/* Picks the tags of the group. Its plus is not text of the heading. */
.grouping-tags-heading.gt-group {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.grouping-tags-heading-pick {
  flex-shrink: 0;
  box-sizing: border-box;
  width: 20px;
  height: 20px;
  border-radius: 5px;
  background: linear-gradient(currentColor, currentColor) center / 10px 1.5px
      no-repeat,
    linear-gradient(currentColor, currentColor) center / 1.5px 10px no-repeat;
  opacity: 0.5;
  cursor: pointer;
}
/* Quiet until it is meant: then it has the ground of a button. */
.grouping-tags-heading-pick:hover,
.grouping-tags-heading-pick:focus-visible {
  background-color: rgba(128, 128, 128, 0.25);
  opacity: 1;
}
.grouping-tags-heading-pick:focus-visible {
  outline: 2px solid #0075ff;
  outline-offset: 2px;
}
@media (hover: none) {
  .grouping-tags-heading-pick {
    position: relative;
    width: 24px;
    height: 24px;
    opacity: 0.7;
  }
  .grouping-tags-heading-pick::after {
    content: '';
    position: absolute;
    inset: -6px;
  }
}
#tag-list .grouping-tags-hidden {
  display: none;
}

/* A row of the sidebar with a circle: the circle is placed in it. */
li.grouping-tags-item {
  position: relative;
  padding-left: 20px;
}

/* The circle left of a tag in the sidebar. */
.grouping-tags-indicator {
  display: block;
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 12px;
  height: 12px;
  margin: 0;
  box-sizing: border-box;
  border: 1px solid rgba(0, 0, 0, 0.2);
  border-radius: 50%;
  cursor: pointer;
}
/* Reached with Tab: also a circle that only shows under the mouse. */
.grouping-tags-indicator:focus-visible {
  opacity: 1;
  outline: 2px solid #0075ff;
  outline-offset: 2px;
}
/* A tag in several groups: black or white, a color no group has. */
.grouping-tags-indicator.gt-multi {
  background-color: #000;
  box-shadow: 2px -2px 0 rgba(0, 0, 0, 0.2);
  z-index: 10;
}
.grouping-tags-dark .grouping-tags-indicator.gt-multi {
  background-color: #fff;
}
/* A tag without a group shows its circle only under the mouse. */
.grouping-tags-indicator.gt-ghost {
  background-color: transparent;
  border-color: transparent;
  opacity: 0;
  transition: opacity 0.2s ease-in-out, border-color 0.2s;
}
li:hover .grouping-tags-indicator.gt-ghost {
  opacity: 1;
  border-color: rgba(150, 150, 150, 0.5);
  box-shadow: inset 0 0 4px rgba(0, 0, 0, 0.1);
}
/* The circle whose menu is open glows. */
.grouping-tags-indicator.gt-active,
li:hover .grouping-tags-indicator.gt-active {
  z-index: 11;
  opacity: 1;
  border-color: rgba(110, 180, 255, 0.9);
  box-shadow: 0 0 4px 1px rgba(80, 160, 255, 0.75),
    0 0 10px 3px rgba(80, 160, 255, 0.4);
}
/* The small window that asks for the tags of a group, of the menu's look:
   one list that scrolls, with its buttons in sight. */
.grouping-tags-pick {
  position: absolute;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 230px;
  max-width: calc(100vw - 10px);
  padding: 8px;
  border: 1px solid #ccc;
  border-radius: 10px;
  background-color: #eee;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
  color: #222;
  font-size: 13px;
  line-height: 18px;
}
.grouping-tags-pick.gt-dark {
  border-color: #444;
  background-color: #222;
  color: #eee;
}
.grouping-tags-pick:focus {
  outline: none;
}
.grouping-tags-pick-title {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-bottom: 6px;
}
.grouping-tags-pick-title b {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.grouping-tags-pick-count {
  flex-shrink: 0;
  margin-left: auto;
  color: #595959;
  font-size: 11px;
}
.grouping-tags-pick.gt-dark .grouping-tags-pick-count,
.grouping-tags-pick.gt-dark .grouping-tags-pick-row small {
  color: #aaa;
}
/* Lower where the window has less room. */
.grouping-tags-pick-list {
  flex: 0 1 auto;
  min-height: 0;
  max-height: 300px;
  overflow: hidden auto;
  overscroll-behavior: contain;
  border-block: 1px solid rgba(128, 128, 128, 0.35);
}
.grouping-tags-pick-heading {
  padding: 4px 0 2px;
  font-weight: bold;
}
.grouping-tags-pick-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 2px 4px 2px 2px;
  border-radius: 6px;
  font-weight: normal;
  cursor: pointer;
}
@media (hover: hover) {
  .grouping-tags-pick-row:hover {
    background-color: rgba(128, 128, 128, 0.25);
  }
}
.grouping-tags-pick-row input {
  flex-shrink: 0;
  width: 14px;
  height: 14px;
  margin: 2px 0 0;
  accent-color: var(--group-color);
}
/* The tag, and under it the tag that brings it. */
.grouping-tags-pick-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
}
.grouping-tags-pick-row small {
  color: #595959;
  font-size: 11px;
  line-height: 14px;
}
.grouping-tags-pick-row small:empty {
  display: none;
}
.grouping-tags-pick-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
}
@media (hover: none) {
  .grouping-tags-pick {
    width: 250px;
    font-size: 14px;
    line-height: 20px;
  }
  .grouping-tags-pick-list {
    max-height: 330px;
  }
  .grouping-tags-pick-row {
    padding-block: 6px;
  }
  .grouping-tags-pick-row input {
    width: 18px;
    height: 18px;
    margin-top: 1px;
  }
  .grouping-tags-pick-actions {
    gap: 12px;
  }
  .grouping-tags-pick button {
    min-height: 36px;
    padding-inline: 14px;
    font-size: 14px;
  }
}
/* A touch screen has no mouse to show it, and needs more than 12px to hit. */
@media (hover: none) {
  .grouping-tags-indicator.gt-ghost {
    opacity: 1;
    border-color: rgba(150, 150, 150, 0.5);
  }
  /* 24px from row to row, the least a finger hits well. */
  li.grouping-tags-item {
    padding-block: 3px;
  }
  .grouping-tags-indicator {
    width: 14px;
    height: 14px;
  }
  .grouping-tags-indicator::after {
    content: '';
    position: absolute;
    inset: -5px -5px -5px -14px;
  }
}

.grouping-tags-menu {
  --menu-muted: #888;
  display: flex;
  flex-direction: column;
  position: absolute;
  z-index: 1000;
  box-sizing: border-box;
  max-width: 100vw;
  padding: 2px 4px 4px;
  border: 1px solid #ccc;
  border-radius: 10px;
  background-color: #eee;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
  color: #222;
  font-size: 12px;
  line-height: 20px;
  user-select: none;
  opacity: 0;
  transform: scaleY(0);
  transform-origin: top left;
  transition: opacity 0.3s ease, transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}
.grouping-tags-menu.gt-dark {
  --menu-muted: #777;
  border-color: #444;
  background-color: #222;
  color: #eee;
}
.grouping-tags-menu.gt-dark .grouping-tags-menu-key {
  color: #aaa;
}
.grouping-tags-menu.gt-open {
  opacity: 1;
  transform: none;
}
/* Over its circle, it grows from its lower end. */
.grouping-tags-menu.gt-over {
  transform-origin: bottom left;
}
/* More groups than fit scroll. The half line at the end shows that there are
   more. */
.grouping-tags-menu-list {
  max-height: 170px;
  overflow: hidden auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}
.grouping-tags-menu-list::-webkit-scrollbar {
  width: 0;
}
.grouping-tags-menu-close,
.grouping-tags-menu-row {
  border-radius: 6px;
  cursor: pointer;
}
.grouping-tags-menu-close {
  height: 14px;
  padding-left: 4px;
  line-height: 18px;
}
.grouping-tags-menu-close::before {
  content: '⌃';
}
/* The key that does the same as a click on the line. */
.grouping-tags-menu-key {
  margin-left: auto;
  padding-left: 8px;
  color: #595959;
  font: inherit;
  font-size: 10px;
}
.grouping-tags-menu-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 20px;
  padding-right: 6px;
}
@media (hover: hover) {
  .grouping-tags-menu-close:hover,
  .grouping-tags-menu-row:hover {
    background-color: rgba(128, 128, 128, 0.25);
  }
}
.grouping-tags-menu-circle {
  flex-shrink: 0;
  box-sizing: border-box;
  width: 16px;
  height: 16px;
  border: 2px solid var(--group-color, var(--menu-muted));
  border-radius: 50%;
  transition: background-color 0.2s;
}
.grouping-tags-menu-circle.gt-selected {
  background-color: var(--group-color);
}
.grouping-tags-menu-circle.gt-selected + .grouping-tags-menu-name {
  font-weight: bold;
}
.grouping-tags-menu-circle.gt-plus {
  background: linear-gradient(currentColor, currentColor) center / 8px 2px
      no-repeat,
    linear-gradient(currentColor, currentColor) center / 2px 8px no-repeat;
}
.grouping-tags-menu-name {
  max-width: 16ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
input.grouping-tags-menu-input {
  box-sizing: border-box;
  width: 16ch;
  height: 18px;
  min-width: 0;
  padding: 0 4px;
  border: 1px solid var(--menu-muted);
  border-radius: 4px;
  background-color: transparent;
  color: inherit;
  font-size: inherit;
}
input.grouping-tags-menu-input.gt-invalid {
  border-color: #d32f2f;
}
/* Lines a finger can hit, and the way out at the end, under the thumb. */
@media (hover: none) {
  .grouping-tags-menu {
    min-width: 150px;
    padding: 4px;
    font-size: 14px;
    touch-action: manipulation;
  }
  .grouping-tags-menu-row {
    gap: 8px;
    height: 36px;
    padding: 0 10px 0 6px;
  }
  .grouping-tags-menu-row:active,
  .grouping-tags-menu-close:active {
    background-color: rgba(128, 128, 128, 0.25);
  }
  .grouping-tags-menu-circle {
    width: 18px;
    height: 18px;
  }
  .grouping-tags-menu-list {
    max-height: 234px;
  }
  .grouping-tags-menu-key {
    display: none;
  }
  input.grouping-tags-menu-input {
    flex: 1;
    height: 30px;
    /* A phone zooms into a field with smaller text. */
    font-size: 16px;
  }
  .grouping-tags-menu-close {
    order: 1;
    align-self: flex-end;
    height: 32px;
    margin: 2px;
    padding: 0 16px;
    background-color: #0075ff;
    color: #fff;
    line-height: 32px;
    text-align: center;
  }
  .grouping-tags-menu-close::before {
    content: 'Done';
  }
}

/* One above the other, the newest nearest to the edge. */
.grouping-tags-toasts {
  position: fixed;
  right: 16px;
  bottom: calc(16px + var(--gt-hidden, 0px));
  z-index: 10000;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  max-width: 380px;
  pointer-events: none;
}
@media (max-width: 480px) {
  .grouping-tags-toasts {
    right: 8px;
    bottom: calc(8px + var(--gt-hidden, 0px));
    left: 8px;
    align-items: stretch;
    max-width: none;
  }
}
/* At the bottom of a small screen it could cover the buttons of the window. */
@media (max-width: 660px), (max-height: 560px) {
  .grouping-tags-dialog .grouping-tags-toasts {
    top: 8px;
    bottom: auto;
  }
}
.grouping-tags-toast {
  padding: 10px 16px;
  border-radius: 6px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  color: #fff;
  font-size: 14px;
  line-height: 1.4;
  overflow-wrap: anywhere;
  cursor: pointer;
  pointer-events: auto;
  opacity: 0;
  transform: translateY(20px);
  transition: transform 0.3s, opacity 0.3s;
}
/* White on each has a contrast of 4.5 or more. */
.grouping-tags-toast.gt-success {
  background-color: #006e19;
}
.grouping-tags-toast.gt-warn {
  background-color: #8d4f00;
}
.grouping-tags-toast.gt-error {
  background-color: #c93c37;
}
.grouping-tags-toast.gt-info {
  background-color: #0b57b0;
}
.grouping-tags-toast-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 8px;
}
/* The size of a tag on a card of Mistyped Tag Fixer, which asks about tags
   in the same corner. */
.grouping-tags-toast-actions button {
  position: relative;
  padding: 2px 6px;
  border: 1px solid #fff;
  border-radius: 4px;
  background: #fff;
  color: #0b57b0;
  font: inherit;
  line-height: 1.25;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.grouping-tags-toast-actions button:hover {
  background: #dce9fb;
}
.grouping-tags-toast-actions button:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}
/* A finger gets 44px: the button reaches past its edges as far as it is
   short of that, and looks as it does on a computer. */
@media (pointer: coarse) {
  .grouping-tags-toast-actions button {
    min-width: 44px;
    min-height: 26px;
    padding-top: 0;
    padding-bottom: 0;
  }
  .grouping-tags-toast-actions button::before {
    content: '';
    position: absolute;
    inset: -9px 0;
  }
}
.grouping-tags-toast.gt-shown {
  opacity: 1;
  transform: none;
}

/* The window that asks to verify the account. */
.grouping-tags-dialog {
  width: min(30rem, calc(100vw - 32px));
  padding: 16px;
  border: 1px solid var(--default-border-color, #ccc);
  border-radius: 6px;
  background: var(--body-background-color, #fff);
  color: var(--text-color, #000);
  font-size: 14px;
  line-height: 1.5;
}
.grouping-tags-dialog::backdrop {
  background: rgba(0, 0, 0, 0.5);
}
.grouping-tags-dialog h2 {
  margin: 0 0 8px;
  font-size: 18px;
}
.grouping-tags-dialog p {
  margin: 0 0 8px;
}
.grouping-tags-dialog-status {
  min-height: 1.5em;
  color: var(--muted-text-color, #777);
}
.grouping-tags-dialog-status.gt-error {
  color: var(--error-color, #c00004);
}
.grouping-tags-dialog progress {
  width: 100%;
  margin: 0 0 12px;
}
.grouping-tags-dialog.grouping-tags-wide {
  width: min(44rem, calc(100vw - 16px));
}
/* The history scrolls, and its buttons stay in sight. */
.grouping-tags-history {
  max-height: 60vh;
  margin: 0 0 8px;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}
.grouping-tags-history > li {
  padding: 8px 0;
  border-top: 1px solid var(--default-border-color, #ccc);
}
.grouping-tags-history-head {
  color: var(--muted-text-color, #777);
  font-size: 12px;
}
.grouping-tags-changes {
  margin: 2px 0;
  padding: 0;
  list-style: none;
  overflow-wrap: anywhere;
}
/* As Danbooru draws its own changes. */
.grouping-tags-changes ins {
  color: var(--diff-list-added-color, #00882c);
  text-decoration: none;
}
.grouping-tags-changes del {
  color: var(--diff-list-removed-color, #c00004);
  text-decoration: none;
}
.grouping-tags-history-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 4px;
}
.grouping-tags-question {
  margin-top: 8px;
  padding: 8px;
  border: 1px solid var(--default-border-color, #ccc);
  border-radius: 4px;
}
.grouping-tags-dialog details {
  margin: 0 0 8px;
}
.grouping-tags-dialog summary {
  color: var(--link-color, #0075f8);
  cursor: pointer;
}
.grouping-tags-dialog details[open] summary {
  margin-bottom: 8px;
}
.grouping-tags-dialog-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}
/* A finger must not hit the button beside the one it means: some of them
   publish. */
@media (hover: none) {
  .grouping-tags-dialog button {
    min-height: 36px;
    padding-inline: 14px;
    font-size: 14px;
  }
  .grouping-tags-dialog-actions {
    gap: 12px;
  }
  .grouping-tags-dialog summary {
    padding-block: 6px;
  }
}

/* The page with the numbers, in place of Danbooru's "Page not found". */
.grouping-tags-stats {
  max-width: 60rem;
  font-size: 14px;
  line-height: 1.5;
}
.grouping-tags-stats h1 {
  margin: 0 0 12px;
  font-size: 21px;
}
.grouping-tags-stats h2 {
  margin: 24px 0 8px;
  font-size: 16px;
}
.grouping-tags-stats .gt-none {
  margin: 8px 0;
  color: var(--muted-text-color, #777);
}
.gt-stats-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
}
.grouping-tags-stats .gt-stopped {
  color: var(--error-color, #c00004);
  font-weight: bold;
}
.gt-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
  gap: 8px;
  margin: 0 0 12px;
}
.gt-tiles > div {
  padding: 8px 12px;
  border: 1px solid var(--default-border-color, #ccc);
  border-radius: 6px;
}
.gt-tiles dt {
  color: var(--muted-text-color, #777);
  font-size: 12px;
  font-weight: normal;
}
.gt-tiles dd {
  margin: 0;
  font-size: 24px;
  line-height: 1.3;
}
.gt-tiles small {
  display: block;
  color: var(--muted-text-color, #777);
  font-size: 12px;
  line-height: 1.5;
}
.gt-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
  gap: 0 32px;
}
.gt-scroll {
  overflow-x: auto;
}
.gt-scroll table {
  width: 100%;
  border-collapse: collapse;
}
.gt-scroll th,
.gt-scroll td {
  padding: 4px 12px 4px 0;
  border-bottom: 1px solid var(--default-border-color, #ccc);
  text-align: left;
  white-space: nowrap;
}
.gt-scroll th {
  color: var(--muted-text-color, #777);
  font-size: 12px;
  font-weight: normal;
}
.gt-scroll .gt-number {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
/* One color for all: the length says how many. */
.gt-bar {
  width: calc(var(--part) * 12rem);
  min-width: 2px;
  height: 10px;
  border-radius: 0 4px 4px 0;
  background: var(--link-color, #0075f8);
}
/* All columns are to be in sight on a phone: the post is the last one. */
@media (max-width: 660px) {
  .gt-bar {
    width: calc(var(--part) * 2rem);
  }
  .gt-scroll table {
    font-size: 13px;
  }
  .gt-scroll th,
  .gt-scroll td {
    padding-right: 8px;
    white-space: normal;
  }
  .gt-scroll td:first-child,
  .gt-scroll .gt-number {
    white-space: nowrap;
  }
  .gt-scroll .gt-latest td:first-child {
    white-space: normal;
  }
  /* Only a long name is broken: whole, it would squeeze the other columns. */
  .gt-latest td:nth-child(2) a {
    display: inline-block;
    width: 6rem;
    overflow-wrap: anywhere;
  }
}

/* The highlighting of the tag box: a backdrop behind a transparent textarea. */
.gh-container {
  position: relative;
  width: 100%;
  margin: 0;
  padding: 0;
  overflow: hidden;
}
.gh-backdrop {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 1;
  pointer-events: none;
  overflow: hidden;
  margin: 0;
  color: #333;
  white-space: pre-wrap;
  word-break: break-word;
  word-wrap: break-word;
  box-sizing: border-box;
  opacity: 0;
}
.gh-dark .gh-backdrop {
  color: #eee;
}
.gh-backdrop.gh-visible {
  opacity: 1;
  transition: opacity 0.8s ease-in-out;
}
/* Twice the class: over the color Danbooru gives its text fields. */
textarea.gh-input.gh-input {
  position: relative;
  z-index: 2;
  margin: 0;
  background-color: transparent !important;
  color: #333;
  caret-color: #000;
}
.gh-dark textarea.gh-input.gh-input {
  color: #eee;
  caret-color: #fff;
}
textarea.gh-input.gh-ghost {
  color: transparent !important;
  caret-color: transparent !important;
  transition: color 0.8s ease-in-out;
}
textarea.gh-input.gh-ghost::selection {
  background-color: rgba(0, 117, 255, 0.3);
  color: transparent;
}
`;
