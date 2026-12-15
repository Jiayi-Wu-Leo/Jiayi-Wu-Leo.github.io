// Re-encode source photos at web quality while retaining all public URLs.
// Usage: node scripts/optimize-source-images.cjs [/path/to/sharp]
const fs = require('node:fs');
const path = require('node:path');
const sharp = require(process.argv[2] || 'sharp');
const root = path.resolve(__dirname, '..', 'real2sam2real/assets_web');
// These Display-P3 originals have previously produced black derivatives.
const keep = new Set(['00000__cam-arc46.3-d0.jpg', '99999__cam-arc74.8-d154.3.jpg']);
async function main() {
  let before = 0, after = 0, count = 0;
  for (const folder of ['source_images', 'source_images_obj']) {
    for (const name of fs.readdirSync(path.join(root, folder))) {
      if (!name.endsWith('.jpg') || keep.has(name)) continue;
      const file = path.join(root, folder, name);
      const size = fs.statSync(file).size;
      const original = sharp(file).rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true });
      const encoded = await original.clone().jpeg({ quality: 85, mozjpeg: true }).toBuffer();
      if (encoded.length >= size * 0.9) continue;
      // Catch decoding/color regressions before replacing a source image.
      const a = await original.clone().resize(64, 64, { fit: 'fill' }).removeAlpha().raw().toBuffer();
      const b = await sharp(encoded).resize(64, 64, { fit: 'fill' }).removeAlpha().raw().toBuffer();
      if (a.length !== b.length) throw new Error(`Channel mismatch: ${file}`);
      const error = a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;
      if (error > 5) {
        console.log(`Retained original due to color difference: ${folder}/${name}`);
        continue;
      }
      fs.writeFileSync(file, encoded);
      before += size; after += encoded.length; count++;
    }
  }
  console.log(JSON.stringify({ count, before, after, savedMB: (before-after)/1e6 }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
