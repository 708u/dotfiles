import { div, image, svg } from "gpui-kit";
import type { Color, Context, Task } from "gpui-kit";
import { Popup, h_flex, v_flex } from "gpui-base";
import { checking, exec, home, readTextFile, run, settings, window } from "herdr";
import type { Theme } from "./rows.js";

interface Account { label: string; dir: string | null }
interface Limit { key: string; label: string; short: string; pct: number | null; reset: number | null }
interface Profile { email: string | null; plan: string | null }
interface OAuthAccount { email?: string | null; type?: string | null }
interface AccountState extends Account { limits: Limit[]; failed: boolean; profile: Profile | null }

// Each Claude Code account is a CLAUDE_CONFIG_DIR under HOME; null is the default one.
const ACCOUNTS: Account[] = [
  { label: "Account 1", dir: null },
  { label: "Account 2", dir: ".claude-account2" },
];
// NOTE: same columns, in the same order, as statusline.sh writes to the cache.
const LIMITS = [
  { key: "5h", label: "Session", short: "5h" },
  { key: "7d", label: "Weekly", short: "1w" },
  { key: "Fable", label: "Weekly · Fable", short: "Fable" },
];
const BLOCK = "sidebar-usage";
// Long enough that a pointer passing over the lines doesn't open the card.
const HOVER_DELAY = 400;
const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

// Same thresholds as the Claude Code statusline; below the first the bar stays neutral.
export const rateColor = (pct: number): Color => pct < 50 ? "#98c379" : pct < 80 ? "#e5c07b" : "#e06c75";

// Rounded to 5 minutes like the statusline, to absorb /usage dropping the seconds.
const rounded = (epoch: number) => Math.floor((epoch + 150) / 300) * 300;

