{ lib, pkgs, username, ... }:
let
  serverConfig = args: logName: {
    ProgramArguments = [ "${pkgs.herdr}/bin/herdr" ] ++ args;
    RunAtLoad = true;
    KeepAlive = true;
    ThrottleInterval = 30;
    ProcessType = "Interactive";
    EnvironmentVariables = {
      LANG = "ja_JP.UTF-8";
      SHELL = "/bin/zsh";
      PATH = lib.concatStringsSep ":" [
        "/etc/profiles/per-user/${username}/bin"
        "/run/current-system/sw/bin"
        "/nix/var/nix/profiles/default/bin"
        "/opt/homebrew/bin"
        "/usr/local/bin"
        "/usr/bin"
        "/bin"
        "/usr/sbin"
        "/sbin"
      ];
    };
    StandardErrorPath = "/Users/${username}/Library/Logs/${logName}";
  };
in
{
  # ターミナルで herdr を開かなくても、ログイン後は herdr のセッションと plugin が動いているようにする。
  # ログイン直後に GUI のセッションで server を起動しておかないと、リモートの herdr からの接続が
  # 先に SSH のセッションで server を起動し、その下の pane が login keychain を読めなくなる。
  # 別の herdr server がすでに動いていると、launchd が起動した方は socket が使用中のためすぐに終了し、
  # 動いている server には影響しない。plugin は server の環境で起動するため PATH を明示する
  launchd.user.agents.herdr-server.serviceConfig = serverConfig [ "server" ] "herdr-server.log";

  # ユーザーが作業しているセッションに workspace が表示されないようにするため、定期実行の job など、ユーザーの操作なしで script が開く端末向けに、`background` という名前の独立した herdr セッションを実行する。上記の server と同じ理由で、ログイン時に GUI のセッションでこれを起動する。
  launchd.user.agents.herdr-background-server.serviceConfig =
    serverConfig [ "--session" "background" "server" ] "herdr-background-server.log";

  # SSH 経由で届いたコマンドが hc の core を起動すると、core は SSH セッション内で動作し、その配下の terminal が login keychain を読み取れなくなる。これを防ぐため、リモート接続から起動される前に、ログイン時に GUI セッション内で core を起動する。core は起動元プロセスの環境を自身の terminal に引き継ぐため、ログインシェル経由で起動する。これにより、PATH などのログイン環境が terminal に渡される。core がすでに起動している場合、`hc server start` は何もしない。
  launchd.user.agents.herdr-core.serviceConfig = {
    ProgramArguments = [
      "/bin/zsh"
      "-lc"
      "exec ${pkgs.herdr-core}/bin/hc server start"
    ];
    RunAtLoad = true;
    StandardErrorPath = "/Users/${username}/Library/Logs/herdr-core.log";
  };
}
