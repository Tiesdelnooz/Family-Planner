// Little pieces of paper over the page, for a to-do that is done.
const COLOURS = ['#1d4ed8', '#60a5fa', '#ff9dbb', '#ffb14a', '#5fd08a', '#b79cf2'];
const any = (from, to) => from + Math.random() * (to - from);
let sheet = null, pen = null, bits = [], before = 0;

// A small burst around one point.
export function burst(x, y) {
  fly(Array.from({ length: 18 }, (_, i) => {
    const way = (i + any(-.3, .3)) / 18 * Math.PI * 2, speed = any(170, 340);
    return { x, y, vx: Math.cos(way) * speed, vy: Math.sin(way) * speed - 50, drag: 3.2, fall: 260, size: any(5, 8), round: i % 2 === 1, turn: any(0, 6), spin: any(-8, 8), flip: 0, colour: COLOURS[i % 6], wait: .07, age: 0, life: any(.6, .85) };
  }));
}
// Two throws from the lower corners of a box, meeting over its middle.
export function confetti({ left, right, bottom, height }) {
  const lift = height / 460;
  fly(Array.from({ length: 90 }, (_, i) => {
    const fromLeft = i % 2 === 1, way = any(.95, 1.5), speed = any(520, 1250) * lift;
    return { x: fromLeft ? left + 12 : right - 12, y: bottom - 10, vx: Math.cos(way) * speed * (fromLeft ? 1 : -1), vy: -Math.sin(way) * speed, drag: 1.9, fall: 620, size: any(7, 11), round: i % 5 === 0, turn: any(0, 6), spin: any(-7, 7), flip: any(6, 13), colour: COLOURS[i % 6], wait: .15 + any(0, .12), age: 0, life: any(1.7, 2.5) };
  }));
}

function fly(more) {
  bits.push(...more);
  if (sheet) return;
  sheet = document.createElement('canvas');
  sheet.className = 'confetti';
  sheet.setAttribute('aria-hidden', 'true');
  const sharp = Math.min(devicePixelRatio || 1, 2);
  sheet.width = innerWidth * sharp;
  sheet.height = innerHeight * sharp;
  pen = sheet.getContext('2d');
  pen.scale(sharp, sharp);
  document.body.append(sheet);
  before = performance.now();
  requestAnimationFrame(draw);
}
function draw(now) {
  const step = Math.max(0, Math.min((now - before) / 1000, .04));
  before = now;
  bits = bits.filter((b) => b.age < b.life);
  if (!bits.length) { sheet.remove(); sheet = pen = null; return; }
  pen.clearRect(0, 0, sheet.width, sheet.height);
  for (const b of bits) {
    if ((b.wait -= step) > 0) continue;
    b.age += step;
    b.vx -= b.vx * b.drag * step;
    b.vy += (b.fall - b.vy * b.drag) * step;
    b.x += b.vx * step;
    b.y += b.vy * step;
    b.turn += b.spin * step;
    const left = Math.max(0, 1 - b.age / b.life), size = b.flip ? b.size : b.size * (.35 + .65 * left);
    pen.save();
    pen.globalAlpha = Math.min(1, left * 3.5);
    pen.translate(b.x, b.y);
    pen.rotate(b.turn);
    pen.scale(1, b.flip ? Math.cos(b.age * b.flip) : 1);
    pen.fillStyle = b.colour;
    pen.beginPath();
    if (b.round) pen.arc(0, 0, size / 2, 0, 7); else pen.rect(-size / 2, -size / 3, size, size / 1.5);
    pen.fill();
    pen.restore();
  }
  requestAnimationFrame(draw);
}
