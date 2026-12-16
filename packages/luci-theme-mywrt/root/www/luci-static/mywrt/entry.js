/* Redirect only LuCI's normal management landing pages when MyWrt is selected.
 * No API, plugin, login form submission, or explicit native compatibility redirect. */
(function () {
  'use strict';
  var path = window.location.pathname.replace(/\/+$/, '');
  var landing = ['/cgi-bin/luci', '/cgi-bin/luci/admin', '/cgi-bin/luci/admin/status', '/cgi-bin/luci/admin/status/overview'];
  if (landing.indexOf(path) === -1 || window.location.search) return;
  window.location.replace('/mywrt/');
})();
