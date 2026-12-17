#!/usr/bin/env bash
# Host integration: compile the same upstream uHTTPd and UCI revisions used
# by OpenWrt 25.12; exercise real CGI dispatch and real UCI against a temp root.
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"
pid=""
buspid=""
rpcpid=""
cleanup() {
  for child in "$rpcpid" "$buspid" "$pid"; do
    if [[ -n "$child" ]]; then kill "$child" 2>/dev/null || true; wait "$child" 2>/dev/null || true; fi
  done
  rm -rf "$work"
}
trap cleanup EXIT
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
getsrc ubus 24864e7840b3a02a9ef76284a373f6b2f00b8a9b
getsrc rpcd d99f703e4035d03fbcfbada3cb697db346c2b984
# Relocate compile-time defaults ONLY for this isolated test build. No host
# /etc/config, /var/run/rpcd, /tmp/.uci, or system ubus socket is touched.
fixture="$work/rpc-fixture"
mkdir -p "$fixture/config" "$fixture/delta" "$fixture/uci-state" "$fixture/rpcd" "$fixture/bus" "$fixture/acl"
python3 - "$work/src" "$fixture" <<'PY'
from pathlib import Path
import sys
src, fixture = map(Path, sys.argv[1:])
def replace(path, pairs):
    p = src / path
    text = p.read_text()
    for old, new in pairs:
        assert old in text, (path, old)
        text = text.replace(old, str(new))
    p.write_text(text)
replace('uci/uci.h', [
    ('"/etc/config"', f'"{fixture}/config"'),
    ('"/tmp/.uci"', f'"{fixture}/delta"'),
    ('"/var/run/uci"', f'"{fixture}/uci-state"'),
])
replace('rpcd/include/rpcd/uci.h', [
    ('"/etc/config/"', f'"{fixture}/config/"'),
    ('"/var/run/rpcd"', f'"{fixture}/rpcd"'),
])
replace('rpcd/include/rpcd/session.h', [
    ('"/var/run/rpcd/sessions"', f'"{fixture}/rpcd/sessions"'),
])
replace('ubus/CMakeLists.txt', [
    ('"/var/run/ubus/ubus.sock"', f'"{fixture}/bus/ubus.sock"'),
])
PY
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

# Exercise the exact pinned rpcd native write/rollback behavior on an isolated
# test configuration using a private Unix socket, never a physical router.
build ubus -DBUILD_LUA=OFF -DBUILD_EXAMPLES=OFF
build rpcd -DFILE_SUPPORT=OFF -DIWINFO_SUPPORT=OFF -DRPCSYS_SUPPORT=OFF -DUCODE_SUPPORT=OFF
cat > "$fixture/config/dhcp" <<'EOF'
config dnsmasq 'main'
	option domain 'lan'
config host 'existing'
	option mac '02:00:00:00:00:02'
	option ip '192.168.88.102'
