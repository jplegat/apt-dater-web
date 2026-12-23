#!/bin/sh
# Rebuild the arm64 image (picks up Debian package updates) and load it on hammerhead.
# Then redeploy the apt-dater-web project in Arcane.
#
# Uses Colima on this Mac; a temporary Docker config avoids the keychain-backed
# credential helper (the base image is public).
set -eu
cd "$(dirname "$0")/.."
TARGET="${1:-hammerhead}"
VERSION="$(sed -n 's/^VERSION = "\(.*\)"/\1/p' app/config.py)"

colima status >/dev/null 2>&1 || colima start --cpu 4 --memory 4 --arch aarch64
DOCKER_CONFIG="$(mktemp -d)"; echo '{}' > "$DOCKER_CONFIG/config.json"
[ -d "$HOME/.docker/cli-plugins" ] && ln -s "$HOME/.docker/cli-plugins" "$DOCKER_CONFIG/cli-plugins"
export DOCKER_CONFIG DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"

docker build --pull --platform linux/arm64 -t apt-dater-web:latest -t "apt-dater-web:$VERSION" .
docker save apt-dater-web:latest "apt-dater-web:$VERSION" | gzip -1 | ssh "$TARGET" 'gunzip | docker load'
rm -rf "$DOCKER_CONFIG"
echo "Loaded apt-dater-web:$VERSION on $TARGET. Redeploy the project in Arcane."
echo "(Stop Colima with 'colima stop' when done; 'docker context use desktop-linux' to switch back.)"
