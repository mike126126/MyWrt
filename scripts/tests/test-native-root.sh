#!/usr/bin/env bash
# Host integration: compile the same upstream uHTTPd and UCI revisions used
# by OpenWrt 25.12; exercise real CGI dispatch and real UCI against a temp root.
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"
pid=""
trap 'if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi; rm -rf "$work"' EXIT
prefix="$work/host"
export LD_LIBRARY_PATH="$prefix/lib:${LD_LIBRARY_PATH:-}"
export PATH="$prefix/bin:$PATH"
mkdir -p "$prefix" "$work/src"
getsrc() {
  local name="$1" sha="$2"
  git init -q "$work/src/$name"
  git -C "$work/src/$name" fetch -q --depth=1 "https://github.com/openwrt/$name.git" "$sha"
  git -C "$work/src/$name" checkout -q --detach FETCH_HEAD
  [[ "$(git -C "$work/src/$name" rev-parse HEAD)" = "$sha" ]]
}
getsrc libubox ff13b89e82e64cdd7853419504e51ec0c7e487e0
getsrc uci 66127cd76c5d0bd46d5a90302cc6110f53a4e2f8
getsrc uhttpd 93b05e0b65d91c23c5aa8fdde378df1f174ec71d
build() {
  local name="$1"; shift
  cmake -S "$work/src/$name" -B "$work/build-$name" -DCMAKE_INSTALL_PREFIX="$prefix" -DCMAKE_PREFIX_PATH="$prefix" -DCMAKE_INSTALL_LIBDIR=lib -DCMAKE_INSTALL_RPATH="$prefix/lib" "$@"
  cmake --build "$work/build-$name" --parallel 2
  cmake --install "$work/build-$name"
}
build libubox -DBUILD_LUA=OFF -DBUILD_EXAMPLES=OFF
build uci -DBUILD_LUA=OFF
build uhttpd -DTLS_SUPPORT=OFF -DLUA_SUPPORT=OFF -DUBUS_SUPPORT=OFF -DUCODE_SUPPORT=OFF
root="$work/router"
export MYWRT_THEME_ROOT="$root"
mkdir -p "$root/etc/config" "$root/etc/init.d" "$root/tmp" "$root/www/cgi-bin" "$root/www/luci-static/mywrt" "$root/usr/libexec/mywrt" "$root/usr/share/ucode/luci/template/themes/bootstrap" "$work/bin" "$work/uci-delta"
touch "$root/usr/share/ucode/luci/template/themes/bootstrap/header.ut"
cat > "$root/etc/config/uhttpd" <<'EOF'
config uhttpd 'main'
	option home '/www'
	option cgi_prefix '/cgi-bin'
	option listen_http '127.0.0.1:8080'
EOF
cat > "$root/etc/config/luci" <<'EOF'
config core 'main'
	option mediaurlbase '/luci-static/maofan'
config internal 'themes'
	option MaoFan '/luci-static/maofan'
	option Bootstrap '/luci-static/bootstrap'
