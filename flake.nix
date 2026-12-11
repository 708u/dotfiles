{
  description = "708u's macOS configuration";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
    nix-darwin = {
      url = "github:LnL7/nix-darwin";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    home-manager = {
      url = "github:nix-community/home-manager";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # 上流に無い配置の変更を含めた fork の branch から zoe を build する
    zoetrope = {
      url = "github:708u/zoetrope/feat/wrap-layout";
      flake = false;
    };
    # nix で Android SDK パッケージを取得する。SDK の release channel は branch で選択する。
    android-nixpkgs = {
      url = "github:tadfisher/android-nixpkgs/stable";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # 公開してはならない設定は、このリポジトリの外に置かれている
    # この input は空のスタブを指しており、`DOTFILES_PRIVATE_FLAKE` が設定されている場合のみ、`make apply` がそれを private flake に置き換える
    private.url = "path:./nix/private-stub";
  };

  outputs =
    inputs@{
      nixpkgs,
      nix-darwin,
      home-manager,
      ...
    }:
    let
      system = "aarch64-darwin";
      username = "708u";
      dotfilesDir = "/Users/${username}/ghq/github.com/708u/dotfiles";
      mkDarwin =
        {
          hostname,
          extraModules ? [ ],
        }:
        nix-darwin.lib.darwinSystem {
          inherit system;
          modules = [
            ./nix/darwin.nix
            home-manager.darwinModules.home-manager
            {
              home-manager.useGlobalPkgs = true;
              home-manager.useUserPackages = true;
              home-manager.extraSpecialArgs = { inherit dotfilesDir inputs; };
              home-manager.users.${username} = import ./nix/home.nix;
            }
            inputs.private.darwinModules.default
          ]
          ++ extraModules;
          specialArgs = { inherit inputs username hostname; };
        };
    in
    {
      darwinConfigurations = {
        "708uMacBookPro" = mkDarwin { hostname = "708uMacBookPro"; };
        "708uServer" = mkDarwin {
          hostname = "708uServer";
          extraModules = [ ./nix/server.nix ];
        };
      };
    };
}
