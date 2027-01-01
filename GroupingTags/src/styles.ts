/** All CSS of the script, put into the page once. */
export const GLOBAL_CSS = `
/* As wide as Danbooru's tag box (.fixed-width-container), so that the
   toggle ends where the box does. On a phone it wraps to a line of its
   own: the row would hide it past its edge. */
.grouping-tags-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  max-width: 60rem;
}
.grouping-tags-row > * {
  flex-shrink: 0;
}
.grouping-tags-toggle-container {
  margin-left: auto;
  padding-left: 20px;
  display: inline-flex;
  align-items: center;
}
.grouping-tags-label {
  margin-right: 8px;
  font-weight: bold;
}
.grouping-tags-switch {
  position: relative;
  display: inline-block;
  width: 40px;
  height: 20px;
}
.grouping-tags-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}
.grouping-tags-slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: #ccc;
  transition: .4s;
  border-radius: 20px;
}
.grouping-tags-slider:before {
  position: absolute;
  content: "";
  height: 16px;
  width: 16px;
  left: 2px;
  bottom: 2px;
  background-color: white;
  transition: .4s;
  border-radius: 50%;
}
input:checked + .grouping-tags-slider {
  background-color: #0075ff;
}
input:focus + .grouping-tags-slider {
  box-shadow: 0 0 1px #2196F3;
}
input:checked + .grouping-tags-slider:before {
  transform: translateX(20px);
}

.grouping-tags-view-switch {
  display: flex;
  margin: 5px 0 10px;
}
.grouping-tags-view-switch select {
  width: auto;
  min-width: 80px;
  height: 24px;
  padding: 2px 4px;
  border: 1px solid #ccc;
  border-radius: 4px;
  font-size: 14px;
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
.grouping-tags-indicator.gt-multi {
  box-shadow: 2px -2px 0 rgba(0, 0, 0, 0.2);
  z-index: 10;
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
/* The circle whose menu is open glows, and its tag has a light behind it. */
.grouping-tags-indicator.gt-active,
li:hover .grouping-tags-indicator.gt-active {
  z-index: 11;
  opacity: 1;
  border-color: rgba(110, 180, 255, 0.9);
  box-shadow: 0 0 4px 1px rgba(80, 160, 255, 0.75),
    0 0 10px 3px rgba(80, 160, 255, 0.4);
  animation: grouping-tags-glow 1.4s ease-in-out infinite alternate;
}
@keyframes grouping-tags-glow {
  from {
    box-shadow: 0 0 3px 0 rgba(80, 160, 255, 0.55),
      0 0 6px 1px rgba(80, 160, 255, 0.25);
  }
  to {
    box-shadow: 0 0 5px 2px rgba(80, 160, 255, 0.85),
      0 0 13px 5px rgba(80, 160, 255, 0.45);
  }
}
@media (prefers-reduced-motion: reduce) {
  .grouping-tags-indicator.gt-active,
  li:hover .grouping-tags-indicator.gt-active {
    animation: none;
  }
}
li:has(> .grouping-tags-indicator.gt-active) {
  border-radius: 10px;
  background-image: linear-gradient(
    to right,
    rgba(80, 160, 255, 0.28),
    transparent 85%
  );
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
.grouping-tags-menu.gt-open {
  opacity: 1;
  transform: none;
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
  color: var(--menu-muted);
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
    min-width: 190px;
    font-size: 16px;
    touch-action: manipulation;
  }
  .grouping-tags-menu-row {
    gap: 10px;
    height: 44px;
    padding: 0 10px 0 6px;
  }
  .grouping-tags-menu-row:active,
  .grouping-tags-menu-close:active {
    background-color: rgba(128, 128, 128, 0.25);
  }
  .grouping-tags-menu-circle {
    width: 24px;
    height: 24px;
  }
  .grouping-tags-menu-list {
    max-height: 286px;
  }
  .grouping-tags-menu-key {
    display: none;
  }
  input.grouping-tags-menu-input {
    flex: 1;
    height: 34px;
  }
  .grouping-tags-menu-close {
    order: 1;
    height: 44px;
    margin-top: 4px;
    padding: 0;
    background-color: #0075ff;
    color: #fff;
    font-weight: bold;
    line-height: 44px;
    text-align: center;
  }
  .grouping-tags-menu-close::before {
    content: 'Done';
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
  white-space: pre-wrap;
  word-wrap: break-word;
  box-sizing: border-box;
  opacity: 0;
}
.gh-backdrop.gh-visible {
  opacity: 1;
  transition: opacity 0.8s ease-in-out;
}
textarea.gh-input {
  position: relative;
  z-index: 2;
  background-color: transparent !important;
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
