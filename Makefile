.PHONY: apply bootstrap update

HOST ?= $(shell scutil --get LocalHostName)
# DOTFILES_PRIVATE_FLAKE が設定されている場合、private input はその flake に置き換えられる
# flake.lock が stub を維持し、private flake の場所を記録しないように、ロックファイルは書き込まれない
PRIVATE_FLAGS = $(if $(DOTFILES_PRIVATE_FLAKE),--override-input private '$(DOTFILES_PRIVATE_FLAKE)' --no-write-lock-file)

# UPGRADE_PACKAGES=1 を付けると、apply で更新しないマシンでも既存のパッケージを更新する
apply:
# activation 時の brew bundle で MAS アプリを更新するホストでは、Tailscale が接続中の状態のまま進まなくなることがあるため、再接続を確認する wrapper を経由する
	./scripts/keep-tailscale-connected.sh sudo darwin-rebuild switch --flake .#$(HOST) $(PRIVATE_FLAGS)
	./scripts/herdr-plugins.sh
ifneq ($(UPGRADE_PACKAGES),)
	./scripts/upgrade-packages.sh
endif

bootstrap:
	sudo nix run nix-darwin -- switch --flake .#$(HOST) $(PRIVATE_FLAGS)

update:
	nix flake update
