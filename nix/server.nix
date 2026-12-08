{ lib, pkgs, username, ... }:
{
  home-manager.users.${username} = {
    # このマシンは手元のマシンから remote で操作するため、シェルが OSC 11 を出して既定の背景色を変え、
    # 手元のマシンの端末と見分けられるようにする。既定色へ戻すプログラムもあるため precmd で出し直す。
    # ssh で直接つないだ端末では色が切断後も window に残るため、シェルの終了時に OSC 111 で既定色へ戻す
    programs.zsh.initContent = ''
      _server_background() { printf '\e]11;#1e3034\e\\' }
      _server_background_reset() { printf '\e]111\e\\' }
      autoload -Uz add-zsh-hook
      add-zsh-hook precmd _server_background
      add-zsh-hook zshexit _server_background_reset
    '';

    # Claude Code の open-url mod が URL を開くとき、このマシンではなく手元のマシンへ ssh して開く
    home.sessionVariables.OPEN_URL_SSH_HOST = "main";
  };

  # Ovis は自身のインストーラーで ~/.local/share/ovis/app に配置され、nix の管理外にある。ここではログイン時の起動のみを宣言している。
  # どの hc コマンドも、停止している core をそのコマンドを実行したプロセスの環境で起動する。そのため、Ovis が hc を実行する前に、まずログインシェルから core を起動する。
  # `start` は server を起動したまま終了するため、launchd が server も一緒に終了しないよう AbandonProcessGroup を設定している。
  launchd.user.agents.ovis.serviceConfig = {
    ProgramArguments = [
      "/bin/zsh"
      "-lc"
      "${pkgs.herdr-core}/bin/hc server start; exec ${pkgs.bun}/bin/bun /Users/${username}/.local/share/ovis/app/scripts/plugin.ts start"
    ];
    EnvironmentVariables = {
      HERDR_PLUGIN_CONFIG_DIR = "/Users/${username}/.config/ovis";
      HERDR_PLUGIN_STATE_DIR = "/Users/${username}/.local/state/ovis";
      # App Store から入れた Tailscale のバイナリは、TERM または TAILSCALE_BE_CLI が設定されている場合のみ CLI として動作する。launchd はどちらも設定しないため、Ovis が実行する Tailscale が CLI として応答するように TAILSCALE_BE_CLI が設定されている。
      TAILSCALE_BE_CLI = "1";
    };
    RunAtLoad = true;
    AbandonProcessGroup = true;
    StandardOutPath = "/Users/${username}/Library/Logs/Ovis/start.log";
    StandardErrorPath = "/Users/${username}/Library/Logs/Ovis/start.log";
  };

  # 更新のためにアプリを終了するパッケージがあり、remote 接続に使う Tailscale も終了したまま戻らないことがある。
  # このマシンは常に remote で操作するため、apply では既存のパッケージを更新せず、未導入のものの追加だけを行う。
  # NOTE: 更新は Makefile の UPGRADE_PACKAGES=1 で行い、Tailscale の再接続まで確認する
  homebrew.onActivation.upgrade = lib.mkForce false;

  # 充電上限の制御は root の daemon が必要で、brew bundle の start_service では
  # 起動できないため、初回のみ手動で sudo brew services start batt && batt limit 80
  homebrew.brews = [ "batt" ];

  # Claude Code を常時稼働させるため、電源や蓋の状態に関係なくスリープさせない。
  # スリープ以外は消費電力を抑える側に寄せる
  system.activationScripts.postActivation.text = ''
    sudo pmset -a sleep 0
    sudo pmset -a disablesleep 1
    sudo pmset -a displaysleep 30
    sudo pmset -a powernap 0
    sudo pmset -a lowpowermode 1
  '';
}
