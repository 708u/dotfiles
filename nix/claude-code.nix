{ config, lib, pkgs, dotfilesDir, ... }:
let
  cfg = config.claudeCode;
  home = config.home.homeDirectory;
  jq = "${pkgs.jq}/bin/jq";
  timeout = "${pkgs.coreutils}/bin/timeout";
  jsonFormat = pkgs.formats.json { };

  # marketplace がこのリポジトリ内のディレクトリにある plugin。各 marketplace はディレクトリと同じ名前で、その plugin だけを含む。
  localPlugins = {
    auto-continue = true;
    cache-keepalive = true;
    focus-board = true;
    format-on-edit = true;
    gopls-remote = true;
    herdr-subagents = true;
    natural-japanese-gate = true;
    open-url = true;
    review-diff = false;
    session-rename = true;
    session-summary = false;
  };

  skillTargets = lib.filter (lib.hasPrefix ".claude/skills/")
    (lib.mapAttrsToList (_: file: file.target) config.home.file);
  knownSkills = map (lib.removePrefix ".claude/skills/") skillTargets ++ cfg.unmanagedSkills;

  declared = jsonFormat.generate "claude-code-settings.json" cfg.settings;
  listFile = name: items: pkgs.writeText name (lib.concatMapStrings (item: "${item}\n") items);
  marketplacesFile = listFile "claude-code-marketplaces.tsv"
    (lib.mapAttrsToList (name: source: "${name}\t${source.repo or source.path or source.url}") cfg.marketplaces);
  enabledFile = listFile "claude-code-enabled-plugins" (lib.attrNames (lib.filterAttrs (_: enabled: enabled) cfg.plugins));
  declaredFile = listFile "claude-code-declared-plugins" (lib.attrNames cfg.plugins);
  knownSkillsFile = listFile "claude-code-known-skills" knownSkills;
