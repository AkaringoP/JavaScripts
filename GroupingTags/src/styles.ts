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
/* The circle whose menu is open, and its tag. */
.grouping-tags-indicator.gt-active,
li:hover .grouping-tags-indicator.gt-active {
  z-index: 11;
  opacity: 1;
  border-color: rgba(150, 150, 150, 0.5);
  box-shadow: 0 0 0 3px #0075ff;
}
li:has(> .grouping-tags-indicator.gt-active) {
  border-radius: 4px;
  background-color: rgba(0, 117, 255, 0.25);
}
/* A touch screen has no mouse to show it, and needs more than 12px to hit.
   Sideways only: the rows are 17px apart. */
@media (hover: none) {
  .grouping-tags-indicator.gt-ghost {
    opacity: 1;
    border-color: rgba(150, 150, 150, 0.5);
  }
  .grouping-tags-indicator::after {
    content: '';
    position: absolute;
    inset: -2px -6px -2px -14px;
  }
}

.grouping-tags-menu-label {
  position: absolute;
  left: 24px;
  top: 50%;
  z-index: 1001;
  padding: 2px 6px;
  border-radius: 4px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
  font-size: 11px;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transform: translateY(-50%);
  transition: opacity 0.1s;
}

/* More than five groups in the menu scroll, without a scrollbar.
   Such a list cuts off what is wider than it: the sidebar gives it the width of
   a circle. */
.grouping-tags-scroll-container {
  flex-shrink: 0;
  max-height: 104px;
  padding-top: 1px;
  overflow: hidden auto;
  scrollbar-width: none;
}
.grouping-tags-scroll-container::-webkit-scrollbar {
  width: 0;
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
