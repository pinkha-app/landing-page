// The iPhone as a mesh, ported from ontbible.com
// (ONTBibleWebapp, src/interface/design/device_scene.rs).
// Pure geometry in millimetres, from Apple's published iPhone 16 Pro
// dimensions. No maker's mark is drawn.

/** Floats per vertex: position 3, normal 3, texture coordinate 2, finish 1. */
export const STRIDE = 9;

/** What a surface is made of; the codes are read by the fragment shader. */
export const enum Finish {
  Frame = 0,
  Back = 1,
  Glass = 2,
  Screen = 3,
  Lens = 4,
}

type Vec2 = [number, number];
type Vec3 = [number, number, number];
type Vertex = [Vec3, Vec3, Vec2];

interface Slab {
  hw: number;
  hh: number;
  r: number;
  /** Superellipse exponent: 2 is a circle, ~2.7 is Apple's continuous corner. */
  n: number;
  z0: number;
  z1: number;
  edge: number;
  /** Points per corner, ends included. */
  seg: number;
  /** Steps per quarter of the rounded rim. */
  steps: number;
  side: Finish;
  front?: Finish;
  back?: Finish;
}

/** The rim of a rounded rectangle, counter-clockwise seen from +z, with normals. */
function outline(hw: number, hh: number, r: number, n: number, seg: number) {
  const radius = Math.max(Math.min(r, hw, hh), 0.01);
  const corners = [
    [hw - radius, hh - radius, 0],
    [-(hw - radius), hh - radius, Math.PI / 2],
    [-(hw - radius), -(hh - radius), Math.PI],
    [hw - radius, -(hh - radius), Math.PI * 1.5],
  ];
  const signedPow = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
  const out: { p: Vec2; n: Vec2 }[] = [];
  for (const [cx, cy, start] of corners) {
    for (let k = 0; k <= seg; k++) {
      const a = start + (Math.PI / 2) * (k / seg);
      const x = signedPow(Math.cos(a), 2 / n);
      const y = signedPow(Math.sin(a), 2 / n);
      const nx = signedPow(x, n - 1);
      const ny = signedPow(y, n - 1);
      const l = Math.max(Math.hypot(nx, ny), 1e-6);
      out.push({ p: [cx + radius * x, cy + radius * y], n: [nx / l, ny / l] });
    }
  }
  return out;
}

class Mesh {
  data: number[] = [];

  private triangle(finish: Finish, offset: Vec3, ...vertices: Vertex[]) {
    for (const [p, n, uv] of vertices) {
      const l = Math.max(Math.hypot(...n), 1e-9);
      this.data.push(
        p[0] + offset[0], p[1] + offset[1], p[2] + offset[2],
        n[0] / l, n[1] / l, n[2] / l,
        uv[0], uv[1],
        finish,
      );
    }
  }

  /** A rounded rectangle extruded along z, its rim rounded front and back. */
  slab(s: Slab, offset: Vec3 = [0, 0, 0]) {
    const rim = outline(s.hw, s.hh, s.r, s.n, s.seg);
    const e = Math.max(Math.min(s.edge, (s.z1 - s.z0) / 2), 0);
    // The profile, back to front: [inset, z, radial normal, z normal].
    const rings: [number, number, number, number][] = [];
    for (const [from, base] of [[-Math.PI / 2, s.z0 + e], [0, s.z1 - e]]) {
      for (let k = 0; k <= s.steps; k++) {
        const phi = from + (Math.PI / 2) * (k / s.steps);
        rings.push([e * (1 - Math.cos(phi)), base + e * Math.sin(phi), Math.cos(phi), Math.sin(phi)]);
      }
    }

    const count = rim.length;
    const at = (i: number, j: number): Vertex => {
      const { p, n } = rim[i % count];
      const [inset, z, radial, up] = rings[j];
      return [
        [p[0] - n[0] * inset, p[1] - n[1] * inset, z],
        [n[0] * radial, n[1] * radial, up],
        [i / count, j / (rings.length - 1)],
      ];
    };
    for (let j = 0; j < rings.length - 1; j++) {
      for (let i = 0; i < count; i++) {
        const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        this.triangle(s.side, offset, a, b, c);
        this.triangle(s.side, offset, a, c, d);
      }
    }

    const cap = (j: number, z: number, nz: number): Vertex[] =>
      rim.map(({ p, n }) => {
        const x = p[0] - n[0] * rings[j][0];
        const y = p[1] - n[1] * rings[j][0];
        return [[x, y, z], [0, 0, nz], [(x + s.hw) / (2 * s.hw), (s.hh - y) / (2 * s.hh)]];
      });
    if (s.front !== undefined) {
      const ring = cap(rings.length - 1, s.z1, 1);
      const centre: Vertex = [[0, 0, s.z1], [0, 0, 1], [0.5, 0.5]];
      ring.forEach((v, i) => this.triangle(s.front!, offset, centre, v, ring[(i + 1) % count]));
    }
    if (s.back !== undefined) {
      const ring = cap(0, s.z0, -1);
      const centre: Vertex = [[0, 0, s.z0], [0, 0, -1], [0.5, 0.5]];
      ring.forEach((v, i) => this.triangle(s.back!, offset, centre, ring[(i + 1) % count], v));
    }
  }

