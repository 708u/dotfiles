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
}
