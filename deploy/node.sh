#!/usr/bin/env bash
# Node.js from nodejs.org, checksum verified. Sourced by install.sh and update.sh.
#
# Layout: each version in $NODE_PREFIX/node-<version>, `current` points at the one in use, and
# /usr/local/bin/{node,npm,npx,corepack} point into `current`. The previous version is kept for
# a manual rollback (point `current` back at it); older ones are removed.
#
#   node_refresh   install the latest $NODE_MAJOR.x if it is newer than the one in use
#   node_install   install the latest $NODE_MAJOR.x unconditionally

NODE_MAJOR="${NODE_MAJOR:-22}"
NODE_PREFIX="${NODE_PREFIX:-/usr/local/lib/nodejs}"
NODE_BIN_DIR="${NODE_BIN_DIR:-/usr/local/bin}"
NODE_DIST_BASE="${NODE_DIST_BASE:-https://nodejs.org/dist/latest-v${NODE_MAJOR}.x}"
NODE_KEEP_VERSIONS="${NODE_KEEP_VERSIONS:-2}"

# Download $1 (a file name under NODE_DIST_BASE) to $2. HTTPS only. Tests replace this.
node_fetch() {
  curl -fsSL --proto '=https' --tlsv1.2 -o "$2" "$NODE_DIST_BASE/$1"
}

node_arch() {
  local a
  a="$(dpkg --print-architecture 2>/dev/null || uname -m)"
  case "$a" in
    amd64|x86_64) echo x64 ;;
    arm64|aarch64) echo arm64 ;;
    *) return 1 ;;
  esac
}

# The version in use ("22.24.0"), or empty.
node_current_version() {
  local n="$NODE_BIN_DIR/node"
  [ -x "$n" ] || n="$(command -v node 2>/dev/null || true)"
  [ -n "$n" ] && "$n" -p 'process.versions.node' 2>/dev/null || true
}

# 0 when version $1 is newer than $2 (dotted numbers).
node_version_newer() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n1)" = "$1" ]
}

# Fills NODE_FILE / NODE_VERSION from SHASUMS256.txt in dir $1. Returns 1 if none matches.
node_resolve() {
  local dir="$1" arch
  arch="$(node_arch)" || { echo "unsupported architecture" >&2; return 1; }
  node_fetch SHASUMS256.txt "$dir/SHASUMS256.txt" || return 1
  NODE_FILE="$(awk -v a="linux-$arch.tar.xz" '$2 ~ a"$" {print $2; exit}' "$dir/SHASUMS256.txt")"
  [ -n "$NODE_FILE" ] || { echo "no Node tarball listed for linux-$arch" >&2; return 1; }
  NODE_VERSION="${NODE_FILE#node-v}"; NODE_VERSION="${NODE_VERSION%%-linux-*}"
}

# Download, verify and switch to the version resolved into dir $1.
node_install_resolved() {
  local dir="$1" target
  node_fetch "$NODE_FILE" "$dir/$NODE_FILE" || return 1
  (cd "$dir" && grep -F " $NODE_FILE" SHASUMS256.txt | sha256sum -c - >/dev/null) \
    || { echo "checksum mismatch for $NODE_FILE" >&2; return 1; }
  target="$NODE_PREFIX/node-v$NODE_VERSION"
  mkdir -p "$NODE_PREFIX"
  rm -rf "${target:?}.new"
  mkdir "$target.new"
  tar -xJf "$dir/$NODE_FILE" -C "$target.new" --strip-components=1 || return 1
  "$target.new/bin/node" -e 'process.exit(0)' || { echo "new node does not run" >&2; return 1; }
  rm -rf "$target"
  mv "$target.new" "$target"
  ln -sfn "$target" "$NODE_PREFIX/current.new"
  mv -T "$NODE_PREFIX/current.new" "$NODE_PREFIX/current"
  mkdir -p "$NODE_BIN_DIR"
  for b in node npm npx corepack; do ln -sfn "$NODE_PREFIX/current/bin/$b" "$NODE_BIN_DIR/$b"; done
  node_prune
}

# Keep the newest NODE_KEEP_VERSIONS installs (and always the one in use).
node_prune() {
  local cur d
  cur="$(readlink -f "$NODE_PREFIX/current")"
  ls -1d "$NODE_PREFIX"/node-v*/ 2>/dev/null | sed 's#/$##' | sort -V -r \
    | tail -n +$((NODE_KEEP_VERSIONS + 1)) | while read -r d; do
      [ "$(readlink -f "$d")" = "$cur" ] || rm -rf "$d"
    done
}

node_install() {
  local tmp rc=0
  tmp="$(mktemp -d)"
  { node_resolve "$tmp" && node_install_resolved "$tmp"; } || rc=$?
  rm -rf "$tmp"
  return "$rc"
}

# Prints what it did. Returns 0 when up to date or updated, 1 on failure (nothing switched).
node_refresh() {
  local tmp have rc=0
  have="$(node_current_version)"
  tmp="$(mktemp -d)"
  if node_resolve "$tmp"; then
    if [ -n "$have" ] && ! node_version_newer "$NODE_VERSION" "$have"; then
      echo "Node v$have is current (latest $NODE_MAJOR.x: v$NODE_VERSION)"
    elif node_install_resolved "$tmp"; then
      echo "Node updated: v${have:-none} -> v$NODE_VERSION"
    else
      rc=1
    fi
  else
    rc=1
  fi
  rm -rf "$tmp"
  return "$rc"
}