EOF
cp "$fixture/config/dhcp" "$fixture/dhcp.original"
# Only the current OS user can call the private test socket. The fixture ACL
# is root-owned as ubusd requires; no system ACL or production ACL is changed.
python3 - "$(id -un)" > "$fixture/acl/test.json" <<'PY'
import json, sys
print(json.dumps({
    "user": sys.argv[1],
    "access": {name: {"methods": ["*"]} for name in ("session", "uci")},
    "publish": ["session", "uci", "rc"]
}))
PY
if [[ "$(id -u)" != 0 ]]; then sudo -n chown root:root "$fixture/acl/test.json"; fi
socket="$fixture/bus/ubus.sock"
"$prefix/sbin/ubusd" -s "$socket" -A "$fixture/acl" > "$work/ubusd.log" 2>&1 &
buspid=$!
for i in {1..40}; do [[ -S "$socket" ]] && break; sleep .1; done
[[ -S "$socket" ]]
"$prefix/sbin/rpcd" -s "$socket" > "$work/rpcd.log" 2>&1 &
rpcpid=$!
ub="$prefix/bin/ubus"
for i in {1..40}; do "$ub" -s "$socket" list uci | grep -Fxq uci && break; sleep .1; done
"$ub" -s "$socket" list uci | grep -Fxq uci
newsession() {
  "$ub" -s "$socket" call session create '{"timeout":180}' | python3 -c 'import json,sys;print(json.load(sys.stdin)["ubus_rpc_session"])'
}
sid="$(newsession)"
denied="$(newsession)"
[[ "$sid" =~ ^[0-9a-f]{32}$ && "$denied" =~ ^[0-9a-f]{32}$ ]]
"$ub" -s "$socket" call session grant "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"uci\",\"objects\":[[\"dhcp\",\"read\"],[\"dhcp\",\"write\"]]}"
calluci() {
  local method="$1" args="$2"
  # Use the same session argument that uHTTPd attaches to authenticated RPC.
  local payload
  payload="$(python3 -c 'import json,sys;v=json.loads(sys.argv[1]);v["ubus_rpc_session"]=sys.argv[2];print(json.dumps(v))' "$args" "$sid")"
  "$ub" -s "$socket" call uci "$method" "$payload"
}
section=mywrt_lease_020000000001
mac=02:00:00:00:00:01
ip=192.168.88.101
add="{\"config\":\"dhcp\",\"type\":\"host\",\"name\":\"$section\",\"values\":{\"mac\":\"$mac\",\"ip\":\"$ip\"}}"
if "$ub" -s "$socket" call uci add "{\"ubus_rpc_session\":\"$denied\",\"config\":\"dhcp\",\"type\":\"host\",\"name\":\"denied\"}"; then
  echo 'Unexpected unprivileged UCI write' >&2; exit 1
fi
calluci add "$add"
cmp "$fixture/config/dhcp" "$fixture/dhcp.original"
calluci changes '{}' > "$work/delta.json"
python3 - "$work/delta.json" "$section" "$mac" "$ip" <<'PY'
import json,sys
v=json.load(open(sys.argv[1]))["changes"]
s,mac,ip=sys.argv[2:]
assert set(v)=={"dhcp"},v
d=v["dhcp"]
assert len(d)==3 and (["set",s,"host"] in d or ["add",s,"host"] in d),d
assert ["set",s,"mac",mac] in d and ["set",s,"ip",ip] in d,d
PY
calluci apply '{"rollback":true,"timeout":3}'
grep -q "$section" "$fixture/config/dhcp"
calluci changes '{}' | python3 -c 'import json,sys;assert not json.load(sys.stdin)["changes"]'
# Independent server timer rolls back without any browser or client request.
for i in {1..60}; do cmp -s "$fixture/config/dhcp" "$fixture/dhcp.original" && break; sleep .1; done
cmp "$fixture/config/dhcp" "$fixture/dhcp.original"
calluci changes '{}' > "$work/restored-delta.json"
python3 - "$work/delta.json" "$work/restored-delta.json" <<'PY'
import json,sys
assert json.load(open(sys.argv[1]))==json.load(open(sys.argv[2])), "Native restored delta differs"
PY
calluci revert '{"config":"dhcp"}'
calluci changes '{}' | python3 -c 'import json,sys;assert not json.load(sys.stdin)["changes"]'
calluci add "$add"
calluci apply '{"rollback":true,"timeout":10}'
calluci confirm '{}'
grep -q "$section" "$fixture/config/dhcp"
calluci delete "{\"config\":\"dhcp\",\"section\":\"$section\"}"
calluci changes '{}' | python3 -c 'import json,sys;v=json.load(sys.stdin)["changes"];assert v=={"dhcp":[["remove",sys.argv[1]]]},v' "$section"
calluci apply '{"rollback":true,"timeout":10}'
! grep -q "$section" "$fixture/config/dhcp"
calluci rollback '{}'
grep -q "$section" "$fixture/config/dhcp"
calluci revert '{"config":"dhcp"}'
calluci changes '{}' | python3 -c 'import json,sys;assert not json.load(sys.stdin)["changes"]'
grep -q '192.168.88.102' "$fixture/config/dhcp"
echo 'Pinned real rpcd: ACL denial, exact named DHCP delta, timeout rollback, restored delta cleanup, confirm and explicit rollback: PASS'

