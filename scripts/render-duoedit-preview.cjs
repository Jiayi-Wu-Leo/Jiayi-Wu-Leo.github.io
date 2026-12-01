// Render the homepage preview using the project's real inputs, annotations and output.
// Usage: node scripts/render-duoedit-preview.cjs /path/to/ffmpeg [/path/to/sharp]
// The wipe compares synchronized input/output; it is not an inference trajectory.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const sharp = require(process.argv[3] || 'sharp');
const ffmpeg = process.argv[2] || 'ffmpeg';
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'duoedit/videos/c01');
const refs = path.join(root, 'duoedit/assets/references/c01');
const annotations = JSON.parse(fs.readFileSync(path.join(root, 'duoedit/assets/overlays/c01.json')));
const video = path.join(root, 'assets/videos/duoedit-editing.mp4');
const poster = path.join(root, 'assets/images/duoedit-editing-poster.jpg');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'duoedit-preview-'));
const duration = 10.125; // Exactly two source-video loops, for a clean loop boundary.
const colors = ['#37d6d0', '#b9c2ca', '#efab67'];

function run(args) {
  const result = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'warning', '-y', ...args], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status) throw new Error(`ffmpeg exited with ${result.status}`);
}
function svg(body, width = 1280, height = 720) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><g font-family="Helvetica, Arial, sans-serif">${body}</g></svg>`);
}
async function pngImage(name) {
  const png = await sharp(path.join(refs, name)).png().toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}

async function main() {
  // Keep the actual per-frame masks, box trajectories and subject IDs.
  for (let frame = 0; frame < annotations.frames; frame++) {
    const elements = annotations.layers.map(layer => {
      const value = layer.frames[frame];
      if (!value || layer.visible === false) return '';
      const color = colors[layer.op];
      if (layer.kind === 'mask') {
        const d = value.map(points => 'M' + points.reduce((out, point, i) => out + (i % 2 ? `${point} ` : `${point},`), '') + 'Z').join(' ');
        return `<path d="${d}" fill="${color}" fill-opacity=".22" stroke="white" stroke-width="2" fill-rule="evenodd"/>`;
      }
      if (layer.kind === 'box') {
        const [x, y, right, bottom] = value;
        return `<rect x="${x}" y="${y}" width="${right-x}" height="${bottom-y}" fill="none" stroke="${color}" stroke-width="4" stroke-dasharray="12 7"/>`;
      }
      if (layer.kind === 'badge') {
        return `<g transform="translate(${value[0]},${value[1]})"><circle r="17" fill="${color}" stroke="white" stroke-width="2"/><text y="7" text-anchor="middle" font-size="21" font-weight="700" fill="#142b32">${layer.op+1}</text></g>`;
      }
      return '';
    }).join('');
    await sharp(svg(elements, annotations.w, annotations.h)).png().toFile(path.join(work, `overlay-${String(frame).padStart(3, '0')}.png`));
  }

  const cards = [
    ['INSERT', 'Herb plant', 'ref_1.webp'],
    ['REMOVE', 'Knife', 'rm_2.webp'],
    ['REPLACE TRAY', 'Red dish', 'ref_3.webp'],
  ];
  let panel = '<text x="24" y="72" fill="#243b45" font-size="44" font-weight="600">Source + edit instructions</text>';
  panel += '<text x="24" y="114" fill="#687c84" font-size="27">Three edits. One inference.</text>';
  for (let i = 0; i < cards.length; i++) {
    const y = 146 + i * 174;
    const [verb, label, file] = cards[i];
    panel += `<rect x="950" y="${y}" width="306" height="158" rx="20" fill="#ffffff"/>
      <image href="${await pngImage(file)}" x="965" y="${y+34}" width="100" height="100" preserveAspectRatio="xMidYMid meet"/>
      <circle cx="976" cy="${y+23}" r="15" fill="${colors[i]}"/>
      <text x="976" y="${y+29}" text-anchor="middle" font-size="19" font-weight="700" fill="#243b45">${i+1}</text>
      <text x="1080" y="${y+61}" fill="#687c84" font-size="19" font-weight="600">${verb}</text>
      <text x="1080" y="${y+99}" fill="#243b45" font-size="27" font-weight="500">${label}</text>`;
  }
  await sharp(svg(panel)).png().toFile(path.join(work, 'panel.png'));
  await sharp(svg('<rect x="24" y="24" width="270" height="58" rx="16" fill="#162b32" fill-opacity=".7"/><text x="44" y="64" fill="white" font-size="34" font-weight="500">DuoEdit result</text>')).png().toFile(path.join(work, 'result.png'));

  const ease = x => `((${x})*(${x})*(3-2*(${x})))`;
  const progress = `if(lt(t,3.25),0,if(lt(t,4.5),${ease('(t-3.25)/1.25')},if(lt(t,8.8),1,1-${ease('(t-8.8)/1.325')})))`;
  const reveal = progress.replace(/\bt\b/g, 'T');
  const filters = [
    '[0:v]fps=16,setpts=PTS-STARTPTS,setsar=1[source]',
    '[2:v]format=rgba,fade=t=in:st=0.35:d=0.25:alpha=1[annotations]',
    '[source][annotations]overlay=0:0,scale=1280:720:flags=lanczos[before]',
    '[1:v]fps=16,setpts=PTS-STARTPTS,scale=1280:720:flags=lanczos,setsar=1[after]',
    `[before][after]blend=all_expr='if(lt(X,W*(${reveal})),B,A)'[comparison]`,
    `[comparison]scale=w='trunc((900+380*(${progress}))/2)*2':h='trunc(ow*9/16/2)*2':eval=frame:flags=lanczos,setsar=1[window]`,
    '[3:v]format=rgba,split=2[panel-a][panel-b]',
    '[panel-a]fade=t=out:st=3.05:d=0.6:alpha=1[intro]',
    '[panel-b]fade=t=in:st=9:d=1.125:alpha=1[return]',
    '[5:v][intro]overlay=0:0[base-a]',
    '[base-a][return]overlay=0:0[base]',
    `[base][window]overlay=x='24*(1-(${progress}))':y='170*(1-(${progress}))'[expanded]`,
    "[4:v]format=rgba,fade=t=in:st=4.45:d=0.3:alpha=1,fade=t=out:st=8.5:d=0.3:alpha=1[label]",
    '[expanded][label]overlay=0:0,format=yuv420p[out]',
  ].join(';');
  run([
    '-stream_loop', '-1', '-i', path.join(source, 'input.mp4'),
    '-stream_loop', '-1', '-i', path.join(source, 'ours.mp4'),
    '-stream_loop', '-1', '-framerate', '16', '-i', path.join(work, 'overlay-%03d.png'),
    '-loop', '1', '-framerate', '16', '-i', path.join(work, 'panel.png'),
    '-loop', '1', '-framerate', '16', '-i', path.join(work, 'result.png'),
    '-f', 'lavfi', '-i', `color=c=0xf1f5f6:s=1280x720:r=16:d=${duration}`,
    '-filter_complex', filters, '-map', '[out]', '-t', String(duration), '-an',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-profile:v', 'main', '-level:v', '3.1',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video,
  ]);
  run(['-ss', '1', '-i', video, '-frames:v', '1', '-update', '1', '-q:v', '2', poster]);
  console.log(JSON.stringify({ video, poster, bytes: fs.statSync(video).size }));
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => fs.rmSync(work, { recursive: true, force: true }));