function resetAt(epoch: number) {
  const at = new Date(rounded(epoch) * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getMonth() + 1}/${at.getDate()} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

function resetIn(epoch: number) {
  const minutes = Math.round((rounded(epoch) - Date.now() / 1000) / 60);
  if (minutes <= 0) return "Resets soon";
  const d = Math.floor(minutes / 1440), h = Math.floor(minutes % 1440 / 60), m = minutes % 60;
  return `Resets in ${d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`}`;
}

// NOTE: statusline.sh names the cache after the config folder, without its leading dot.
const cacheName = (account: Account) => `limits-${(account.dir ?? ".claude").replace(/^\./, "")}.tsv`;
// Claude Code keeps the default account's state beside its folder, not inside it.
const stateFile = (account: Account) => account.dir ? `${home()}/${account.dir}/.claude.json` : `${home()}/.claude.json`;

// The statusline writes the cache under XDG_CACHE_HOME, which only the user's shell knows.
async function cacheDir() {
  if (checking()) return `${home()}/.cache/claude-statusline`;
  const r = await exec("sh", ["-c", 'printf %s "${XDG_CACHE_HOME:-$HOME/.cache}"']);
  return `${r.stdout || home() + "/.cache"}/claude-statusline`;
}

// The statusline only refreshes the account its session runs on: this refreshes every
// account, so one with no session open stays current. A fresh cache returns at once
// unless forced.
function refresh(account: Account, force: boolean) {
  const env = account.dir ? [`CLAUDE_CONFIG_DIR=${home()}/${account.dir}`] : ["-u", "CLAUDE_CONFIG_DIR"];
  return exec("env", [...env, `${home()}/.claude/statusline.sh`, "--refresh-usage", ...(force ? ["--force"] : [])], { timeout: 60000 });
}

// The sign-in's plan and email, as "/status" shows them.
async function profile(account: Account): Promise<Profile | null> {
  const r = await exec("jq", ["-c", ".oauthAccount // {} | {email: .emailAddress, type: .organizationType}", stateFile(account)]);
  if (r.code !== 0) return null;
  const { email, type } = JSON.parse(r.stdout) as OAuthAccount;
  const plan = type?.replace(/^claude_/, "").replace(/^./, c => c.toUpperCase()) ?? null;
  return { email: email ?? null, plan };
}

function parse(text: string | null): Limit[] {
  const v = text?.trim() ? text.trim().split(/\s+/) : [];
  const num = (s: string) => /^\d+$/.test(s ?? "") ? Number(s) : null;
  return LIMITS.map((limit, i) => ({ ...limit, pct: num(v[i * 2]), reset: num(v[i * 2 + 1]) }));
}

export class UsageList {
  declare accounts: AccountState[];
  declare refreshing: boolean;
  declare forcing: boolean;
  declare shown: boolean;
  declare timer: Task | null;
  declare dir: string;
  declare height: number;
  declare opening: Task | null;
  declare width: number;

  constructor(cx: Context) {
    this.accounts = ACCOUNTS.map((account): AccountState => ({ ...account, limits: parse(null), failed: false, profile: null }));
    this.refreshing = false;
    this.forcing = false;
    this.shown = false;
    this.start(cx);
  }

  // Polling stops while the window is hidden; render starts it again.
  start(cx: Context) {
    this.timer?.cancel();
    this.timer = null;
    this.load(cx, false);
    if (checking()) return;
    this.timer = cx.timer.every(60000, (cx) => {
      if (window()?.visible === false) {
        this.timer?.cancel();
        this.timer = null;
        return;
      }
      this.load(cx, false);
    });
  }

  // Shows the cache first: a refresh runs Claude Code and takes seconds.
  load(cx: Context, force: boolean) {
    if (this.refreshing) return;
    this.refreshing = true;
    this.forcing = force;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.dir ??= await cacheDir();
        const read = () => Promise.all(this.accounts.map(async account => {
          account.limits = parse(await readTextFile(`${this.dir}/${cacheName(account)}`).catch((): null => null));
        }));
        await read();
        cx.notify();
        if (checking()) return;
        await Promise.all(this.accounts.map(async account => {
          account.profile = await profile(account).catch((): null => null) ?? account.profile;
          const r = await refresh(account, force).catch((): null => null);
          account.failed = r?.code !== 0;
        }));
        await read();
      } finally {
        this.refreshing = false;
        this.forcing = false;
        cx.notify();
      }
    });
  }

  running() {
    return Boolean(this.timer);
  }

  // The block takes the height of what it shows, at any zoom and in the rail.
  fit(height: number) {
    const px = Math.ceil(height / (settings().zoom as number));
    if (checking() || Math.abs(px - (this.height ?? 0)) < 1) return;
    this.height = px;
    run("layout.resize", { id: BLOCK, px });
  }

  // One state opens the card and turns the lines into a refresh button, so both change together.
  hover(hovered: boolean, cx: Context) {
    this.opening?.cancel();
    this.opening = null;
    if (hovered) {
      this.opening = cx.timer.after(HOVER_DELAY, (cx) => {
        this.opening = null;
        this.shown = true;
        cx.notify();
      });
      return;
    }
    this.shown = false;
    cx.notify();
  }

  // The same colours as statusline: neutral until the first threshold.
  column(t: Theme, limit: Limit, w: number) {
    const { short, pct } = limit;
    return v_flex().w(w).flex_none().gap(3)
      .child(h_flex().gap(4).items_center().justify_end()
        .child(div().text_color(t.dim).child(short))
        .child(div().w(30).text_right().font_medium().text_color(pct === null ? t.dim : pct < 50 ? t.foreground : rateColor(pct))
          .child(pct === null ? "-" : `${pct}%`)))
      .child(div().w_full().h(2).rounded(1).bg(t.hover)
        .when(pct !== null, el => el.child(div().h_full().rounded(1).bg(pct < 50 ? t.muted : rateColor(pct)).w(`${Math.min(pct, 100)}%`))));
  }

  // A line an account, with the limits in fixed columns so the two lines align. Resting on it shows the
  // card with the same values, so the lines can give way to what a click does: refresh now.
  summary(t: Theme) {
    const widths = [48, 48, 64];
    const busy = this.forcing;
    const cover = this.shown || busy;
    const label = h_flex().absolute().inset_0().items_center().justify_center().gap(6).text_size(12).font_medium()
      .text_color(t.foreground)
      .child(busy ? div().text_size(13).text_color(t.dim).frames(SPINNER, 80) : svg("mods/personal-side/refresh.svg").size(13))
      .child(busy ? "Refreshing" : "Refresh");
    // While the card is open the lines are its bottom part: one outline, square where they meet.
    const rows = v_flex().id("sheet-usage-summary").relative().w_full().min_w(0).px(8).py(5).gap(6)
        .border_1().border_color(this.shown ? t.border : "#00000000")
        .map(el => this.shown ? el.rounded_b(10) : el.rounded(7))
        .whitespace_nowrap().cursor_pointer().when(cover, el => el.bg(t.hover))
        .on_size_change(({ width }) => { this.width = Math.round(width / (settings().zoom as number)); })
        .on_hover((hovered, cx) => this.hover(hovered, cx))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => this.load(cx, true))
        .children(this.accounts.map((account, i) => h_flex().gap(6).items_center()
          .child(div().flex_1().min_w(0).truncate().text_color(account.failed ? t.blocked : t.muted)
            .child(account.profile?.email?.replace(/@.*/, "") ?? account.label))
          .children(account.limits.map((limit, j) => this.column(t, limit, widths[j])))
          .when(cover, el => el.opacity(0.15))))
        .when(cover, el => el.child(label));
    return div().w_full().px(8).py(4).border_t(1).border_color(t.border).text_size(12)
      .on_size_change(({ height }) => this.fit(height))
      .child(Popup.new("usage-card", rows).anchor("bottom_left").when(this.shown, el => el.content(this.card(t))));
  }

  // Everything the two lines leave out: plan, email and when each limit resets.
  card(t: Theme) {
    return v_flex().w(this.width ?? 276).px(14).py(2).rounded_t(10).border_t(1).border_x(1).border_color(t.border).bg(t.popover).text_size(12.5)
      .children(this.accounts.map((account, i) => this.account(t, account, i)));
  }

  limitRow(t: Theme, id: string, limit: Limit) {
    const { label, pct, reset } = limit;
    const fill = pct === null ? null : pct < 50 ? t.muted : rateColor(pct);
    return v_flex().id(id).gap(5).when(reset !== null, el => el.tooltip(`Resets ${resetAt(reset)}`))
      .child(h_flex().gap(8).items_center().whitespace_nowrap()
        .child(div().flex_none().text_color(t.muted).child(label))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(11.5).text_color(t.dim)
          .child(reset === null ? "" : resetIn(reset)))
        .child(div().flex_none().w(34).text_right().font_medium().text_color(pct === null ? t.dim : t.foreground)
          .child(pct === null ? "-" : `${pct}%`)))
      .child(div().w_full().h(4).rounded(2).bg(t.hover)
        .when(pct !== null, el => el.child(div().h_full().rounded(2).bg(fill).w(`${Math.min(pct, 100)}%`))));
  }

  account(t: Theme, account: AccountState, i: number) {
    const p = account.profile;
    return v_flex().gap(9).py(10).when(i > 0, el => el.border_t(1).border_color(t.border))
      .child(h_flex().id(`usage-account-${i}`).gap(7).items_center().whitespace_nowrap()
        .when(account.failed, el => el.tooltip("Could not refresh: showing the last values"))
        .child(image("icons/claude.svg").size(15).flex_none())
        .child(div().flex_none().font_medium().text_color(t.foreground).child("Claude"))
        .when(Boolean(p?.plan), el => el.child(div().flex_none().px(6).rounded_full().border_1().border_color(t.border)
          .text_size(11).text_color(t.muted).child(p.plan)))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(11.5)
          .text_color(account.failed ? t.blocked : t.dim).child(p?.email ?? account.label)))
      .children(account.limits.map((limit, j) => this.limitRow(t, `usage-${i}-${j}`, limit)));
  }


  // A rail has room for one number an account: the limit closest to running out.
  narrow(t: Theme) {
    return v_flex().w_full().items_center().gap(4).py(8).border_t(1).border_color(t.border).text_size(11.5)
      .on_size_change(({ height }) => this.fit(height))
      .children(this.accounts.map((account, i) => {
        const known = account.limits.filter(l => l.pct !== null);
        const top = known.length ? Math.max(...known.map(l => l.pct)) : null;
        const tip = [account.profile?.email ?? account.label, ...account.limits.map(l => `${l.label} ${l.pct === null ? "-" : `${l.pct}%`}`)].join(" · ");
        return div().id(`usage-rail-${i}`).tooltip(tip).font_medium()
          .text_color(top === null ? t.dim : rateColor(top)).child(top === null ? "-" : `${top}%`);
      }));
  }

  render(t: Theme, narrow: boolean) {
    return narrow ? this.narrow(t) : this.summary(t);
  }
}
