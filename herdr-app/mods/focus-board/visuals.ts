// The visuals a card can carry. Claude picks a type and fills it; the shape is fixed here.
import { div, image } from "gpui-kit";
import type { Color } from "gpui-kit";
import { v_flex, h_flex, TextView, Link } from "gpui-base";
import type { Visual } from "./state.js";
import { withAlpha } from "./color.js";
import { figureSize, viewBox } from "./svg.js";
import { segments } from "./links.js";
import { FLOW_EDGE_MAX, compareAcross, flowAcross } from "./layout.js";

export type Colors = Record<string, Color>;

// A drawn figure's image path, null while it is still being written, or "failed".
export type Figure = (source: string) => string | null | "failed";

// width decides the layouts; room is what a figure can fill.
interface Look { t: Colors; width: number; room: number; font: string; key: string; figure: Figure }

export const chip = (label: string, color: Color) => h_flex().h(18).px(6).flex_none().items_center().rounded(5)
  .bg(withAlpha(color, "26")).text_color(color).text_size(10.5).font_semibold().child(label);

// Text that may hold links. Without one it stays a single element; with links, each piece is an element
// in a row that wraps, and a link opens in the browser.
export function rich(text: string, id: string, t: Colors) {
  const parts = segments(text);
  if (!parts.some(p => p.url !== undefined)) return div().child(text);
  return h_flex().flex_wrap().children(parts.map((p, i) => p.url === undefined ? div().child(p.text)
    // The tooltip goes on a wrapper: a Link has no hover listeners of its own.
    : div().id(`${id}-link-${i}`).tooltip(p.url)
      .child(Link.new(`${id}-href-${i}`).href(p.url).text_color(t.accent).underline().cursor_pointer().child(p.text))));
}

const bullet = (marker: string, body: string, t: Colors, id: string) => h_flex().gap(6).items_start().text_size(12.5)
  .child(div().flex_none().text_color(t.muted).child(marker))
  .child(rich(body, id, t).flex_1().min_w(0));

export function visual(v: Visual, { t, width, room, font, key, figure }: Look) {
  const box = (body: string, border: Color) => div().px(8).py(5).rounded(6).border_1().border_color(border).text_size(12.5).child(body);
  const connector = (body: string) => div().text_size(11.5).text_color(t.muted).child(body);
  switch (v.type) {
    case "flow": {
      const node = (name: string, i: number) => box(name, i === v.highlight ? t.accent : t.border).when(i === v.highlight, el => el.font_semibold());
      if (!flowAcross(width, v.nodes.length, v.edges)) return v_flex().gap(3).items_start().children(v.nodes.flatMap((name, i) =>
        i === 0 ? [node(name, i)] : [connector(`↓ ${v.edges[i - 1]}`.trimEnd()).pl(10), node(name, i)]));
      return h_flex().gap(6).items_center().children(v.nodes.flatMap((name, i) =>
        i === 0 ? [node(name, i).flex_1().min_w(0)] : [connector(`${v.edges[i - 1]} →`.trimStart()).flex_none().max_w(FLOW_EDGE_MAX), node(name, i).flex_1().min_w(0)]));
    }
    case "compare": {
      const side = compareAcross(width, v.options.length);
      const options = v.options.map((o, oi) => v_flex().gap(3).p(8).rounded(6).border_1().border_color(o.chosen ? t.accent : t.border)
        .when(side, el => el.flex_1().min_w(0))
        .child(h_flex().gap(6).items_center()
          .child(div().flex_1().min_w(0).text_size(12.5).font_semibold().child(o.name))
          .when(o.chosen, el => el.child(chip("Chosen", t.accent))))
        .children(o.points.map((p, pi) => bullet("•", p, t, `${key}-point-${oi}-${pi}`).text_color(t.muted))));
      return (side ? h_flex().items_start() : v_flex()).gap(8).children(options);
    }
    case "change": {
      const before = box(v.before, t.border).text_color(t.muted), after = box(v.after, t.input).text_color(t.foreground);
      if (width < 420) return v_flex().gap(3).items_start().child(before).child(connector("↓").pl(10)).child(after);
      return h_flex().gap(6).items_center().child(before.flex_1().min_w(0)).child(connector("→").flex_none()).child(after.flex_1().min_w(0));
    }
    case "list":
      return v_flex().gap(3).children(v.items.map((item, i) => bullet(v.ordered ? `${i + 1}.` : "•", item, t, `${key}-item-${i}`)));
    case "terms":
      return v_flex().gap(6).children(v.items.map(({ term, meaning }, i) => v_flex().gap(1).text_size(12.5)
        .child(div().font_semibold().child(term))
        .child(rich(meaning, `${key}-meaning-${i}`, t).text_color(t.muted))));
    case "code":
      // Lines keep their shape and scroll sideways instead of wrapping.
      return v_flex().id(`code-${key}`).p(8).rounded(6).border_1().border_color(t.border).bg(t.raised)
        .overflow_x_scrollbar().font_family(font).text_size(12)
        .children(v.text.split("\n").map(line => div().whitespace_nowrap().child(line || " ")));
    case "table": {
      const row = (cells: string[], head: boolean, i: number) => h_flex().items_start().gap(8).px(8).py(5)
        .when(i > 0, el => el.border_t(1).border_color(t.border))
        .when(head, el => el.text_size(11.5).font_semibold().text_color(t.muted))
        .when(!head, el => el.text_size(12.5))
        // The heading row is labels, not text to follow, so only the rows below read links.
        .children(cells.map((cell, j) => (head ? div().child(cell || " ") : rich(cell || " ", `${key}-cell-${i}-${j}`, t))
          .flex_1().min_w(0).when(!head && j === 0, el => el.font_semibold())));
      return v_flex().rounded(6).border_1().border_color(t.border).overflow_hidden()
        .child(row(v.columns, true, 0))
        .children(v.rows.map((cells, i) => row(cells, false, i + 1)));
    }
    case "markdown":
      // Embedded HTML shows as text: the board is Claude's writing, not a page.
      return TextView.markdown(`markdown-${key}`, v.text).raw_html(false).selectable(true).text_size(13).text_color(t.foreground);
    case "svg": {
      const size = figureSize(viewBox(v.source), room);
      const drawn = figure(v.source);
      if (drawn === "failed") return div().text_size(12).text_color(t.dim).child("Cannot draw the figure");
      // The space is kept while the file is written, so the cards below don't jump.
      if (!drawn) return div().w(size.width).h(size.height);
      return image(drawn).w(size.width).h(size.height);
    }
  }
}
