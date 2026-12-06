{
    description = "Space Freight dev shell";

    inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

    outputs = {nixpkgs, ...}: let
        systems = ["x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin"];
        forAll = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in {
        devShells = forAll (pkgs: let
            helper = name: pkgs.writeShellScriptBin name ''
                [ -d node_modules ] || npm ci
                npm run ${name} -- "$@"
            '';
        in {
            default = pkgs.mkShell {
                packages = [pkgs.nodejs_22 pkgs.python3 pkgs.git] ++ map helper ["dev" "check" "fmt" "build"];
            };
        });
    };
}
