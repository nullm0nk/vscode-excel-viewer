#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
version=22.15.0
cache=dist/native-headers
mkdir -p "$cache" dist/native
archive="$cache/node-v$version-headers.tar.gz"
if [[ ! -f $archive ]]; then
  curl --fail --silent --show-error --location "https://nodejs.org/dist/v$version/node-v$version-headers.tar.gz" -o "$archive"
fi
printf '%s  %s\n' cda8bbbfb4f7fb19b65efd5faabc97ccea1e94422e7066b9a1e70280c1ca6453 "$archive" | sha256sum -c -
tar -xf "$archive" -C "$cache"
"${MINGW_CXX:-x86_64-w64-mingw32-g++}" -std=c++20 -Wall -Wextra -Wno-cast-function-type -O2 -shared -static -s \
  -I "$cache/node-v$version/include/node" native/clipboard.cpp -luser32 \
  -Wl,--no-insert-timestamp -o dist/native/clipboard.node