EOF
cat > "$work/bin/uci" <<'EOF'
#!/bin/sh
exec "$REAL_UCI" -c "$MYWRT_THEME_ROOT/etc/config" -t "$MYWRT_UCI_DELTA" "$@"
EOF
export REAL_UCI="$prefix/bin/uci" MYWRT_UCI_DELTA="$work/uci-delta"
chmod +x "$work/bin/uci"
export PATH="$work/bin:$PATH"
printf '#!/bin/sh\nexit 0\n' > "$root/etc/init.d/uhttpd"
chmod +x "$root/etc/init.d/uhttpd"
printf '<html><meta http-equiv="refresh" content="0; URL=cgi-bin/luci/"></html>\n' > "$root/www/index.html"
printf '<!doctype html><div id="app">MyWrt root</div>\n' > "$root/www/luci-static/mywrt/index.html"
printf 'native resource\n' > "$root/www/luci-static/native.txt"
install -m 755 "$repo/packages/luci-theme-mywrt/integration/root-response.sh" "$root/usr/libexec/mywrt/root-response"
install -m 755 "$repo/packages/luci-theme-mywrt/root/usr/libexec/mywrt/theme-register" "$root/usr/libexec/mywrt/theme-register"
# Relocate only fixed filesystem paths to the isolated test root, not request logic.
# uHTTPd clears the environment for CGI, so use a fixed test-only UCI wrapper.
printf '#!/bin/sh\nexec "%s" -c "%s" -t "%s" "$@"\n' "$prefix/bin/uci" "$root/etc/config" "$work/uci-delta" > "$work/cgi-uci"
chmod +x "$work/cgi-uci"
sed "s@uci -q get@$work/cgi-uci -q get@g; s@/usr/libexec/mywrt/root-response@$root/usr/libexec/mywrt/root-response@g; s@/www/luci-static/mywrt/index.html@$root/www/luci-static/mywrt/index.html@g" "$repo/packages/luci-theme-mywrt/root/www/cgi-bin/mywrt-root" > "$root/www/cgi-bin/mywrt-root"
chmod +x "$root/www/cgi-bin/mywrt-root"
register="$root/usr/libexec/mywrt/theme-register"
stock_hash="$(sha256sum "$root/www/index.html")"
"$register" register
[[ "$(uci get luci.main.mediaurlbase)" = /luci-static/maofan ]]
[[ "$(uci get luci.themes.MyWrt)" = /luci-static/mywrt ]]
[[ "$(uci get uhttpd.main.index_page)" = cgi-bin/mywrt-root ]]
"$register" register
[[ "$(cat "$root/etc/mywrt/theme-root-index")" = absent ]]
port="$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1]);s.close()')"
# -I is the exact argument emitted by OpenWrt's uhttpd.init index_page option.
"$prefix/bin/uhttpd" -f -h "$root/www" -p "127.0.0.1:$port" -x /cgi-bin -I "$(uci get uhttpd.main.index_page)" > "$work/http.log" 2>&1 &
pid=$!
base="http://127.0.0.1:$port"
for i in {1..30}; do curl -s -o /dev/null "$base/" && break; sleep .1; done
curl -fsS -D "$work/h" -o "$work/b" "$base/"
grep -iq '^Location: /index.html' "$work/h"
uci set luci.main.mediaurlbase=/luci-static/mywrt
uci commit luci
curl -fsS -D "$work/h" -o "$work/b" "$base/?source=pwa"
grep -q '^HTTP/1.1 200' "$work/h"
grep -iq '^X-MyWrt-Shell: 1' "$work/h"
grep -q 'MyWrt root' "$work/b"
[[ "$(curl -s -o /dev/null -w '%{http_code}' "$base/cgi-bin/mywrt-root")" = 404 ]]
[[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$base/")" = 405 ]]
[[ "$(curl -fsS "$base/luci-static/native.txt")" = 'native resource' ]]
uci set luci.main.mediaurlbase=/luci-static/maofan
uci commit luci
curl -fsS -D "$work/h" -o "$work/b" "$base/"
grep -iq '^Location: /index.html' "$work/h"
"$register" unregister
! uci -q get uhttpd.main.index_page
! uci -q get luci.themes.MyWrt
[[ "$(uci get luci.main.mediaurlbase)" = /luci-static/maofan ]]
[[ "$(sha256sum "$root/www/index.html")" = "$stock_hash" ]]
[[ "$(uci get uhttpd.main.listen_http)" = '127.0.0.1:8080' ]]
uci set uhttpd.main.index_page=index.html
uci commit uhttpd
"$register" register
"$register" unregister
[[ "$(uci get uhttpd.main.index_page)" = index.html ]]
"$register" register
uci set luci.main.mediaurlbase=/luci-static/mywrt
uci commit luci
"$register" unregister
[[ "$(uci get luci.main.mediaurlbase)" = /luci-static/bootstrap ]]
uci set luci.main.mediaurlbase=/luci-static/maofan
uci commit luci
uci -q delete uhttpd.main.index_page
uci add_list uhttpd.main.index_page=index.html
uci commit uhttpd
"$register" register
[[ "$(cat "$root/etc/mywrt/theme-root-index")" = index.html-list ]]
"$register" unregister
uci export uhttpd | grep -E "list index_page 'index.html'"
uci set uhttpd.main.index_page=custom.html
uci commit uhttpd
if "$register" register; then echo 'Custom index should be refused' >&2; exit 1; fi
[[ "$(uci get uhttpd.main.index_page)" = custom.html ]]
! uci -q get luci.themes.MyWrt
echo 'Real uHTTPd CGI root and real UCI registration/switch/uninstall: PASS'
