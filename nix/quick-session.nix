{ lib, pkgs, ... }:
let
  source = lib.fileset.toSource {
    root = ../herdr-app;
    fileset = lib.fileset.unions [
      ../herdr-app/quick-session
      ../herdr-app/mods/open-space
    ];
  };

  panel = pkgs.runCommandCC "quick-session" { } ''
    mkdir -p $out/bin
    $CC -fobjc-arc -Wall -Wextra -Werror -framework Cocoa -framework Carbon ${../herdr-app/quick-session/panel.m} -o $out/bin/quick-session
  '';
in
{
  # herdr-app mod は PATH から `quick-session --open` を実行する
  environment.systemPackages = [ panel ];

  launchd.user.agents.quick-session.serviceConfig = {
    ProgramArguments = [
      "${panel}/bin/quick-session"
      "${pkgs.bun}/bin/bun"
      "${source}/quick-session/cli.ts"
    ];
    EnvironmentVariables.QUICK_SESSION_HC = "${pkgs.herdr-core}/bin/hc";
    RunAtLoad = true;
    KeepAlive = true;
    ProcessType = "Interactive";
  };
}
