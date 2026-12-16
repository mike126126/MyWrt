const assert = require('node:assert/strict');
const fs = require('node:fs');
const root = 'packages/luci-theme-mywrt/root/';
const templates = ['header.ut','footer.ut','sysauth.ut'].map(n => fs.readFileSync(root+'usr/share/ucode/luci/template/themes/mywrt/'+n,'utf8'));
for (const t of templates) {
  assert.doesNotMatch(t, /themes\/bootstrap|menu-bootstrap|bootstrap\.sysauth|\/luci-static\/bootstrap/);
}
assert.match(templates[0], /id="maincontent"/);
assert.match(templates[0], /id="indicators"/);
assert.match(templates[0], /id="tabmenu"/);
assert.match(templates[0], /\/luci-static\/mywrt\/icons\/logo\.svg/);
assert.match(templates[1], /menu-mywrt/);
assert.match(templates[2], /method="post"/);
assert.match(templates[2], /name="luci_username"/);
assert.match(templates[2], /name="luci_password"/);
assert.match(templates[2], /auth_fields/);
const pkg=fs.readFileSync('packages/luci-theme-mywrt/Makefile','utf8');
assert.doesNotMatch(pkg,/\/www\/mywrt\//);
assert.match(pkg,/\/www\/mywrt-sw\.js/);
assert.equal(fs.existsSync(root+'www/luci-static/mywrt/entry.js'),false);
const manifest=JSON.parse(fs.readFileSync('frontend/public/manifest.json','utf8'));
for (const key of ['id','start_url','scope']) assert.equal(manifest[key],'/');
console.log('Single entry and native theme contract: PASS');
