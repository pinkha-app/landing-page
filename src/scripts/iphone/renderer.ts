// The loop, ported from ontbible.com (device_gl.rs). The phone turns slowly,
// follows the pointer a little and can be spun by hand. Under "reduce motion"
// it rests and moves only when dragged. Nothing is drawn out of sight.

import { iphone, STRIDE } from "./scene";
import { FRAGMENT, VERTEX } from "./shaders";

type Matrix = number[];

/** Below this, in radians, a turn left over from a drag no longer shows. */
const AT_REST = 1e-3;
const REST_YAW = -0.3;
const REST_PITCH = 0.04;

const mul = (a: Matrix, b: Matrix): Matrix =>
  Array.from({ length: 16 }, (_, i) => {
    const col = Math.floor(i / 4);
    const row = i % 4;
    return [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + row] * b[col * 4 + k], 0);
  });
const translate = (x: number, y: number, z: number): Matrix =>
  [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const rotateX = (a: number): Matrix =>
  [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1];
const rotateY = (a: number): Matrix =>
  [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1];
const perspective = (fovy: number, aspect: number, near: number, far: number): Matrix => {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
};
const linear = (hex: number) =>
  [16, 8, 0].map((shift) => (((hex >> shift) & 0xff) / 255) ** 2.2) as [number, number, number];

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/**
 * Draws an iPhone showing `screenUrl` on `canvas`. `onLive` fires once the
 * first frame with its screen is on the page. Returns the teardown, or null
 * without WebGL2: the flat picture then simply stays.
 */
export function mountPhone(canvas: HTMLCanvasElement, screenUrl: string, onLive: () => void) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true });
  const program = gl && compile(gl);
  if (!gl || !program) return null;

  const model = iphone();
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, model.vertices, gl.STATIC_DRAW);
  [3, 3, 2, 1].reduce((offset, size, location) => {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, STRIDE * 4, offset * 4);
    return offset + size;
  }, 0);

  const abort = new AbortController();
  const { signal } = abort;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const started = performance.now();
  const motion = { spin: 0, speed: 0, tilt: 0, dragging: false, x: 0, y: 0, lastDrag: 0, pointer: [0, 0] };
  let pending = 0;
  let loaded = false;
  let live = false;

  // The capture, in sRGB so the shader reads it linear, mipmapped so it stays
  // sharp at a slant.
  const texture = gl.createTexture();
  const picture = new Image();
  picture.onload = () => {
    if (signal.aborted) return;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const anisotropic = gl.getExtension("EXT_texture_filter_anisotropic");
    if (anisotropic) gl.texParameterf(gl.TEXTURE_2D, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    loaded = true;
    wake();
  };
  picture.src = screenUrl;

  const at = (name: string) => gl.getUniformLocation(program, name);
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.uniform3fv(at("uFrame"), linear(0xbfa68e));
  gl.uniform2f(at("uFrameFinish"), 0.3, 1);
  gl.uniform3fv(at("uBack"), linear(0xc7b19b));
  gl.uniform2f(at("uBackFinish"), 0.55, 0);
  gl.uniform2fv(at("uScreenSize"), model.screen);
  gl.uniform3fv(at("uIsland"), model.island);
  gl.uniform1i(at("uScreen"), 0);
  const uniforms = { viewProj: at("uViewProj"), model: at("uModel"), eye: at("uEye"), loaded: at("uLoaded") };

  /** Draws a frame if the phone is on screen; says whether it drew. */
  function draw(now: number) {
    const rect = canvas.getBoundingClientRect();
    if (rect.bottom < -40 || rect.top > innerHeight + 40 || rect.width < 1) return false;
    const ratio = Math.min(devicePixelRatio, 2);
    const w = Math.round(rect.width * ratio);
    const h = Math.round(rect.height * ratio);
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });

    // How far the section has come in: 0 entering at the bottom, 1 well in.
    const arrival = still ? 1 : Math.min(Math.max((innerHeight - rect.top) / (innerHeight * 0.75), 0), 1);
    const eased = 1 - (1 - arrival) ** 3;

    const dt = 1 / 60;
    if (!motion.dragging) {
      motion.spin += motion.speed * dt;
      motion.speed *= Math.exp(-3 * dt);
      // A while after the hand lets go, the phone comes back.
      if (now - motion.lastDrag > 1400) {
        const tau = Math.PI * 2;
        const wrapped = ((((motion.spin + Math.PI) % tau) + tau) % tau) - Math.PI;
        motion.spin = wrapped * (1 - 2.2 * dt);
        motion.tilt *= 1 - 2.2 * dt;
      }
      if ([motion.spin, motion.speed, motion.tilt].every((v) => Math.abs(v) <= AT_REST)) {
        motion.spin = motion.speed = motion.tilt = 0;
      }
    }

    const t = (now - started) / 1000;
    const [px, py] = still ? [0, 0] : motion.pointer;
    const sway = still ? 0 : Math.sin(t * 0.45) * 0.07;
    const yaw = REST_YAW - 0.5 * (1 - eased) + sway + px * 0.16 + motion.spin;
    const pitch = REST_PITCH + py * 0.08 + motion.tilt + Math.cos(t * 0.3) * (still ? 0 : 0.02);

    // Narrow, as a product photograph is.
    const fovy = (20 * Math.PI) / 180;
    const aspect = w / h;
    const halfMin = Math.min(Math.tan(fovy / 2), Math.tan(fovy / 2) * aspect);
    const distance = (model.radius * 0.6) / halfMin;
    const projection = perspective(fovy, aspect, Math.max(distance - model.radius * 1.5, 1), distance + model.radius * 1.5);
    const [cx, cy, cz] = model.centre;

    gl!.viewport(0, 0, w, h);
    gl!.clearColor(0, 0, 0, 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.DEPTH_BUFFER_BIT);
    gl!.uniformMatrix4fv(uniforms.viewProj, false, mul(projection, translate(0, 0, -distance)));
    gl!.uniform3f(uniforms.eye, 0, 0, distance);
    gl!.uniformMatrix4fv(uniforms.model, false, mul(rotateX(pitch), mul(rotateY(yaw), translate(-cx, -cy, -cz))));
    gl!.uniform1f(uniforms.loaded, loaded ? 1 : 0);
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    gl!.drawArrays(gl!.TRIANGLES, 0, model.vertices.length / STRIDE);
    return true;
  }

  function tick(now: number) {
    pending = 0;
    // Out of sight, the loop ends here: the observers wake it.
    if (!draw(now)) return;
    if (loaded && !live) {
      live = true;
      onLive();
    }
    const resting = !motion.dragging && !motion.spin && !motion.speed && !motion.tilt;
    if (!still || !loaded || !resting) wake();
  }

  function wake() {
    if (!pending && !signal.aborted) pending = requestAnimationFrame(tick);
  }

  canvas.addEventListener("pointerdown", (e) => {
    Object.assign(motion, { dragging: true, x: e.clientX, y: e.clientY, speed: 0 });
    canvas.setPointerCapture(e.pointerId);
    wake();
  }, { signal });
  for (const type of ["pointerup", "pointercancel"]) {
    canvas.addEventListener(type, () => (motion.dragging = false), { signal });
  }
  addEventListener("pointermove", (e) => {
    motion.pointer = [(e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1];
    if (!motion.dragging) return;
    const dx = e.clientX - motion.x;
    motion.spin += dx * 0.012;
    motion.speed = dx * 0.012 * 60;
    motion.tilt = Math.min(Math.max(motion.tilt + (e.clientY - motion.y) * 0.006, -0.45), 0.45);
    Object.assign(motion, { x: e.clientX, y: e.clientY, lastDrag: performance.now() });
  }, { signal, passive: true });

  const sight = new IntersectionObserver(wake, { rootMargin: "40px" });
  const size = new ResizeObserver(wake);
  sight.observe(canvas);
  size.observe(canvas);
  wake();

  return () => {
    abort.abort();
    cancelAnimationFrame(pending);
    sight.disconnect();
    size.disconnect();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}
