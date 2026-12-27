/** Building bits of page. */

type Attrs = Record<string, string | boolean | number | ((e: Event) => void)>;
/** Make an element: its attributes (`onclick` and the like take a function), then what's in it. */
export function h(
  tag: string,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else if (typeof v === 'boolean') {
      if (v) el.setAttribute(k, '');
    } else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined) el.append(c);
  return el;
}

/** A section that opens and closes with its title. */
export function fold(title: string, open: boolean, ...body: (Node | null)[]): HTMLElement {
  return h('details', { class: 'fold', open }, h('summary', {}, title), ...body);
}
