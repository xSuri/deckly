#!/bin/sh
set -eu

CHANNEL="${DECKLY_CHANNEL:-https://github.com/xSuri/deckly/releases/latest/download}"
NODE_VERSION="v22.24.0"
NODE_SITE="${DECKLY_NODE_SITE:-https://nodejs.org/dist}"

say() {
  printf '%s\n' "$*"
}

die() {
  printf '\nDeckly: %s\n' "$*" >&2
  exit 1
}

has() {
  command -v "$1" >/dev/null 2>&1
}

node_sum() {
  case "$1" in
    linux-x64) echo 041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463 ;;
    linux-arm64) echo c43161714546e5d65752727747aa2cec49248b03429bc26d406a8c1b097cee85 ;;
    linux-armv7l) echo 3346a150f211a3213997c5c7343d025fb530323974a9e12c904cbf15d57e5d2e ;;
    darwin-x64) echo c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741 ;;
    darwin-arm64) echo 3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b ;;
  esac
}

detect_system() {
  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    *) die "this installer is for Linux and macOS. On Windows download the setup program from https://github.com/xSuri/deckly/releases/latest" ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    arm64 | aarch64) arch=arm64 ;;
    armv7l) arch=armv7l ;;
    *) arch=other ;;
  esac
  if [ "$os" = darwin ] && [ "$arch" = x64 ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ]; then
    arch=arm64
  fi
  if [ "$os" = linux ] && ls /lib/ld-musl-* >/dev/null 2>&1; then
    arch=other
  fi
  if [ "$os" = darwin ]; then
    data="$HOME/Library/Application Support/Deckly"
  else
    data="${XDG_DATA_HOME:-$HOME/.local/share}/deckly"
  fi
}

fetch() {
  if has curl; then
    curl -fsSL --retry 2 -o "$2" "$1" || die "could not download $1"
  else
    wget -q -O "$2" "$1" || die "could not download $1"
  fi
}

check_sum() {
  if has sha256sum; then
    found=$(sha256sum "$1")
  else
    found=$(shasum -a 256 "$1")
  fi
  [ "${found%% *}" = "$2" ] || die "the downloaded file $(basename "$1") is damaged, please try again"
}

check_own_node() {
  "$1" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 20 || (a === 20 && b >= 11) ? 0 : 1)' </dev/null 2>/dev/null ||
    die "Node.js 20.11 or newer is needed, and $1 is older"
}

get_node() {
  own="${DECKLY_NODE:-}"
  sum=$(node_sum "$os-$arch")
  if [ -z "$own" ] && [ -z "$sum" ]; then
    own=$(command -v node || true)
    [ -n "$own" ] || die "there is no ready made Node.js for this system. Install Node.js 20.11 or newer with your package manager and run this again"
  fi
  mkdir -p "$data/runtime/bin"
  if [ -n "$own" ]; then
    check_own_node "$own"
    ln -sf "$own" "$data/runtime/bin/node"
    return
  fi
  if [ "$("$data/runtime/bin/node" --version 2>/dev/null || true)" = "$NODE_VERSION" ]; then
    return
  fi
  name="node-$NODE_VERSION-$os-$arch"
  say "Downloading Node.js $NODE_VERSION"
  fetch "$NODE_SITE/$NODE_VERSION/$name.tar.gz" "$tmp/node.tar.gz"
  check_sum "$tmp/node.tar.gz" "$sum"
  tar -xzf "$tmp/node.tar.gz" -C "$tmp" "$name/bin/node" "$name/LICENSE"
  mv -f "$tmp/$name/bin/node" "$data/runtime/bin/node"
  mv -f "$tmp/$name/LICENSE" "$data/runtime/LICENSE"
}

release_field() {
  "$data/runtime/bin/node" -e '
    const info = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const { file = "", sha256 = "" } = info.unix || {};
    const value = { version: info.version, file, sha256 }[process.argv[2]];
    process.stdout.write(/^[\w.-]{1,120}$/.test(value) ? value : "");
  ' "$tmp/release.json" "$1" </dev/null
}

get_deckly() {
  fetch "$CHANNEL/release.json" "$tmp/release.json"
  version=$(release_field version)
  file=$(release_field file)
  sum=$(release_field sha256)
  if [ -z "$version" ] || [ -z "$file" ] || [ -z "$sum" ]; then
    die "this release has no version for Linux and macOS yet"
  fi
  say "Downloading Deckly $version"
  fetch "$CHANNEL/$file" "$tmp/deckly.tar.gz"
  check_sum "$tmp/deckly.tar.gz" "$sum"
  mkdir -p "$tmp/app" "$data/app"
  tar -xzf "$tmp/deckly.tar.gz" -C "$tmp/app"
  rm -rf "$data/app/${version:?}"
  mv "$tmp/app" "$data/app/$version"
  rm -f "$data/app/current"
  ln -s "$version" "$data/app/current"
}

main() {
  [ "$(id -u)" != 0 ] || die "run this as your normal user, without sudo"
  has curl || has wget || die "curl or wget is needed"
  has tar || die "tar is needed"
  has sha256sum || has shasum || die "sha256sum is needed"
  detect_system
  mkdir -p "$data"
  chmod 700 "$data"
  tmp=$(mktemp -d "$data/.install.XXXXXX")
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 1' INT TERM
  get_node
  get_deckly
  say ""
  APP_HOST_MODE=installed APP_HOST_DATA="$data" "$data/runtime/bin/node" "$data/app/current/bin/deckly.js" setup </dev/null
}

main "$@"
