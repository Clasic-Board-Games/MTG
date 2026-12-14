const { chromium } = require('playwright');
// usage: node shot.js file.html width height out [quality]
(async () => {
  const [file, w, h, out, q] = process.argv.slice(2);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: +w, height: +h } });
  await p.goto('file://' + file); await p.waitForTimeout(300);
  const opts = { path: out, clip: { x: 0, y: 0, width: +w, height: +h } };
  if (out.endsWith('.jpg')) { opts.type = 'jpeg'; opts.quality = +(q || 86); } else { opts.omitBackground = true; }
  await p.screenshot(opts); await b.close();
})();
