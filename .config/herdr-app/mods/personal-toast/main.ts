// How notifications look. Anything can post one with notify({ title, body,
// level, icon, action }); replace this mod to restyle them all. Click to
// run its action (e.g. go to the agent) and dismiss it.
// While the window isn't active nobody sees a toast in it, so the
// notification goes to macOS instead and the toast closes at once.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, window, exec, checking } from "herdr";
import type { AsyncContext, Context, Element } from "gpui-kit";
import type { Props } from "gpui-shell";
import type { notify } from "herdr";

type Hex = `#${string}`;

type ToastProps = Parameters<typeof notify>[0] & {
  overlay?: string;
  fitHeight?: boolean;
};

// NOTE: CFBundleIdentifier in Herdr.app's Info.plist.
const BUNDLE_ID = "dev.herdr.app";
const quote = (s: unknown) => `'${String(s).replace(/'/g, "'\\''")}'`;

// The click handler runs from launchd's minimal PATH, so it needs herdr-app's full path.
let herdrApp: string = null;
async function herdrAppPath() {
  if (!herdrApp) herdrApp = (await exec("sh", ["-c", "command -v herdr-app"])).stdout.trim() || "herdr-app";
  return herdrApp;
}

async function systemNotify(p: ToastProps) {
  const title = p.body ? p.title ?? "Herdr" : "Herdr";
  // terminal-notifier reads a message starting with "[" as something else unless escaped.
  const message = String(p.body || p.title || "").replace(/^\[/, "\\[");
  const args = ["-title", title, "-message", message, "-activate", BUNDLE_ID];
  if (p.action?.name) {
    const json = p.action.args && Object.keys(p.action.args).length ? ` ${quote(JSON.stringify(p.action.args))}` : "";
    args.push("-execute", `${quote(await herdrAppPath())} do ${quote(p.action.name)}${json} >/dev/null 2>&1`);
  }
  const r = await exec("terminal-notifier", args, { timeout: 10000 });
  if (r.code !== 0) throw new Error(r.stderr || r.stdout || `terminal-notifier exited ${r.code}`);
}

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };

export default class Toast extends View {
  declare copied: boolean;

  init(_props: Props, cx: AsyncContext) {
    const p: ToastProps = props() ?? {};
    const w = window();
    if (checking() || !w || w.active) return;
    // Keep the toast drawn until macOS has it, so a failure still shows something.
    cx.spawn(async () => {
      try {
        await systemNotify(p);
        closeOverlay(p.overlay);
      } catch (e) {
        console.error("personal-toast: system notification failed", e);
      }
    });
  }

  render(cx: Context) {
    const t = theme() as Record<string, Hex>;
    const p: ToastProps = props() ?? {};
    const login = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "");
    const command = login ? `hc machine login ${login[1]}` : null;
    const text = (value: string | Element) => p.fitHeight
      ? div().child(value)
      : div().truncate().child(typeof value === "string" ? value.split("\n", 1)[0] : value);
    return h_flex()
      .id("toast")
      .when(p.fitHeight, (el) => el.w_full().min_h(70).flex_none().py(12))
      .when(!p.fitHeight, (el) => el.size_full())
      .px(18)
      .gap(12)
      .items_center()
      .bg(t.popover)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      .child(p.icon ? image(p.icon).w(18).h(18).flex_none() : div().size(8).rounded(4).flex_none().bg(t[DOT[p.level] ?? "accent"]))
      .child(
        v_flex()
          .flex_1()
          .overflow_hidden()
          .child(text(login ? `${login[1]} needs a login: run` : p.title ?? "").font_semibold().text_size(13).text_color(t.foreground))
          .when(!login && Boolean(p.body), (el) => el.child(text(p.body).text_size(12).text_color(t.muted)))
          .when(Boolean(login), (el) => el.child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(12).text_color(t.muted).child(command))
            .child(div().id("toast-login-copy").flex_none().px(6).py(3).rounded(4).bg(t.raised)
              .text_size(12).text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.hover))
              .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = true; cx.notify(); })
              .child(this.copied ? "Copied" : "Copy")))),
      );
  }
}