# Real rpcd delta shapes for the expanded test.8 configuration editors.
# These are temporary fixture configs, not live network/firewall services.
cat > "$fixture/config/network" <<'EOF'
config interface 'wan'
	option proto 'dhcp'
	option peerdns '1'
	list dns '9.9.9.9'
config interface 'lan'
	option proto 'static'
	option ipaddr '192.168.88.1'
	option netmask '255.255.255.0'
EOF
cat >> "$fixture/config/dhcp" <<'EOF'
config dhcp 'lan'
	option interface 'lan'
	option start '100'
	option limit '100'
	option leasetime '12h'
EOF
cat > "$fixture/config/firewall" <<'EOF'
config zone 'lan'
	option name 'lan'
	list network 'lan'
config zone 'wan'
	option name 'wan'
	list network 'wan'
EOF
sid="$(newsession)"
"$ub" -s "$socket" call session grant "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"uci\",\"objects\":[[\"network\",\"read\"],[\"network\",\"write\"],[\"firewall\",\"read\"],[\"firewall\",\"write\"],[\"dhcp\",\"read\"],[\"dhcp\",\"write\"]]}"
calluci set '{"config":"network","section":"wan","values":{"peerdns":"0","dns":["1.1.1.1","8.8.8.8"]}}'
calluci changes '{}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["changes"]; d=v["network"]; expected=[["set","wan","peerdns","0"],["remove","wan","dns"],["list-add","wan","dns","1.1.1.1"],["list-add","wan","dns","8.8.8.8"]]; assert set(v)=={"network"} and sorted(d)==sorted(expected),v'
calluci apply '{"rollback":true,"timeout":10}'
calluci confirm '{}'
calluci get '{"config":"network","section":"wan"}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["values"]; assert v["peerdns"]=="0" and v["dns"]==["1.1.1.1","8.8.8.8"],v'
calluci delete '{"config":"network","section":"wan","options":["dns","peerdns"]}'
calluci changes '{}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["changes"]; assert set(v)=={"network"} and sorted(v["network"])==sorted([["remove","wan","dns"],["remove","wan","peerdns"]]),v'
calluci apply '{"rollback":true,"timeout":10}'
calluci confirm '{}'
calluci get '{"config":"network","section":"wan"}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["values"]; assert "dns" not in v and "peerdns" not in v,v'
calluci set '{"config":"dhcp","section":"lan","values":{"start":"90","limit":"120","leasetime":"6h"}}'
calluci changes '{}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["changes"]; assert set(v)=={"dhcp"} and sorted(v["dhcp"])==sorted([["set","lan","start","90"],["set","lan","limit","120"],["set","lan","leasetime","6h"]]),v'
calluci apply '{"rollback":true,"timeout":10}'
calluci rollback '{}'
calluci revert '{"config":"dhcp"}'
calluci get '{"config":"dhcp","section":"lan"}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["values"]; assert v["start"]=="100" and v["limit"]=="100" and v["leasetime"]=="12h",v'
for kind in rule redirect; do
  if [[ "$kind" == rule ]]; then
    spec='{"config":"firewall","type":"rule","name":"mywrt_schedule_020000000001","values":{"name":"MyWrt scheduled restriction 02:00:00:00:00:01","src":"lan","dest":"wan","src_mac":"02:00:00:00:00:01","proto":"all","target":"REJECT","start_time":"08:00:00","stop_time":"10:00:00","utc_time":"1"}}'
  else
    spec='{"config":"firewall","type":"redirect","name":"mywrt_dnat_tcp_8080","values":{"name":"MyWrt TCP 8080","src":"wan","dest":"lan","family":"ipv4","proto":"tcp","src_dport":"8080","dest_ip":"192.168.88.101","dest_port":"80","target":"DNAT"}}'
  fi
  calluci add "$spec"
  calluci changes '{}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["changes"]; s=json.loads(sys.argv[1]); d=v["firewall"]; n=s["name"]; t=s["type"]; assert set(v)=={"firewall"} and len(d)==len(s["values"])+1 and (["set",n,t] in d or ["add",n,t] in d) and all(["set",n,k,val] in d for k,val in s["values"].items()),v' "$spec"
  calluci apply '{"rollback":true,"timeout":10}'
  calluci rollback '{}'
  calluci revert '{"config":"firewall"}'
