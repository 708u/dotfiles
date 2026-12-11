{
  config,
  pkgs,
  inputs,
  ...
}:
let
  androidSdk = inputs.android-nixpkgs.sdk.${pkgs.stdenv.hostPlatform.system} (
    sdk: with sdk; [
      cmdline-tools-latest
      platform-tools
      build-tools-37-0-0
      platforms-android-37-2
      emulator
      # wired XR glasses の AVD は、Preview API システムイメージでのみ作成できる。
      system-images-android-34-android-xr-preview-playstore-arm64-v8a
    ]
  );
in
{
  home.packages = [ androidSdk ];

  # SDK は、Android Studio と Gradle がデフォルトで使用する ANDROID_HOME パスに配置する。
  home.file."${config.home.homeDirectory}/Library/Android/sdk".source =
    "${androidSdk}/share/android-sdk";
}
