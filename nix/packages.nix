{ pkgs, inputs, ... }:
let
  zoetrope = pkgs.rustPlatform.buildRustPackage {
    pname = "zoetrope";
    version = (builtins.fromTOML (builtins.readFile "${inputs.zoetrope}/Cargo.toml")).package.version;
    src = inputs.zoetrope;
    cargoLock.lockFile = "${inputs.zoetrope}/Cargo.lock";
    # codex の探索は更新時刻から日付のディレクトリを決めるため、
    # 更新時刻が 1970 年に揃う nix store の fixture ではこの test が失敗する
    checkFlags = [ "--skip=provider::tests::open_finds_every_file_of_a_fixture_session" ];
  };
  textlint = pkgs.callPackage ./textlint.nix { };
  agent-browser = pkgs.callPackage ./agent-browser.nix { };
  google-cloud-sdk-with-components = pkgs.google-cloud-sdk.withExtraComponents [
    pkgs.google-cloud-sdk.components.gcloud-crc32c
  ];
  markdownlint-cli2 = pkgs.writeShellScriptBin "markdownlint-cli2" ''
    exec ${pkgs.markdownlint-cli2}/bin/markdownlint-cli2 --config "$HOME/.config/markdownlint/config.jsonc" "$@"
  '';
in
{
  home.packages = with pkgs; [
    agent-browser
    ansible
    awscli2
    bat
    buf
    bun
    cargo
    clang-tools
    coreutils
    deno
    dive
    fd
    figlet
    fira-code
    hackgen-font
    hackgen-nf-font
    nerd-fonts.symbols-only
    gh
    ghz
    ghq
    git-lfs
    gnugrep
    go_1_27
    gogcli
    google-cloud-sdk-with-components
    goku
    golangci-lint
    graphviz
    grpcurl
    herdr
    herdr-core
    hyperfine
    # jp2a  # nixpkgs で broken
    jq
    just
    lazydocker
    lsd
    macism
    markdownlint-cli2
    parallel
    pnpm
    procs
    protobuf
    ripgrep
    rustc
    shellcheck
    stripe-cli
    terminal-notifier
    tbls
    textlint
    tflint
    tig
    tree
    trufflehog
    uv
    wget
    yarn
    zoetrope
    zsh-completions
  ];
}