done
calluci changes '{}' | python3 -c 'import json,sys;assert not json.load(sys.stdin)["changes"]'
! grep -q mywrt_ "$fixture/config/firewall"
echo 'Pinned real rpcd: DNS list replacement/removal, DHCP range/lease and firewall rule/redirect deltas with rollback: PASS'

# DNS host records and NTP lists: exact real UCI changes, never touch host config.
cat >> "$fixture/config/dhcp" <<'EOF'
config dnsmasq 'main_dns'
EOF
cat > "$fixture/config/system" <<'EOF'
config timeserver 'ntp'
	list server '0.openwrt.pool.ntp.org'
	option enabled '1'
EOF
sid="$(newsession)"
"$ub" -s "$socket" call session grant "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"uci\",\"objects\":[[\"dhcp\",\"read\"],[\"dhcp\",\"write\"],[\"system\",\"read\"],[\"system\",\"write\"]]}"
calluci add '{"config":"dhcp","type":"domain","name":"mywrt_domain_0000000000000001","values":{"name":"nas.example.com","ip":"192.168.88.10"}}'
calluci changes '{}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["changes"]; d=v["dhcp"]; n="mywrt_domain_0000000000000001"; assert set(v)=={"dhcp"} and len(d)==3 and (["set",n,"domain"] in d or ["add",n,"domain"] in d) and ["set",n,"name","nas.example.com"] in d and ["set",n,"ip","192.168.88.10"] in d,v'
calluci apply '{"rollback":true,"timeout":10}'
calluci rollback '{}'
calluci revert '{"config":"dhcp"}'
calluci set '{"config":"system","section":"ntp","values":{"server":["time.example.com","192.168.88.10"]}}'
calluci changes '{}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["changes"]; assert v=={"system":[["remove","ntp","server"],["list-add","ntp","server","time.example.com"],["list-add","ntp","server","192.168.88.10"]]},v'
calluci apply '{"rollback":true,"timeout":10}'
calluci rollback '{}'
calluci revert '{"config":"system"}'
echo 'Pinned real rpcd: local DNS and NTP delta and rollback: PASS'

# Nikki configuration-only fixture. Verify scoped type reads and exact changes;
# this does not start/reload Nikki or validate actual proxy traffic.
cat > "$fixture/config/nikki" <<'EOF'
config proxy 'proxy'
	option enabled '1'
config lan_access_control 'fixture_mac'
	option enabled '1'
	list mac '02:00:00:00:00:01'
	option dns '0'
	option proxy '1'
EOF
sid="$(newsession)"
"$ub" -s "$socket" call session grant "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"uci\",\"objects\":[[\"nikki\",\"read\"],[\"nikki\",\"write\"]]}"
calluci get '{"config":"nikki","type":"lan_access_control"}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["values"]; assert set(v)=={"fixture_mac"} and v["fixture_mac"]["mac"]==["02:00:00:00:00:01"],v'
calluci set '{"config":"nikki","section":"fixture_mac","values":{"dns":"1","proxy":"0"}}'
calluci changes '{}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["changes"]; assert set(v)=={"nikki"} and sorted(v["nikki"])==sorted([["set","fixture_mac","dns","1"],["set","fixture_mac","proxy","0"]]),v'
calluci apply '{"rollback":true,"timeout":10}'
calluci get '{"config":"nikki","type":"lan_access_control"}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["values"]; assert v["fixture_mac"]["dns"]=="1" and v["fixture_mac"]["proxy"]=="0",v'
calluci rollback '{}'
calluci revert '{"config":"nikki"}'
calluci get '{"config":"nikki","type":"lan_access_control"}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["values"]; assert v["fixture_mac"]["dns"]=="0" and v["fixture_mac"]["proxy"]=="1",v'
echo 'Pinned real rpcd: Nikki scoped read, exact switch delta and rollback: PASS'