  /** A flat rounded rectangle facing +z, textured the way an image is stored. */
  plate([hw, hh]: Vec2, r: number, n: number, z: number, finish: Finish) {
    const rim = outline(hw, hh, r, n, 10);
    const point = ([x, y]: Vec2): Vertex => [
      [x, y, z],
      [0, 0, 1],
      [(x + hw) / (2 * hw), (hh - y) / (2 * hh)],
    ];
    rim.forEach(({ p }, i) =>
      this.triangle(finish, [0, 0, 0], point([0, 0]), point(p), point(rim[(i + 1) % rim.length].p)));
  }

  /** A small rounded block: a button. */
  bar(centre: Vec3, [hx, hy, hz]: Vec3, r: number, finish: Finish) {
    this.slab({
      hw: hx, hh: hy, r: Math.min(r, hx, hy), n: 2, z0: -hz, z1: hz,
      edge: Math.min(hz, r) * 0.8, seg: 3, steps: 2,
      side: finish, front: finish, back: finish,
    }, centre);
  }

  /** A round boss facing -z, set on the back: a lens and its ring. */
  lens([x, y]: Vec2, radius: number, face: number, depth: number) {
    this.slab({
      hw: radius, hh: radius, r: radius, n: 2, z0: face - depth, z1: face + 0.05,
      edge: Math.min(depth, 0.5), seg: 6, steps: 2,
      side: Finish.Frame, back: Finish.Lens,
    }, [x, y, 0]);
  }
}

/** iPhone 16 Pro: 71.5 × 149.6 × 8.25 mm, a 6.3-inch display, desert titanium. */
export function iphone() {
  const [width, height, thickness] = [71.5, 149.6, 8.25];
  const hz = thickness / 2;
  const screen: Vec2 = [64.6, 140.5];
  const mesh = new Mesh();

  mesh.slab({
    hw: width / 2, hh: height / 2, r: 14.5, n: 2.7, z0: -hz, z1: hz,
    edge: 1, seg: 12, steps: 4,
    side: Finish.Frame, front: Finish.Glass, back: Finish.Back,
  });
  mesh.plate([screen[0] / 2, screen[1] / 2], 10.6, 2.7, hz + 0.02, Finish.Screen);

  // Left: the action button, then volume up and down.
  for (const [y, length] of [[44, 7.5], [28.5, 13], [13, 13]]) {
    mesh.bar([-width / 2 - 0.3, y, 0], [0.6, length / 2, 1.35], 0.6, Finish.Frame);
  }
  // Right: the side button, then the camera control under its sapphire.
  mesh.bar([width / 2 + 0.3, 30, 0], [0.6, 9.5, 1.35], 0.6, Finish.Frame);
  mesh.bar([width / 2 + 0.1, -20, 0], [0.45, 6.5, 1.45], 0.45, Finish.Glass);

  // The camera plateau, top-left seen from the back.
  const [cx, cy] = [width / 2 - 3.4 - 19, height / 2 - 3.4 - 19];
  mesh.slab({
    hw: 19, hh: 19, r: 8.6, n: 4, z0: -1.3, z1: 0.05,
    edge: 1.3 * 0.55, seg: 10, steps: 3,
    side: Finish.Back, back: Finish.Back,
  }, [cx, cy, -hz]);
  for (const [dx, dy] of [[8.4, 8.4], [8.4, -8.4], [-8.7, 0]]) {
    mesh.lens([cx + dx, cy + dy], 6.7, -hz - 1.3, 1.5);
  }

  const bounds = [0, 1, 2].map((axis) => {
    let low = Infinity;
    let high = -Infinity;
    for (let i = axis; i < mesh.data.length; i += STRIDE) {
      low = Math.min(low, mesh.data[i]);
      high = Math.max(high, mesh.data[i]);
    }
    return [low, high];
  });

  return {
    vertices: new Float32Array(mesh.data),
    /** What the device turns about, and the radius the camera frames. */
    centre: bounds.map(([low, high]) => (low + high) / 2) as Vec3,
    radius: Math.hypot(...bounds.map(([low, high]) => (high - low) / 2)),
    screen,
    // The Dynamic Island: 126 × 37.33 pt at 11 pt from the top, on 402 pt.
    island: [126, 37.33, 11].map((pt) => (screen[0] * pt) / 402) as Vec3,
  };
}
