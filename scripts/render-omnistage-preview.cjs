// Usage: node scripts/render-omnistage-preview.cjs /path/to/ffmpeg [/path/to/sharp]
// Compare synchronized coarse geometry and generated video, with appearance refs.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const sharp = require(process.argv[3] || 'sharp');
const ffmpeg = process.argv[2] || 'ffmpeg';
const root = path.resolve(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'omnistage-preview-'));
const video = path.join(root, 'assets/videos/omnistage-directing.mp4');
const poster = path.join(root, 'assets/images/omnistage-directing-poster.jpg');
const duration = 10.125;
function run(args) {
  const result = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status) throw new Error(`ffmpeg exited with ${result.status}`);
}
function svg(body) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><g font-family="Helvetica, Arial, sans-serif">${body}</g></svg>`);
}
async function main() {
  let panel = '<text x="24" y="70" fill="#283b4e" font-size="44" font-weight="600">Cast in 2D, direct in 3D.</text><text x="24" y="115" fill="#697b8d" font-size="29">3D scene + camera control</text><text x="948" y="115" fill="#697b8d" font-size="26">Appearance refs</text>';
  const rects = [[948,144,145,258],[1105,144,145,258],[948,438,136,136],[1100,438,156,136]];
  for (let i = 0; i < rects.length; i++) {
    const [x,y,w,h] = rects[i];
    const data = fs.readFileSync(path.join(root, `omnistage/r/049/${i}.jpg`)).toString('base64');
    panel += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="#fff"/><image href="data:image/jpeg;base64,${data}" x="${x+5}" y="${y+5}" width="${w-10}" height="${h-10}" preserveAspectRatio="xMidYMid meet"/>`;
  }
  panel += '<text x="948" y="425" fill="#697b8d" font-size="23">Character</text><text x="948" y="602" fill="#697b8d" font-size="23">Object</text><text x="1100" y="602" fill="#697b8d" font-size="23">Background</text>';
  await sharp(svg(panel)).png().toFile(path.join(work, 'panel.png'));
  await sharp(svg('<rect x="24" y="24" width="330" height="58" rx="16" fill="#192d43" fill-opacity=".72"/><text x="44" y="64" fill="white" font-size="34" font-weight="500">OmniStage result</text>')).png().toFile(path.join(work, 'label.png'));
  const ease = x => `((${x})*(${x})*(3-2*(${x})))`;
  const progress = `if(lt(t,3.25),0,if(lt(t,4.5),${ease('(t-3.25)/1.25')},if(lt(t,8.8),1,1-${ease('(t-8.8)/1.325')})))`;
  const reveal = progress.replace(/\bt\b/g, 'T');
  const filters = [
    '[0:v]fps=16,setpts=PTS-STARTPTS,scale=1280:720:flags=lanczos,setsar=1[geometry]',
    '[1:v]fps=16,setpts=PTS-STARTPTS,scale=1280:720:flags=lanczos,setsar=1[result]',
    `[geometry][result]blend=all_expr='if(lt(X,W*(${reveal})),B,A)'[comparison]`,
    `[comparison]scale=w='trunc((900+380*(${progress}))/2)*2':h='trunc(ow*9/16/2)*2':eval=frame:flags=lanczos,setsar=1[window]`,
    '[2:v]format=rgba,split=2[panel-a][panel-b]',
    '[panel-a]fade=t=out:st=3.05:d=0.6:alpha=1[intro]',
    '[panel-b]fade=t=in:st=9:d=1.125:alpha=1[return]',
    '[4:v][intro]overlay=0:0[base-a]',
    '[base-a][return]overlay=0:0[base]',
    `[base][window]overlay=x='24*(1-(${progress}))':y='170*(1-(${progress}))'[expanded]`,
    '[3:v]format=rgba,fade=t=in:st=4.45:d=0.3:alpha=1,fade=t=out:st=8.5:d=0.3:alpha=1[label]',
    '[expanded][label]overlay=0:0,format=yuv420p[out]',
  ].join(';');
  run([
    '-stream_loop', '-1', '-i', path.join(root, 'omnistage/v/049/normal.mp4'),
    '-stream_loop', '-1', '-i', path.join(root, 'omnistage/v/049/ours.mp4'),
    '-loop', '1', '-framerate', '16', '-i', path.join(work, 'panel.png'),
    '-loop', '1', '-framerate', '16', '-i', path.join(work, 'label.png'),
    '-f', 'lavfi', '-i', `color=c=0xf2f5f9:s=1280x720:r=16:d=${duration}`,
    '-filter_complex', filters, '-map', '[out]', '-t', String(duration), '-an',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-profile:v', 'main', '-level:v', '3.1',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video,
  ]);
  run(['-ss', '1', '-i', video, '-frames:v', '1', '-update', '1', '-q:v', '2', poster]);
  console.log(JSON.stringify({ video, poster, bytes: fs.statSync(video).size }));
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => fs.rmSync(work, { recursive: true, force: true }));