# Wireless fixture only. No host Wi-Fi service is started.
cat > "$fixture/config/wireless" <<'EOF'
config wifi-iface 'guest'
	option mode 'ap'
	option device 'radio0'
	option network 'guest'
	option ssid 'Old Guest'
	option hidden '0'
	option isolate '0'
EOF
sid="$(newsession)"
"$ub" -s "$socket" call session grant "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"uci\",\"objects\":[[\"wireless\",\"read\"],[\"wireless\",\"write\"]]}"
calluci set '{"config":"wireless","section":"guest","values":{"ssid":"New Guest","hidden":"1","isolate":"1"}}'
calluci changes '{}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["changes"]; assert set(v)=={"wireless"} and sorted(v["wireless"])==sorted([["set","guest","ssid","New Guest"],["set","guest","hidden","1"],["set","guest","isolate","1"]]),v'
calluci apply '{"rollback":true,"timeout":10}'
calluci get '{"config":"wireless","type":"wifi-iface"}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["values"]["guest"]; assert v["ssid"]=="New Guest" and v["hidden"]=="1" and v["isolate"]=="1",v'
calluci rollback '{}'
calluci revert '{"config":"wireless"}'
calluci get '{"config":"wireless","type":"wifi-iface"}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["values"]["guest"]; assert v["ssid"]=="Old Guest" and v["hidden"]=="0" and v["isolate"]=="0",v'
echo 'Pinned real rpcd: wireless scoped read, exact AP settings and rollback: PASS'

# Native system timezone update changes both canonical fields and rolls back.
cat >> "$fixture/config/system" <<'EOF'
config system 'system'
	option zonename 'UTC'
	option timezone 'UTC0'
EOF
sid="$(newsession)"
"$ub" -s "$socket" call session grant "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"uci\",\"objects\":[[\"system\",\"read\"],[\"system\",\"write\"]]}"
calluci set '{"config":"system","section":"system","values":{"zonename":"Asia/Shanghai","timezone":"CST-8"}}'
calluci changes '{}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["changes"]; assert set(v)=={"system"} and sorted(v["system"])==sorted([["set","system","zonename","Asia/Shanghai"],["set","system","timezone","CST-8"]]),v'
calluci apply '{"rollback":true,"timeout":10}'
calluci rollback '{}'
calluci revert '{"config":"system"}'
calluci get '{"config":"system","section":"system"}' | python3 -c 'import json,sys; v=json.load(sys.stdin)["values"]; assert v["zonename"]=="UTC" and v["timezone"]=="UTC0",v'
echo 'Pinned real rpcd: system timezone pair and rollback: PASS'

cat > "$fixture/config/mac_blacklist" <<'EOF'
config settings 'base'
	list mac_list '02:00:00:00:00:01'
EOF
cat > "$fixture/config/fwx" <<'EOF'
config macfilter 'macfilter'
	option enable '1'
