/* splitter.js — a draggable divider between two panels, sized via a CSS
 * custom property so the layout itself stays pure CSS grid.
 *
 * Requires canvas-core.js. Not canvas-specific, but ships with the toolkit
 * because it's exactly what a map-plus-orbit cockpit row needs and nothing
 * generic already covers it.
 *
 * The pattern: a grid track sized `var(--split-w, <default>)` on the fixed
 * side, `1fr` (or another `minmax(...)`) on the flexible side. This component
 * only ever writes that one custom property — it never touches your grid
 * definition, so it composes with whatever layout you already have.
 *
 *   .row {
 *     display: grid;
 *     grid-template-columns: minmax(320px, 1fr) 14px minmax(320px, var(--split-w, 480px));
 *   }
 *   .handle { grid-column: 2; cursor: col-resize; ... }
 */
(function (NS) {
  'use strict';

  /**
   * createSplitter(handleEl, options)
   *
   *   container    the element whose CSS custom property gets written (often
   *                the grid itself, but can be any ancestor the property
   *                inherits from)
   *   property     CSS custom property name, e.g. '--split-w'
   *   default      starting px value if nothing is stored/set yet
   *   min          px floor for the sized side
   *   maxMargin    px reserved for the OTHER (flexible) side — the sized
   *                side's ceiling is (container width - maxMargin), so the
   *                flexible side can never be squeezed to nothing
   *   invert       true if dragging toward larger clientX should SHRINK the
   *                value instead of grow it (depends on which side of the
   *                handle the sized panel sits on)
   *   step         px per arrow-key press (default 20)
   *   storageKey   optional localStorage key; when set, the value persists
   *                across reloads and is restored on creation
   *   onChange(px) optional, called after every committed change
   *
   * Returns { setValue(px, persist), getValue(), reset() }.
   */
  NS.createSplitter = function (handleEl, options) {
    const opt = Object.assign({
      container: handleEl.parentElement,
      property: '--split-w',
      default: 480,
      min: 260,
      maxMargin: 260,
      invert: false,
      step: 20,
      storageKey: null,
      onChange: null
    }, options || {});

    function currentPx() {
      const v = parseFloat(getComputedStyle(opt.container).getPropertyValue(opt.property));
      return isNaN(v) ? opt.default : v;
    }

    function setValue(px, persist) {
      const total = opt.container.getBoundingClientRect().width;
      const max = Math.max(opt.min, total - opt.maxMargin);
      px = Math.max(opt.min, Math.min(max, px));
      opt.container.style.setProperty(opt.property, px + 'px');
      if (persist && opt.storageKey) {
        try { localStorage.setItem(opt.storageKey, String(px)); } catch (e) { /* storage may be blocked */ }
      }
      if (opt.onChange) opt.onChange(px);
      return px;
    }

    function reset() { setValue(opt.default, true); }

    if (opt.storageKey) {
      try {
        const saved = parseFloat(localStorage.getItem(opt.storageKey));
        if (!isNaN(saved)) setValue(saved, false);
      } catch (e) { /* ignore */ }
    }

    let dragging = false, startClientX = 0, startPx = opt.default;
    handleEl.addEventListener('mousedown', function (evt) {
      dragging = true;
      startClientX = evt.clientX;
      startPx = currentPx();
      document.body.style.userSelect = 'none';
    });
    addEventListener('mousemove', function (evt) {
      if (!dragging) return;
      const delta = evt.clientX - startClientX;
      setValue(startPx + (opt.invert ? -delta : delta), false);
    });
    addEventListener('mouseup', function () {
      if (!dragging) return;
      dragging = false;
      document.body.style.userSelect = '';
      setValue(currentPx(), true);
    });

    handleEl.setAttribute('tabindex', handleEl.getAttribute('tabindex') || '0');
    if (!handleEl.getAttribute('role')) handleEl.setAttribute('role', 'separator');
    if (!handleEl.getAttribute('aria-orientation')) handleEl.setAttribute('aria-orientation', 'vertical');
    handleEl.addEventListener('keydown', function (evt) {
      const dir = opt.invert ? -1 : 1;
      if (evt.key === 'ArrowLeft') { setValue(currentPx() - dir * opt.step, true); evt.preventDefault(); }
      else if (evt.key === 'ArrowRight') { setValue(currentPx() + dir * opt.step, true); evt.preventDefault(); }
    });

    return { setValue: setValue, getValue: currentPx, reset: reset };
  };
})(window.CanvasViz);
