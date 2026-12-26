// HTML layer over the stage: one shared tooltip and one row of toggle buttons. The deck creates it
// once, so toggle choices (`state`) survive the stage rebuilds on resize and theme change.
// record.mjs builds the story without an overlay; the story then draws no tooltips or toggles.
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function createOverlay(host) {
  const tip = el("div", "story-tooltip");
  tip.setAttribute("aria-hidden", "true");
  tip.hidden = true;
  const controls = el("div", "stage-controls");
  controls.hidden = true;

  // `onHide` is set by the view that shows the tooltip, to clear its crosshair or highlight.
  const layer = { state: {}, onHide: null, show, hide, setControls, nodes: [controls, tip] };
  function hide() {
    tip.hidden = true;
    layer.onHide?.();
    layer.onHide = null;
  }

  // spec: { title, color, rows: [[label, value, color]], note }. (x, y) are stage pixels.
  function show(spec, x, y) {
    tip.replaceChildren();
    const head = el("div", "tip-title", spec.title);
    if (spec.color) head.style.color = spec.color;
    tip.append(head);
    if (spec.rows?.length) {
      const grid = el("div", "tip-rows");
      for (const [label, value, color] of spec.rows) {
        const k = el("span", "tip-key", label);
        if (color) k.style.color = color;
        grid.append(k, el("span", "tip-value", value));
      }
      tip.append(grid);
    }
    if (spec.note) tip.append(el("div", "tip-note", spec.note));
    tip.hidden = false;
    // Beside the pointer, on the side with room, and always inside the stage.
    const w = tip.offsetWidth, h = tip.offsetHeight, gap = 14;
    const left = x + gap + w <= host.clientWidth ? x + gap : x - gap - w;
    const top = y - gap - h >= 0 ? y - gap - h : y + gap;
    tip.style.left = `${Math.max(0, Math.min(host.clientWidth - w, left))}px`;
    tip.style.top = `${Math.max(0, Math.min(host.clientHeight - h, top))}px`;
  }

  // One group of toggle buttons, or null for a slide without any.
  function setControls(group) {
    controls.hidden = !group;
    controls.replaceChildren();
    if (!group) return;
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", group.label);
    const buttons = group.options.map(([value, label]) => {
      const b = el("button", null, label);
      b.type = "button";
      b.setAttribute("aria-pressed", String(value === group.value));
      b.addEventListener("click", () => {
        if (b.getAttribute("aria-pressed") === "true") return;
        for (const other of buttons) other.setAttribute("aria-pressed", String(other === b));
        group.onChange(value);
      });
      return b;
    });
    controls.append(...buttons);
  }

  // A press anywhere clears the tooltip first; a press on a mark then shows its own.
  document.addEventListener("pointerdown", hide, { capture: true });
  return layer;
}