EOF
sid="$(newsession)"
"$ub" -s "$socket" call session grant "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"uci\",\"objects\":[[\"mac_blacklist\",\"read\"],[\"mac_blacklist\",\"write\"],[\"fwx\",\"read\"],[\"fwx\",\"write\"]]}"
calluci set '{"config":"mac_blacklist","section":"base","values":{"mac_list":["02:00:00:00:00:01","02:00:00:00:00:02"]}}'
calluci changes '{}' | python3 -c 'import json,sys;v=json.load(sys.stdin)["changes"];assert v=={"mac_blacklist":[["remove","base","mac_list"],["list-add","base","mac_list","02:00:00:00:00:01"],["list-add","base","mac_list","02:00:00:00:00:02"]]},v'
calluci apply '{"rollback":true,"timeout":10}'
calluci rollback '{}'
calluci revert '{"config":"mac_blacklist"}'
calluci delete '{"config":"mac_blacklist","section":"base","option":"mac_list"}'
calluci changes '{}' | python3 -c 'import json,sys;v=json.load(sys.stdin)["changes"];assert v=={"mac_blacklist":[["remove","base","mac_list"]]},v'
calluci apply '{"rollback":true,"timeout":10}'
calluci rollback '{}'
calluci revert '{"config":"mac_blacklist"}'
calluci set '{"config":"fwx","section":"macfilter","values":{"enable":"0"}}'
calluci changes '{}' | python3 -c 'import json,sys;v=json.load(sys.stdin)["changes"];assert v=={"fwx":[["set","macfilter","enable","0"]]},v'
calluci apply '{"rollback":true,"timeout":10}'
calluci rollback '{}'
calluci revert '{"config":"fwx"}'
echo 'Pinned real rpcd: FWX blacklist and filter enable delta and rollback: PASS'

# More network configuration fixtures (no actual network/firewall changes).
cat > "$fixture/config/network" <<'EOF'
config interface 'wan'
	option proto 'dhcp'
	option device 'eth1'
config interface 'lan'
	option proto 'static'
	option ipaddr '192.168.88.1'
	option netmask '255.255.255.0'
	option ip6assign '60'
config interface 'wan6'
	option proto 'dhcpv6'
	option reqprefix 'auto'
EOF
sid="$(newsession)"
"$ub" -s "$socket" call session grant "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"uci\",\"objects\":[[\"network\",\"read\"],[\"network\",\"write\"]]}"
calluci set '{"config":"network","section":"wan","values":{"proto":"static","ipaddr":"192.168.1.2","netmask":"255.255.255.0","gateway":"192.168.1.1"}}'
calluci changes '{}' | python3 -c 'import json,sys;v=json.load(sys.stdin)["changes"];assert set(v)=={"network"} and sorted(v["network"])==sorted([["set","wan","proto","static"],["set","wan","ipaddr","192.168.1.2"],["set","wan","netmask","255.255.255.0"],["set","wan","gateway","192.168.1.1"]]),v'
calluci apply '{"rollback":true,"timeout":10}'
calluci rollback '{}'
calluci revert '{"config":"network"}'
calluci set '{"config":"network","section":"wan6","values":{"reqprefix":"56"}}'
calluci changes '{}' | python3 -c 'import json,sys;v=json.load(sys.stdin)["changes"];assert v=={"network":[["set","wan6","reqprefix","56"]]},v'
calluci apply '{"rollback":true,"timeout":10}'
calluci rollback '{}'
calluci revert '{"config":"network"}'
calluci add '{"config":"network","type":"route","name":"mywrt_route_0000000000000001","values":{"interface":"lan","target":"192.168.10.0/24","gateway":"192.168.88.2","metric":"100"}}'
calluci changes '{}' | python3 -c 'import json,sys;v=json.load(sys.stdin)["changes"];n="mywrt_route_0000000000000001";d=v["network"];assert set(v)=={"network"} and len(d)==5 and (["set",n,"route"] in d or ["add",n,"route"] in d) and all(["set",n,k,val] in d for k,val in {"interface":"lan","target":"192.168.10.0/24","gateway":"192.168.88.2","metric":"100"}.items()),v'
calluci apply '{"rollback":true,"timeout":10}'
calluci rollback '{}'
calluci revert '{"config":"network"}'
echo 'Pinned real rpcd: WAN static protocol, IPv6 prefix and route delta/rollback: PASS'

