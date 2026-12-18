#!/usr/bin/env bash
# Tests for deploy/node.sh against a fake nodejs.org dist folder. No root, no network.
#   bash deploy/test/node.test.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/wf-node-test.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

export NODE_PREFIX="$TMP/lib/nodejs" NODE_BIN_DIR="$TMP/bin" NODE_MAJOR=22
DIST="$TMP/dist"
# shellcheck source=../node.sh
. "$ROOT/deploy/node.sh"
node_fetch() { cp "$DIST/$1" "$2"; }

FAILS=0
pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1" >&2; FAILS=$((FAILS + 1)); }
check() { local name="$1"; shift; if "$@"; then pass "$name"; else fail "$name"; fi; }

ARCH="$(node_arch)"
# Publish a fake release: a tarball whose bin/node prints its version.
publish() {
  local v="$1" dir="$TMP/build/node-v$1-linux-$ARCH"
  rm -rf "$DIST" && mkdir -p "$DIST" "$dir/bin"
  printf '#!/bin/sh\n[ "$1" = -p ] && echo %s\nexit 0\n' "$v" > "$dir/bin/node"
  for b in npm npx corepack; do printf '#!/bin/sh\nexit 0\n' > "$dir/bin/$b"; done
  chmod +x "$dir/bin/"*
  tar -cJf "$DIST/node-v$v-linux-$ARCH.tar.xz" -C "$TMP/build" "node-v$v-linux-$ARCH"
  (cd "$DIST" && sha256sum "node-v$v-linux-$ARCH.tar.xz" > SHASUMS256.txt \
    && echo "0000  node-v$v-linux-other.tar.xz" >> SHASUMS256.txt)
}

check "version compare" node_version_newer 22.24.0 22.23.5
check "version compare: equal is not newer" bash -c '! (. "'"$ROOT"'/deploy/node.sh"; node_version_newer 22.24.0 22.24.0)'
check "version compare: 22.10 newer than 22.9" node_version_newer 22.10.0 22.9.3

publish 22.23.5
node_install >/dev/null
check "fresh install" [ "$("$NODE_BIN_DIR/node" -p x)" = 22.23.5 ]

publish 22.24.0
out="$(node_refresh)"
check "refresh installs a newer version" [ "$("$NODE_BIN_DIR/node" -p x)" = 22.24.0 ]
check "refresh reports it" grep -q 'v22.23.5 -> v22.24.0' <<<"$out"
check "previous version kept" [ -d "$NODE_PREFIX/node-v22.23.5" ]

out="$(node_refresh)"
check "refresh is a no-op when current" grep -q 'is current' <<<"$out"

publish 22.25.0
# Corrupt the tarball: checksum must fail and nothing must switch.
printf 'x' >> "$DIST/node-v22.25.0-linux-$ARCH.tar.xz"
if node_refresh >/dev/null 2>&1; then fail "bad checksum refused"; else pass "bad checksum refused"; fi
check "bad checksum leaves the old version" [ "$("$NODE_BIN_DIR/node" -p x)" = 22.24.0 ]

publish 22.25.0
node_refresh >/dev/null
publish 22.26.0
node_refresh >/dev/null
check "keeps two versions" [ "$(ls -1d "$NODE_PREFIX"/node-v*/ | wc -l)" -eq 2 ]
check "oldest removed" [ ! -d "$NODE_PREFIX/node-v22.24.0" ]
check "current is newest" [ "$(readlink -f "$NODE_PREFIX/current")" = "$NODE_PREFIX/node-v22.26.0" ]

if [ "$FAILS" -eq 0 ]; then echo "all node tests passed"; else echo "$FAILS failed" >&2; exit 1; fi
