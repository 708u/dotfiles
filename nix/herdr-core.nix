{ pkgs, username, ... }:
{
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
