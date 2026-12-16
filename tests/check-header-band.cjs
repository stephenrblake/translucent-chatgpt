const assert = require('node:assert/strict');

// Balanced combines a 50% surface with a 20% header, giving 60% opacity.
// Sample across the seam, with the results hidden so they cannot mask a gap.
module.exports = async function checkBand(page) {
  const png = await page.screenshot({
    clip: { x: 300, y: 0, width: 1, height: 64 },
    omitBackground: true,
    style: '[data-sticky] + div { visibility: hidden !important }',
  });
  const alpha = await page.evaluate(async data => {
    const img = new Image();
    img.src = data;
    await img.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(img, 0, 0);
    return [...new Set(ctx.getImageData(0, 0, 1, img.height).data.filter((_, i) => i % 4 === 3))];
  }, 'data:image/png;base64,' + png.toString('base64'));
  assert.ok(alpha.every(a => Math.abs(a - 153) <= 2), 'top edge alpha: ' + alpha);
};