in
{
  options.claudeCode = {
    marketplaces = lib.mkOption {
      type = with lib.types; attrsOf (attrsOf str);
      default = { };
      description = "settings.json の extraKnownMarketplaces に追加する marketplace。それぞれの source オブジェクトとして指定する。";
    };
    plugins = lib.mkOption {
      type = with lib.types; attrsOf bool;
      default = { };
      description = "settings.json の enabledPlugins に設定する plugin。まだインストールされていない有効な plugin は、activation 時にインストールされる。";
    };
    settings = lib.mkOption {
      type = jsonFormat.type;
      default = { };
      description = "settings.json にマージするキー。宣言した値は配列を含め既存の値を置き換えるため、Claude Code 自身が書き込まないキーのみを宣言する。";
    };
    unmanagedSkills = lib.mkOption {
      type = with lib.types; listOf str;
      default = [ ];
      description = "~/.claude/skills のうち、nix 以外が配置し、警告として表示しないエントリ。";
    };
  };

  config = {
    claudeCode = {
      marketplaces = {
        claude-code-plugins = {
          source = "github";
          repo = "anthropics/claude-code";
        };
        "708u-slack-cli" = {
          source = "github";
          repo = "708u/slack-cli";
        };
        twig-plugins = {
          source = "github";
          repo = "708u/twig";
        };
      }
      // lib.mapAttrs (name: _: {
        source = "directory";
        path = "${dotfilesDir}/.config/claude/plugins/${name}";
      }) localPlugins;

      plugins = {
        "claude-md-management@claude-plugins-official" = true;
        "context7@claude-plugins-official" = true;
        "explanatory-output-style@claude-plugins-official" = true;
        "frontend-design@claude-plugins-official" = true;
        "github@claude-plugins-official" = true;
        # 代わりに gopls-remote が 1 つの gopls daemon を session 間で共有する。
        "gopls-lsp@claude-plugins-official" = false;
        "plugin-dev@claude-plugins-official" = true;
        "skill-creator@claude-plugins-official" = true;
        "swift-lsp@claude-plugins-official" = true;
        "typescript-lsp@claude-plugins-official" = true;
        "hookify@claude-code-plugins" = false;
        "security-guidance@claude-code-plugins" = true;
        "slack-cli@708u-slack-cli" = true;
        "twig@twig-plugins" = true;
        "twig-worktree-hooks@twig-plugins" = true;
      }
      // lib.mapAttrs' (name: enabled: lib.nameValuePair "${name}@${name}" enabled) localPlugins;

      # claude.ai が ~/.claude/skills に同期する skill。
      unmanagedSkills = [ "synced" ];

      settings = {
        extraKnownMarketplaces = lib.mapAttrs (_: source: { inherit source; }) cfg.marketplaces;
        enabledPlugins = cfg.plugins;
        env.CLAUDE_CODE_FORCE_TERMINAL_IMAGES = "1";
        pluginConfigs."cache-keepalive@cache-keepalive".options.maxIdleHours = "6";
        permissions.deny = [
          "Bash(find:*)"
          "Bash(git add --all:*)"
          "Bash(git add -A:*)"
          "Bash(git add .:*)"
          "Bash(grep:*)"
          "NotebookEdit"
        ];
      };
    };

    # Claude Code 自身が settings.json を書き込むため、ファイルをリンクせずに、宣言したキーをマージする。有効でまだインストールされていない plugin は、claude CLI でインストールする。
    home.activation.claudeCodePlugins = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
      claudeDir=${home}/.claude
      settings=$claudeDir/settings.json
      pluginsDir=$claudeDir/plugins
      claude=${home}/.local/bin/claude
      # claude CLI は git で marketplace と plugin を取得するが、activation の PATH には git が含まれていない。
      claudePath=${lib.makeBinPath [ config.programs.git.package ]}:$PATH

      if [[ -f $settings ]]; then
        merged=$(mktemp)
        if ${jq} --slurpfile declared ${declared} '. * $declared[0]' "$settings" > "$merged"; then
          cmp -s "$merged" "$settings" || run cp "$merged" "$settings"
        else
          warnEcho "Claude Code: could not merge the declared settings into $settings"
        fi
        rm -f "$merged"
      else
        run install -D -m 600 ${declared} "$settings"
      fi

      installed=$(${jq} -r '.plugins // {} | to_entries[] | select(any(.value[]; .scope == "user")) | .key' "$pluginsDir/installed_plugins.json" 2>/dev/null || true)

      # デフォルトでは、timeout は子プロセスを別のプロセスグループで実行するため、claude CLI が端末を操作すると SIGTTOU で停止する。--foreground を指定すると、端末のフォアグラウンドプロセスグループに留まる。
      if [[ -x $claude ]]; then
        known=$(${jq} -r 'keys[]' "$pluginsDir/known_marketplaces.json" 2>/dev/null || true)
        while IFS=$'\t' read -r name source; do
          grep -qxF "$name" <<< "$known" && continue
          run env PATH="$claudePath" ${timeout} --foreground 120 "$claude" plugin marketplace add "$source" < /dev/null \
            || warnEcho "Claude Code: could not add the marketplace $name"
        done < ${marketplacesFile}
        while read -r id; do
          grep -qxF "$id" <<< "$installed" && continue
          run env PATH="$claudePath" ${timeout} --foreground 300 "$claude" plugin install "$id" < /dev/null \
            || warnEcho "Claude Code: could not install $id"
        done < ${enabledFile}
      else
        warnEcho "Claude Code: $claude was not found, so no plugins were installed"
      fi

      # 宣言されていない skill と user scope の plugin は、このマシンでだけ手動で追加されたものなので、警告として表示する。
      unknownSkills=()
      for entry in "$claudeDir"/skills/*; do
        [[ -e $entry || -L $entry ]] || continue
        name=$(basename "$entry")
        grep -qxF "$name" ${knownSkillsFile} || unknownSkills+=("$name")
      done
      if (( ''${#unknownSkills[@]} > 0 )); then
        warnEcho "Claude Code: skills that nix does not place: ''${unknownSkills[*]}"
      fi
      unknownPlugins=$(grep -vxFf ${declaredFile} <<< "$installed" || true)
      if [[ -n $unknownPlugins ]]; then
        warnEcho "Claude Code: user-scope plugins that are not declared: $(echo $unknownPlugins)"
      fi
    '';
  };
}
