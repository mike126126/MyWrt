#!/bin/sh
# Root-response integration candidate. Not yet installed by the APK.
# Arguments are supplied exclusively by the future fixed CGI wrapper, never HTTP input.
set -eu
theme="$1"
shell_file="$2"
method="$3"
request_uri="$4"
path="${request_uri%%\?*}"
if [ "$path" != / ]; then
	printf 'Status: 404 Not Found\r\nCache-Control: no-store\r\nContent-Type: text/plain\r\n\r\n'
	exit 0
fi
case "$method" in
	GET|HEAD) ;;
	*) printf 'Status: 405 Method Not Allowed\r\nAllow: GET, HEAD\r\nCache-Control: no-store\r\n\r\n'; exit 0 ;;
esac
if [ "$theme" != /luci-static/mywrt ] || [ ! -r "$shell_file" ]; then
	# The future integration may only use this fallback on a verified stock homepage.
	printf 'Status: 302 Found\r\nLocation: /index.html\r\nCache-Control: no-store\r\n\r\n'
	exit 0
fi
printf 'Status: 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nX-MyWrt-Shell: 1\r\n\r\n'
[ "$method" = HEAD ] || cat "$shell_file"
