{ config, ... }:
{
  system.keyboard = {
    enableKeyMapping = true;
    remapCapsLockToControl = true;
  };

  system.defaults = {
    # ダークテーマ
    NSGlobalDomain.AppleInterfaceStyle = "Dark";

    # ウィンドウ
    NSGlobalDomain.AppleShowScrollBars = "WhenScrolling";

    # キーボード
    NSGlobalDomain.InitialKeyRepeat = 15;
    NSGlobalDomain.KeyRepeat = 1;
    NSGlobalDomain."com.apple.keyboard.fnState" = true;
    NSGlobalDomain.NSAutomaticCapitalizationEnabled = false;
    NSGlobalDomain.NSAutomaticPeriodSubstitutionEnabled = false;
    NSGlobalDomain.NSAutomaticSpellingCorrectionEnabled = false;
    NSGlobalDomain.NSAutomaticDashSubstitutionEnabled = false;
    NSGlobalDomain.NSAutomaticQuoteSubstitutionEnabled = false;

    # トラックパッド
    NSGlobalDomain."com.apple.trackpad.enableSecondaryClick" =
      true;
    NSGlobalDomain."com.apple.trackpad.scaling" = 3.0;
    NSGlobalDomain."com.apple.mouse.tapBehavior" = 1;
    trackpad.TrackpadCornerSecondaryClick = 2;
    trackpad.Clicking = true;

    # サウンド
    NSGlobalDomain."com.apple.sound.beep.feedback" = 0;

    # すべての拡張子を表示
    NSGlobalDomain.AppleShowAllExtensions = true;

    # Dock
    dock.autohide = true;
    dock.autohide-delay = 0.0;
    dock.tilesize = 55;
    dock.largesize = 128;
    dock.orientation = "right";
    dock.wvous-br-corner = 14;
    dock.show-recents = false;
    dock.launchanim = false;
    dock.mineffect = "scale";

    # Finder
    finder.AppleShowAllFiles = true;
    finder.ShowStatusBar = true;
    finder.ShowPathbar = true;
    finder.AppleShowAllExtensions = true;
    finder.FXPreferredViewStyle = "Nlsv";
    finder.FXDefaultSearchScope = "SCcf";
    finder.FXEnableExtensionChangeWarning = false;

    # スクリーンショット
    screencapture.location = "~/Documents/screenshots";
    screencapture.disable-shadow = true;

    # メニューバー音量アイコン
    controlcenter.Sound = true;

    # メニューバー時計
    menuExtraClock.Show24Hour = true;
    menuExtraClock.ShowSeconds = true;
    menuExtraClock.ShowDate = 0;

    # ウィンドウマネージャ
    WindowManager.EnableTiledWindowMargins = false;
    WindowManager.HideDesktop = true;

    # nix-darwin に専用オプションがない設定
    CustomUserPreferences = {
      # メニューバー VPN (ByHost ドメイン、18=表示/24=非表示)
      "~${config.system.primaryUser}/Library/Preferences/ByHost/com.apple.controlcenter" = {
        VPN = 18;
      };
      # Spotlight 無効化 (Raycast で代替)
      "com.apple.Spotlight" = {
        "SuppressSearchFeature" = true;
      };
      "com.apple.finder" = {
        FinderSounds = false;
      };
      "com.apple.trackpad" = {
        scaling = 24;
      };
      "com.apple.AppleMultitouchTrackpad" = {
        TrackpadRightClick = false;
      };
      # fn/Globe キー単押しで入力ソース切り替えを無効化
      # (左 Command を fn として使うため)
      "com.apple.HIToolbox" = {
        AppleFnUsageType = 0;
      };
      NSGlobalDomain = {
        AppleAccentColor = 1;
        AppleHighlightColor =
          "1.000000 0.874510 0.701961 Orange";
        AppleMiniaturizeOnDoubleClick = false;
        "com.apple.trackpad.trackpadCornerClickBehavior" = 1;
        WebAutomaticSpellingCorrectionEnabled = false;
      };
      "com.apple.symbolichotkeys" = {
        AppleSymbolicHotKeys = {
          # Dock 表示/非表示 (Cmd+Option+D) を無効化
          "52" = {
            enabled = false;
            value = {
              parameters = [ 100 2 8650752 ];
              type = "standard";
            };
          };
          # Spotlight 検索表示 (Cmd+Space) を無効化
          "64" = {
            enabled = false;
            value = {
              parameters = [ 32 49 1048576 ];
              type = "standard";
            };
          };
          # Finder 検索ウィンドウ (Cmd+Option+Space) を無効化
          "65" = {
            enabled = false;
            value = {
              parameters = [ 32 49 1572864 ];
              type = "standard";
            };
          };
        };
      };
    };

    # activation は root で実行されるため、domain を絶対パスで指定してシステム全体の設定に書き込む
    CustomSystemPreferences = {
      # App Store が起動中の Tailscale を終了して更新すると、VPN が接続中の状態から進まないことがある。
      # 自動更新を止め、MAS のアプリの更新は Tailscale の再接続まで行う手順に限る。
      # NOTE: 更新は Makefile の apply ターゲットで行う。apply で更新しないホストでは、UPGRADE_PACKAGES=1 を追加する
      "/Library/Preferences/com.apple.commerce" = {
        AutoUpdate = false;
      };
    };
  };}
