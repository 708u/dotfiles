{ username, ... }:
{
  # google-japanese-ime は更新すると入力ソースの登録が外れ、ログインし直すまで
  # 日本語を入力できなくなる。brew bundle は pin 済みの cask を更新しないため、
  # bundle より前に pin して apply での更新を止める。更新は手動で行う
  system.activationScripts.preActivation.text = ''
    sudo --user=${username} --set-home /opt/homebrew/bin/brew pin --cask google-japanese-ime 2>/dev/null || true
  '';

  homebrew = {
    enable = true;
    onActivation = {
      autoUpdate = true;
      upgrade = true;
      # Homebrew 7.x は `--cleanup` フラグを廃止しており、
      # nix-darwin の cleanup オプションは activation を失敗させる。
    };

    taps = [
      "708u/tap"
      "k1low/tap"
    ];

    brews = [
      "mas"
      # nix store のパスが rebuild のたびに変わり、keychain item へのアクセス権を再付与する必要が生じるため、brew でインストールする。
      "envchain"
      "k1low/tap/tbls-ask"
    ];

    casks = [
      "1password"
      "1password-cli"
      "alfred"
      "alt-tab"
      "android-studio"
      "appcleaner"
      "betterdisplay"
      "claude"
      "chrome-remote-desktop-host"
      "cyberduck"
      "discord"
      "dropbox"
      "figma"
      "ghostty"
      "google-chrome"
      "google-japanese-ime"
      "herdr-app"
      "karabiner-elements"
      "ngrok"
      "notion"
      "obsidian"
      "orbstack"
      "postman"
      "raycast"
      "realvnc-connect-viewer"
      "tableplus"
      "visual-studio-code"
      "zoom"
    ];

    masApps = {
      Amphetamine = 937984704;
      Numbers = 409203825;
      LINE = 539883307;
      Slack = 803453959;
      Spark = 1176895641;
      Trello = 1278508951;
      Tailscale = 1475387142;
    };
  };
}
