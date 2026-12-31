// The background behind everything, painted on the graphics chip.
// Revolution: a soap film, slowly flowing. Elegant: black marble with gold veins, painted once.
// Without WebGL 2, the plain backgrounds from themes.css remain.
import { calm } from './dom.js';

const NOISE = `#version 300 es
precision highp float;
uniform vec2 size;
uniform float time;
uniform float zoom;
out vec4 result;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p, int octaves) {
  float sum = 0., amp = .5;
  for (int i = 0; i < octaves; i++) { sum += amp * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; amp *= .5; }
  return sum;
}`;

// Light bouncing off both sides of a thin film cancels some colours and boosts others, depending on thickness.
const FILM = `${NOISE}
void main() {
  vec2 p = gl_FragCoord.xy / zoom;
  float t = time * .045;
  vec2 q = vec2(fbm(p * .9 + t, 3), fbm(p * .9 + vec2(5.2, 1.3) - t * .8, 3));
  vec2 r = vec2(fbm(p + 2.6 * q + vec2(1.7, 9.2) + t * .7, 3), fbm(p + 2.6 * q + vec2(8.3, 2.8) - t, 3));
  float thickness = fbm(p * .7 + 2.8 * r, 3) * 2.6 + r.x * 1.3;
  vec3 film = .5 + .5 * cos(6.2832 * (thickness * vec3(1., 1.18, 1.42) + vec3(0., .08, .2)));
  // Slopes of the film: they catch the light and give it a metallic edge.
  vec2 slope = vec2(dFdx(thickness), dFdy(thickness)) * zoom * .16;
  vec3 normal = normalize(vec3(-slope, 1.));
  float shine = pow(max(dot(normal, normalize(vec3(.5, .7, 1.))), 0.), 22.);
  float shade = 1. - .16 * smoothstep(.15, 1.1, length(slope));
  float amount = smoothstep(.54, .8, q.x * .5 + r.y * .65) * .55 + .02;
  vec3 color = mix(vec3(.985, .985, 1.), film * .5 + .58, amount) * mix(1., shade, amount);
  result = vec4(min(color + shine * .22, 1.), 1.);
}`;

const MARBLE = `${NOISE}
float vein(vec2 p, float seed, float width) {
  vec2 warp = vec2(fbm(p * .9 + seed, 4), fbm(p * .9 + seed + 7.7, 4));
  float d = abs(fbm(p * .6 + warp * 1.25 + seed * 3.1, 5) - .48);
  float body = width * (.25 + 1.5 * fbm(p * 1.7 + seed, 3));
  return smoothstep(body, body * .15, d) * smoothstep(.42, .62, fbm(p * .8 + seed * 5., 3));
}
void main() {
  vec2 p = gl_FragCoord.xy / zoom + 11.;
  p = mat2(.8, -.6, .6, .8) * p;
  float cloud = fbm(p * 1.4 + 2.2 * fbm(p * 1.1, 5), 6);
  vec3 color = mix(vec3(.018, .018, .022), vec3(.105, .1, .105), smoothstep(.35, .85, cloud));
  float gold = max(vein(p, 1.3, .02), .75 * vein(p * 1.7, 4.1, .012));
  float hair = .35 * vein(p * 2.6, 8.7, .009);
  float glint = fbm(p * 5., 4);
  vec3 metal = mix(vec3(.38, .24, .07), vec3(1., .84, .48), smoothstep(.3, .7, glint));
  metal += .5 * pow(noise(p * 90.), 14.);
  color += .05 * vec3(1., .8, .45) * vein(p, 1.3, .09);
  color = mix(color, metal, clamp(gold * .8 + hair, 0., 1.));
  result = vec4(color, 1.);
}`;

const THEMES = {
  revolution: { shader: FILM, detail: 0.65, moves: true },
  elegant: { shader: MARBLE, detail: 2, moves: false },
};
const FRAME = 1000 / 30;

let canvas = null;
let stop = () => {};

export function paintBackground(theme) {
  stop();
  canvas?.remove();
  canvas = null;
  const plan = THEMES[theme];
  if (!plan) return;

  const target = document.createElement('canvas');
  target.className = 'background';
  target.setAttribute('aria-hidden', 'true');
  const gl = target.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
  const program = gl && build(gl, plan.shader);
  if (!program) return;
  canvas = target;
  document.body.prepend(canvas);

  const place = (name) => gl.getUniformLocation(program, name);
  const [size, time, zoom] = [place('size'), place('time'), place('zoom')];
  const began = performance.now() - 40000; // start with the film already swirling
  let last = 0;
  let frame = 0;

  const draw = (now) => {
    gl.uniform1f(time, (now - began) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const fit = () => {
    const scale = plan.moves ? plan.detail : Math.min(devicePixelRatio, plan.detail);
    const width = Math.round(target.clientWidth * scale);
    const height = Math.round(target.clientHeight * scale);
    if (!width || (width === target.width && height === target.height)) return;
    target.width = width;
    target.height = height;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(size, width, height);
    gl.uniform1f(zoom, Math.min(620, Math.max(target.clientWidth, 380)) * scale * 0.8);
    draw(performance.now());
  };
  const loop = (now) => {
    frame = requestAnimationFrame(loop); // browsers pause this by themselves in hidden tabs
    if (now - last < FRAME - 4) return;
    last = now;
    draw(now);
  };

  fit();
  const watch = new ResizeObserver(fit);
  watch.observe(target);
  if (plan.moves && !calm()) frame = requestAnimationFrame(loop);
  stop = () => {
    cancelAnimationFrame(frame);
    watch.disconnect();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
}

function build(gl, fragment) {
  const program = gl.createProgram();
  const corners = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`;
  for (const [type, source] of [[gl.VERTEX_SHADER, corners], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  return program;
}