sid="$(newsession)"
"$ub" -s "$socket" call session grant "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"uci\",\"objects\":[[\"nikki\",\"read\"],[\"nikki\",\"write\"]]}"
calluci add '{"config":"nikki","type":"lan_access_control","name":"mywrt_nikki_020000000002","values":{"enabled":"1","mac":["02:00:00:00:00:02"],"dns":"1","proxy":"0"}}'
calluci changes '{}' | python3 -c 'import json,sys;v=json.load(sys.stdin)["changes"];n="mywrt_nikki_020000000002";d=v["nikki"];assert set(v)=={"nikki"} and len(d)==5 and (["set",n,"lan_access_control"] in d or ["add",n,"lan_access_control"] in d) and ["list-add",n,"mac","02:00:00:00:00:02"] in d and all(["set",n,k,x] in d for k,x in {"enabled":"1","dns":"1","proxy":"0"}.items()),v'
calluci apply '{"rollback":true,"timeout":10}'
calluci rollback '{}'
calluci revert '{"config":"nikki"}'
echo 'Pinned real rpcd: Nikki append delta and rollback: PASS'

# Multiple independent native configs must be covered by the SAME rollback.
# The fixture remains on a private bus and contains no real network state.
cat >> "$fixture/config/firewall" <<'EOF'
config redirect 'mywrt_dnat_tcp_8080'
	option name 'MyWrt TCP 8080'
	option src 'wan'
	option dest 'lan'
	option family 'ipv4'
	option proto 'tcp'
	option src_dport '8080'
	option dest_ip '192.168.88.101'
	option dest_port '80'
	option target 'DNAT'
EOF
for cfg in network dhcp firewall; do cp "$fixture/config/$cfg" "$fixture/$cfg.batch-before"; done
sid="$(newsession)"
"$ub" -s "$socket" call session grant "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"uci\",\"objects\":[[\"network\",\"read\"],[\"network\",\"write\"],[\"firewall\",\"read\"],[\"firewall\",\"write\"],[\"dhcp\",\"read\"],[\"dhcp\",\"write\"]]}"
calluci set '{"config":"network","section":"lan","values":{"ipaddr":"192.168.90.1"}}'
calluci set '{"config":"dhcp","section":"mywrt_lease_020000000001","values":{"ip":"192.168.90.101"}}'
calluci set '{"config":"firewall","section":"mywrt_dnat_tcp_8080","values":{"dest_ip":"192.168.90.101"}}'
calluci changes '{}' > "$work/batch-delta.json"
python3 - "$work/batch-delta.json" <<'PY'
import json, sys
v=json.load(open(sys.argv[1]))["changes"]
assert v=={"network":[["set","lan","ipaddr","192.168.90.1"]],"dhcp":[["set","mywrt_lease_020000000001","ip","192.168.90.101"]],"firewall":[["set","mywrt_dnat_tcp_8080","dest_ip","192.168.90.101"]]},v
PY
calluci apply '{"rollback":true,"timeout":10}'
grep -q '192.168.90.1' "$fixture/config/network"
grep -q '192.168.90.101' "$fixture/config/dhcp"
grep -q '192.168.90.101' "$fixture/config/firewall"
calluci changes '{}' | python3 -c 'import json,sys;assert not json.load(sys.stdin)["changes"]'
calluci rollback '{}'
for cfg in network dhcp firewall; do cmp "$fixture/config/$cfg" "$fixture/$cfg.batch-before"; done
calluci changes '{}' > "$work/batch-restored.json"
python3 - "$work/batch-delta.json" "$work/batch-restored.json" <<'PY'
import json,sys
assert json.load(open(sys.argv[1]))==json.load(open(sys.argv[2]))
PY
for cfg in firewall dhcp network; do calluci revert "{\"config\":\"$cfg\"}"; done
calluci changes '{}' | python3 -c 'import json,sys;assert not json.load(sys.stdin)["changes"]'
echo 'Pinned real rpcd: network/DHCP/firewall joint apply and exact full rollback: PASS'
