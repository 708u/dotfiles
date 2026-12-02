{
  lib,
  stdenv,
  fetchFromGitHub,
  fetchYarnDeps,
  yarnConfigHook,
  yarnBuildHook,
  yarnInstallHook,
  fetchPnpmDeps,
  pnpmConfigHook,
  pnpm_10,
  pnpm_12,
  nodejs,
  makeWrapper,
  runCommand,
  textlint,
  textlint-rule-preset-ai-words-ja,
}:
let
  # エンドポイントセキュリティプロキシは独自の CA で TLS を再署名するため、fetcher はバンドルされた CA 証明書の代わりに Determinate Nix がエクスポートする macOS キーチェーン証明書を信頼する。
  caCerts = "/etc/nix/macos-keychain.crt";

  textlint' = textlint.overrideAttrs (
    finalAttrs: _: {
      version = "16.1.4";

      src = fetchFromGitHub {
        owner = "textlint";
        repo = "textlint";
        tag = "v${finalAttrs.version}";
        hash = "sha256-R3btvp6LN+h+1N3RO+cj/Stg3P/fbll6+mtXmYThD54=";
      };

      # NOTE: nixpkgs の textlint パッケージのパッチと同様に、pnpm が frozen lockfile からインストールできるよう override を削除する。
      patches = [ ];
      postPatch = ''
        sed -i '/^overrides:$/,/^$/d' pnpm-lock.yaml
        sed -i '/^overrides:$/,+1d' pnpm-workspace.yaml
      '';

      pnpmDeps = fetchPnpmDeps {
        inherit (finalAttrs)
          pname
          version
          src
          patches
          postPatch
          ;
        pnpm = pnpm_10;
        fetcherVersion = 4;
        hash = "sha256-IaBRtXSMHgZnTJsMGBgFHbgYawLKaAR0S4uBD+1Jnjg=";
        NODE_EXTRA_CA_CERTS = caCerts;
      };
    }
  );

  textlint-plugin-html = stdenv.mkDerivation (finalAttrs: {
    pname = "textlint-plugin-html";
    version = "1.0.1";

    src = fetchFromGitHub {
      owner = "textlint";
      repo = "textlint-plugin-html";
      tag = "v${finalAttrs.version}";
      hash = "sha256-/G1broo4QJHYoBXUHZzK8DLDxKFHpHVWDmkEExkFEPk=";
    };

    yarnOfflineCache = (fetchYarnDeps {
      yarnLock = "${finalAttrs.src}/yarn.lock";
      hash = "sha256-poZsWLtMH6Gy3tcWLhuv5c65AU0KVoMJD62m5r+ZLu4=";
    }).overrideAttrs { env.NODE_EXTRA_CA_CERTS = caCerts; };

    nativeBuildInputs = [
      yarnConfigHook
      yarnBuildHook
      yarnInstallHook
      nodejs
    ];
  });

  textlint-rule-preset-ai-writing = stdenv.mkDerivation (finalAttrs: {
    pname = "textlint-rule-preset-ai-writing";
    version = "1.7.2";

    src = fetchFromGitHub {
      owner = "textlint-ja";
      repo = "textlint-rule-preset-ai-writing";
      tag = "v${finalAttrs.version}";
      hash = "sha256-5nVVvK8SorxeB9qm4dYl33meEAckQDfDjGcgbaM9ong=";
    };

    pnpmDeps = fetchPnpmDeps {
      inherit (finalAttrs) pname version src;
      pnpm = pnpm_12;
      fetcherVersion = 4;
      hash = "sha256-+Nayt9vG6jHgCWKWy2O/o5Y/UXUHgq3NVKLitYAyGQ0=";
      NODE_EXTRA_CA_CERTS = caCerts;
    };

    nativeBuildInputs = [
      nodejs
      pnpmConfigHook
      pnpm_12
    ];

    buildPhase = ''
      runHook preBuild
      pnpm build
      runHook postBuild
    '';

    installPhase = ''
      runHook preInstall
      rm -rf node_modules
      pnpm install --offline --frozen-lockfile --ignore-scripts --prod
      dest=$out/lib/node_modules/@textlint-ja/textlint-rule-preset-ai-writing
      mkdir -p $dest
      cp -r lib node_modules package.json $dest
      runHook postInstall
    '';
  });

  plugins = [
    textlint-rule-preset-ai-words-ja
    textlint-plugin-html
    textlint-rule-preset-ai-writing
  ];
in
# textlint.withPackages は override されたものではなく nixpkgs が提供する textlint をラップするため、ラッパーはここでビルドされる。
runCommand "textlint-with-packages-${textlint'.version}" { nativeBuildInputs = [ makeWrapper ]; } ''
  makeWrapper ${textlint'}/bin/textlint $out/bin/textlint \
    --set NODE_PATH ${lib.makeSearchPath "lib/node_modules" plugins}
''
