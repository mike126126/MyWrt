const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const code = fs.readFileSync('packages/luci-theme-mywrt/root/www/luci-static/mywrt/entry.js','utf8');
for (const [pathname,search,target] of [
  ['/cgi-bin/luci','', '/mywrt/'], ['/cgi-bin/luci/','', '/mywrt/'],
  ['/cgi-bin/luci/admin/status/overview','', '/mywrt/'],
  ['/cgi-bin/luci/admin/status/overview','?mywrt-native=1',null],
  ['/cgi-bin/luci/admin/system/system','',null],
  ['/cgi-bin/luci/admin/services/nikki','',null], ['/ubus','',null], ['/mywrt/','',null]
]) {
  let actual=null;
  vm.runInNewContext(code,{window:{location:{pathname,search,replace(v){actual=v;}}}});
  assert.equal(actual,target,pathname+search);
}
console.log('Theme entry route isolation: PASS');
