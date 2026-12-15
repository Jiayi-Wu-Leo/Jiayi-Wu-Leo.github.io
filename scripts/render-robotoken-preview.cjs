// Render the conceptual RoboToken loop. Usage: node scripts/render-robotoken-preview.cjs /path/to/ffmpeg [/path/to/sharp]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const sharp = require(process.argv[3] || 'sharp');
const ffmpeg = process.argv[2] || 'ffmpeg';
const root = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'robotoken-'));
const fps = 24;
const duration = 6;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};
const cyan = '#79e5cf';
const violet = '#a6a9ff';
const orange = '#ffc786';

function render(t) {
  const reach = smooth((t - .3) / 1.05);
  const push = smooth((t - 1.65) / 1.9);
  const release = smooth((t - 3.7) / .85);
  const reset = smooth((t - 4.9) / 1.05);
  const contact = smooth((t - 1.2) / .3) * (1 - release);
  const cubeX = 284 + 92 * push * (1 - reset);
  const gripX = lerp(210, cubeX - 32, reach * (1 - release));
  const gripY = lerp(280, 358, reach * (1 - release));
  const arm = `M127 393 L148 283 L${gripX - 23} ${gripY - 53} L${gripX} ${gripY - 8}`;
  const cycle = (t % .85) / .85;
  const signal = smooth((t - 1.3) / .6) * (1 - smooth((t - 4.8) / .75));
  let floor = '';
  for (let i = 0; i < 8; i++) floor += `<path d="M${84 + i * 49} 419l58 63"/>`;
  for (let i = 0; i < 5; i++) floor += `<path d="M${81 + i * 11} ${420 + i * 13}h342"/>`;
  let tokens = '';
  const highlights = new Map([[5, violet], [6, violet], [8, cyan], [9, cyan], [10, orange], [13, cyan], [14, orange]]);
  for (let i = 0; i < 20; i++) {
    const x = 600 + (i % 5) * 49;
    const y = 251 + Math.floor(i / 5) * 47;
    const color = highlights.get(i);
    const attention = color ? signal * (.62 + .38 * Math.sin(t * 5 - i * .48) ** 2) : 0;
    const rise = attention * 6;
    tokens += `<rect x="${x}" y="${y + 4}" width="38" height="33" rx="7" fill="#0b1727"/>
      <rect x="${x}" y="${y - rise}" width="38" height="33" rx="7" fill="${color || '#8197b3'}" fill-opacity="${.14 + attention * .77}" stroke="${color || '#8197b3'}" stroke-opacity="${.24 + attention * .58}"/>`;
  }
  let flow = '';
  for (let i = 0; i < 3; i++) {
    const u = (cycle + i / 3) % 1;
    flow += `<circle cx="${464 + 101 * u}" cy="${337 + Math.sin(u * Math.PI) * (i - 1) * 15}" r="${3 + (i === 1 ? 2 : 0)}" fill="${[cyan, orange, violet][i]}" opacity="${signal * Math.sin(u * Math.PI)}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
    <defs>
      <linearGradient id="bg" x2="1" y2="1"><stop stop-color="#102637"/><stop offset="1" stop-color="#101825"/></linearGradient>
      <linearGradient id="surface" x2="0" y2="1"><stop stop-color="#243b50"/><stop offset="1" stop-color="#162b3e"/></linearGradient>
      <linearGradient id="arm" x2="0" y2="1"><stop stop-color="#e3f5ff"/><stop offset="1" stop-color="#7f9fbc"/></linearGradient>
      <clipPath id="scene"><rect x="50" y="161" width="400" height="323" rx="23"/></clipPath>
    </defs>
    <rect width="960" height="540" fill="url(#bg)"/>
    <g font-family="Helvetica, Arial, sans-serif">
      <text x="48" y="83" fill="#f3f9fc" font-size="58" font-weight="700">Robo<tspan fill="${cyan}">Token</tspan></text>
      <text x="50" y="121" fill="#b9cbd9" font-size="28">From robot interactions to visual tokens</text>
      <rect x="49" y="160" width="402" height="325" rx="24" fill="#172c3f" stroke="#456079"/>
      <rect x="551" y="160" width="360" height="325" rx="24" fill="#172c3f" stroke="#456079"/>
      <text x="75" y="206" fill="#e5f2fa" font-size="25" font-weight="700">Robot interaction</text>
      <text x="578" y="206" fill="#e5f2fa" font-size="25" font-weight="700">Visual tokens</text>
      <path d="M81 416h342l-2 61H135z" fill="url(#surface)"/>
      <g clip-path="url(#scene)" fill="none" stroke="#7397af" opacity=".22">${floor}</g>
      <ellipse cx="127" cy="413" rx="50" ry="13" fill="#0c1824"/>
      <rect x="94" y="389" width="68" height="24" rx="6" fill="#5b7996"/>
      <path d="${arm}" fill="none" stroke="#0d1824" stroke-width="25" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="${arm}" fill="none" stroke="url(#arm)" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="148" cy="283" r="10" fill="${violet}" stroke="#253c56" stroke-width="4"/>
      <circle cx="${gripX - 23}" cy="${gripY - 53}" r="9" fill="${cyan}" stroke="#253c56" stroke-width="4"/>
      <path d="M${gripX} ${gripY - 6}v21m0-21 23 5v13" stroke="#e4f5fc" stroke-width="6" stroke-linecap="round" fill="none"/>
      <path d="M${cubeX-6} 372l31-12 41 12-31 13z" fill="#b4a8ff"/>
      <path d="M${cubeX-6} 372l41 13v39l-41-13z" fill="#7e76d8"/>
      <path d="M${cubeX+35} 385l31-13v39l-31 13z" fill="#5d58a8"/>
      <path d="M280 448h117" fill="none" stroke="${cyan}" stroke-width="3" stroke-dasharray="6 6" opacity="${.2 + .6 * signal}"/>
      <circle cx="${cubeX - 6}" cy="372" r="${10 + 16 * cycle}" fill="none" stroke="${orange}" stroke-width="3" opacity="${contact * (1 - cycle)}"/>
      <circle cx="${cubeX - 6}" cy="372" r="5" fill="${orange}" opacity="${contact}"/>
      <path d="M465 337h72m-11-10 11 10-11 10" fill="none" stroke="#7999b0" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      ${flow}${tokens}
      <text x="578" y="458" fill="${cyan}" font-size="21">Geometry</text><text x="682" y="458" fill="${violet}" font-size="21">Motion</text><text x="769" y="458" fill="${orange}" font-size="21">Contact</text>
      <text x="50" y="518" fill="#a9bfd1" font-size="20">Concept illustration</text>
    </g>
  </svg>`;
}

async function main() {
  for (let frame = 0; frame < duration * fps; frame++) {
    await sharp(Buffer.from(render(frame / fps))).png().toFile(path.join(temp, `${String(frame).padStart(3, '0')}.png`));
  }
  const out = path.join(root, 'assets/videos/robotoken-concept.mp4');
  const result = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps), '-i', path.join(temp, '%03d.png'), '-c:v', 'libx264', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: 'inherit' });
  if (result.error || result.status !== 0) throw result.error || new Error(`ffmpeg exited ${result.status}`);
  await sharp(Buffer.from(render(2.7))).jpeg({ quality: 90 }).toFile(path.join(root, 'assets/images/robotoken-concept-poster.jpg'));
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => fs.rmSync(temp, { recursive: true, force: true }));
