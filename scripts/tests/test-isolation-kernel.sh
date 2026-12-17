#!/bin/sh
# Isolated Linux namespace test; never changes host networking or firewall.
set -eu
r="mywrt-r-$$"
c="mywrt-c-$$"
w="mywrt-w-$$"
tmp="$(mktemp)"
cleanup() {
	ip netns del "$c" 2>/dev/null || true
	ip netns del "$w" 2>/dev/null || true
	ip netns del "$r" 2>/dev/null || true
	rm -f "$tmp"
}
trap cleanup EXIT
ip netns add "$r"
ip netns add "$c"
ip netns add "$w"
ip -n "$r" link add br-lan type veth peer name client netns "$c"
ip -n "$r" link add wan-test type veth peer name upstream netns "$w"
ip -n "$c" link set client address 02:11:22:33:44:55
ip -n "$r" link set br-lan address 02:11:22:33:44:01
ip -n "$r" link set wan-test address 02:11:22:33:44:02
ip -n "$w" link set upstream address 02:11:22:33:44:03
for ns in "$r" "$c" "$w"; do
	ip netns exec "$ns" sysctl -qw net.ipv6.conf.all.disable_ipv6=0
	ip -n "$ns" link set lo up
done
ip -n "$r" addr add 192.0.2.1/24 dev br-lan
ip -n "$c" addr add 192.0.2.2/24 dev client
ip -n "$r" addr add 198.51.100.1/24 dev wan-test
ip -n "$w" addr add 198.51.100.2/24 dev upstream
ip -n "$r" -6 addr add 2001:db8:1::1/64 dev br-lan nodad
ip -n "$c" -6 addr add 2001:db8:1::2/64 dev client nodad
ip -n "$r" -6 addr add 2001:db8:2::1/64 dev wan-test nodad
ip -n "$w" -6 addr add 2001:db8:2::2/64 dev upstream nodad
for dev in br-lan wan-test; do ip -n "$r" link set "$dev" up; done
ip -n "$c" link set client up
ip -n "$w" link set upstream up
ip -n "$c" route add default via 192.0.2.1
ip -n "$w" route add default via 198.51.100.1
ip -n "$c" -6 route add default via 2001:db8:1::1
ip -n "$w" -6 route add default via 2001:db8:2::1
ip netns exec "$r" sysctl -qw net.ipv4.ip_forward=1
ip netns exec "$r" sysctl -qw net.ipv6.conf.all.forwarding=1
# Fix neighbour entries so the test measures forwarding, not DAD/ND startup.
ip -n "$c" -6 neigh replace 2001:db8:1::1 lladdr 02:11:22:33:44:01 nud permanent dev client
ip -n "$r" -6 neigh replace 2001:db8:1::2 lladdr 02:11:22:33:44:55 nud permanent dev br-lan
ip -n "$r" -6 neigh replace 2001:db8:2::2 lladdr 02:11:22:33:44:03 nud permanent dev wan-test
ip -n "$w" -6 neigh replace 2001:db8:2::1 lladdr 02:11:22:33:44:02 nud permanent dev upstream
ip -n "$r" -6 route show
ip netns exec "$c" ping -6 -c 1 -W 3 2001:db8:1::1
ip netns exec "$c" ping -c 1 -W 2 192.0.2.1
ip netns exec "$c" ping -c 1 -W 2 198.51.100.2
ip netns exec "$c" ping -6 -c 1 -W 2 2001:db8:2::2
{ printf 'table inet fw4 {\n'; sh backend/bin/mywrt isolation render 02:11:22:33:44:55 br-lan; printf '}\n'; } > "$tmp"
ip netns exec "$r" nft -c -f "$tmp"
ip netns exec "$r" nft -f "$tmp"
if ip netns exec "$c" ping -c 1 -W 1 192.0.2.1; then echo 'gateway isolation failed' >&2; exit 1; fi
if ip netns exec "$c" ping -c 1 -W 1 198.51.100.2; then echo 'IPv4 isolation failed' >&2; exit 1; fi
if ip netns exec "$c" ping -6 -c 1 -W 1 2001:db8:2::2; then echo 'IPv6 isolation failed' >&2; exit 1; fi
ip netns exec "$r" nft -nn -y list chain inet fw4 mywrt_iso_021122334455 | grep -E 'counter packets [1-9][0-9]* bytes [0-9]+ drop'
ip netns exec "$r" nft delete table inet fw4
ip netns exec "$c" ping -c 1 -W 2 198.51.100.2
ip netns exec "$c" ping -6 -c 1 -W 2 2001:db8:2::2
echo 'Isolated IPv4/IPv6 kernel forwarding, drop and removal verified.'
