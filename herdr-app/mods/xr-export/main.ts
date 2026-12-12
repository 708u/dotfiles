// Writes what Herdr shows mods (spaces, panes, theme, ...) to data/xr-export.json, which the
// herdr-xr host reads to run these mods on XREAL Aura. It draws nothing: place it as a floating block
// so it runs without taking room.

import { View, div } from "gpui-kit";
import {
  agents, appHome, checking, focused, home, keys, layout, layoutOptions, machines, panes, readTextFile, settings,
  spaces, terminals, theme, updates, window, writeTextFile,
} from "herdr";
import type { AsyncContext, Element } from "gpui-kit";
import type { Props } from "gpui-shell";
import { startExport } from "./exporter.js";
import type { Exporter } from "./exporter.js";

const live = {
  home, theme, panes, spaces, terminals, agents, focused, settings, keys, layout, layoutOptions, machines, updates, window,
};

export default class XrExport extends View {
  declare exporter: Exporter | null;

  init(_props: Props, cx: AsyncContext) {
    this.exporter = startExport({
      live,
      appHome,
      checking,
      readTextFile: (path) => readTextFile(path),
      writeTextFile,
      log: (message) => console.log(message),
      every: (ms, tick) => {
        cx.timer.every(ms, tick);
      },
    });
  }

  render(): Element {
    this.exporter?.render();
    return div();
  }
}
