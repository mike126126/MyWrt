const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'mywrt-root-'));
try {
  const shell = path.join(dir,'shell.html');
  fs.writeFileSync(shell,'<!doctype html><div id="app"></div>');
  const run = (theme,method,uri,file=shell) => execFileSync('sh',[
    'packages/luci-theme-mywrt/integration/root-response.sh',theme,file,method,uri
  ],{encoding:'utf8'});
  const active='/luci-static/mywrt';
  for (const uri of ['/','/?utm_source=test']) {
    const res=run(active,'GET',uri);
    assert.match(res,/^Status: 200 OK/);
    assert.match(res,/X-MyWrt-Shell: 1/);
    assert.match(res,/<div id="app"><\/div>/);
    assert.doesNotMatch(res,/Location: \/mywrt\//);
  }
  assert.doesNotMatch(run(active,'HEAD','/'),/<div id="app">/);
  assert.match(run('/luci-static/maofan','GET','/'),/Location: \/index.html/);
  assert.match(run(active,'GET','/',path.join(dir,'missing')),/Location: \/index.html/);
  for (const uri of ['/ubus','/cgi-bin/luci','/mywrt/']) assert.match(run(active,'GET',uri),/^Status: 404/);
  assert.match(run(active,'POST','/'),/^Status: 405/);
  console.log('Root-response contract: PASS (isolated; not router integration)');
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
