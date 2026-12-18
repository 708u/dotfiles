{ ... }:
{
  imports = [
    ./android.nix
    ./claude-code.nix
    ./packages.nix
    ./git.nix
    ./mise.nix
    ./shell.nix
    ./symlinks.nix
    ./yazi.nix
  ];

  home.stateVersion = "24.11";
  programs.home-manager.enable = true;
}
