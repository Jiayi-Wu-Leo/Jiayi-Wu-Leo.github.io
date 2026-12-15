// Preserve full research animations as lightweight H.264 previews.
// Usage: node scripts/convert-research-gifs.cjs /path/to/ffmpeg [/path/to/sharp]
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const sharp = require(process.argv[3] || 'sharp');
const root = path.resolve(__dirname, '..');
const names = ['SDU_SfM', 'SLURPP', 'udepth', 'AquaFuse3D', 'Event3DGS', 'MARVIS'];
const ffmpeg = process.argv[2] || 'ffmpeg';
function run(args) {
  const result = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
  if (result.error || result.status) throw result.error || new Error(`ffmpeg exited ${result.status}`);
}
async function main() {
  let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  let before = 0, after = 0;
  for (const name of names) {
    const input = path.join(root, `assets/images/${name}.gif`);
    const video = path.join(root, `assets/videos/${name}.mp4`);
    const poster = path.join(root, `assets/images/${name}-poster.jpg`);
    // After migration, originals remain available in the pre-conversion commit.
    const original = fs.existsSync(input) ? fs.readFileSync(input) : spawnSync('git', ['show', `8d84d82:assets/images/${name}.gif`], { cwd: root, maxBuffer: 128 * 1024 * 1024 }).stdout;
    const info = await sharp(original).metadata();
    const scale = Math.min(1, 800 / info.width);
    const width = Math.ceil(info.width * scale / 2) * 2;
    const height = Math.ceil(info.height * scale / 2) * 2;
    const temporary = path.join(os.tmpdir(), `homepage-${name}.gif`);
    fs.writeFileSync(temporary, original);
    try {
      run(['-ignore_loop', '1', '-i', temporary, '-vf', `scale=${width}:${height}:flags=lanczos,setsar=1`, '-an',
        '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video]);
    } finally { fs.unlinkSync(temporary); }
    run(['-i', video, '-frames:v', '1', '-update', '1', '-q:v', '2', poster]);
    const old = new RegExp(`<figure class="project-img">\\s*<img src="\\./assets/images/${name}\\.gif" alt="([^"]+)" loading="lazy">`);
    const tag = label => `<video class="project-preview-video" src="./assets/videos/${name}.mp4" poster="./assets/images/${name}-poster.jpg" width="${width}" height="${height}" style="aspect-ratio: ${width} / ${height};" autoplay muted loop playsinline preload="metadata" aria-label="${label}"></video>`;
    if (old.test(html)) html = html.replace(old, (_, label) => `<figure class="project-img project-video-preview">\n                  ${tag(label)}`);
    else {
      const existing = new RegExp(`<video[^>]+src="\\./assets/videos/${name}\\.mp4"[^>]+aria-label="([^"]+)"[^>]*></video>`);
      if (!existing.test(html)) throw new Error(`Expected preview not found for ${name}`);
      html = html.replace(existing, (_, label) => tag(label));
    }
    before += original.length;
    after += fs.statSync(video).size + fs.statSync(poster).size;
    console.log(JSON.stringify({ name, width, height, videoBytes: fs.statSync(video).size }));
  }
  fs.writeFileSync(path.join(root, 'index.html'), html);
  // Originals remain recoverable from Git; remove only after every conversion succeeds.
  for (const name of names) fs.rmSync(path.join(root, `assets/images/${name}.gif`), { force: true });
  console.log(JSON.stringify({ savedMB: (before-after)/1e6 }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
