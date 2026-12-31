// Ported from ontbible.com (ONTBibleWebapp, src/interface/design/device_gl.rs):
// GGX for a warm key light, a procedural studio for reflections. The screen
// emits its own light, then the glass over it catches the room.

export const VERTEX = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in float aFinish;
uniform mat4 uModel;
uniform mat4 uViewProj;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUv;
flat out int vFinish;
void main() {
    vec4 world = uModel * vec4(aPos, 1.0);
    vWorld = world.xyz;
    vNormal = mat3(uModel) * aNormal;
    vUv = aUv;
    vFinish = int(aFinish + 0.5);
    gl_Position = uViewProj * world;
}
`;

export const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUv;
flat in int vFinish;
uniform vec3 uEye;
uniform vec3 uFrame;
uniform vec2 uFrameFinish;
uniform vec3 uBack;
uniform vec2 uBackFinish;
uniform sampler2D uScreen;
uniform float uLoaded;
uniform vec2 uScreenSize;
uniform vec3 uIsland;
out vec4 outColor;

const vec3 KEY_DIR = vec3(-0.52, 0.70, 0.49);
const vec3 KEY_COLOR = vec3(1.0, 0.87, 0.70);

// The studio the device stands in: an aubergine room, a warm softbox up
// and to the left, a cool strip to the right, a warm bounce from below.
float lobe(vec3 r, vec3 d, float size, float rough) {
    float w = size + rough * rough * 0.9;
    return smoothstep(1.0 - w, 1.0 - w * 0.3, dot(r, normalize(d))) * (size / w);
}
vec3 env(vec3 r, float rough) {
    // The walls stay close to neutral: metal shows the room it reflects, and
    // an aubergine room would turn silver aubergine.
    vec3 c = mix(vec3(0.035, 0.028, 0.031), vec3(0.26, 0.24, 0.24), smoothstep(-0.35, 0.85, r.y));
    c += vec3(1.0, 0.90, 0.76) * lobe(r, vec3(-0.45, 0.75, 0.55), 0.16, rough) * 3.2;
    c += vec3(0.86, 0.84, 0.90) * lobe(r, vec3(0.90, 0.30, 0.30), 0.12, rough) * 2.2;
    // A wide, dim panel behind the viewer: the band of a phone turned towards
    // us catches it instead of falling into the dark.
    c += vec3(0.60, 0.52, 0.48) * lobe(r, vec3(0.25, 0.1, 1.0), 0.5, rough) * 0.45;
    c += vec3(0.42, 0.30, 0.22) * lobe(r, vec3(0.0, -0.35, 1.0), 0.35, rough) * 0.5;
    return c;
}

vec3 shade(vec3 base, float rough, float metal, vec3 n, vec3 v) {
    rough = clamp(rough, 0.04, 1.0);
    vec3 f0 = mix(vec3(0.04), base, metal);
    float nv = max(dot(n, v), 1e-3);
    vec3 r = reflect(-v, n);
    vec3 fe = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
    vec3 ambient = mix(vec3(0.030, 0.014, 0.020), vec3(0.15, 0.11, 0.10), n.y * 0.5 + 0.5);
    vec3 color = base * (1.0 - metal) * ambient + env(r, rough) * fe;

    vec3 l = normalize(KEY_DIR);
    vec3 h = normalize(l + v);
    float nl = max(dot(n, l), 0.0);
    float nh = max(dot(n, h), 0.0);
    float a2 = pow(rough, 4.0);
    float d = nh * nh * (a2 - 1.0) + 1.0;
    float ndf = a2 / (3.14159 * d * d);
    float k = (rough + 1.0) * (rough + 1.0) / 8.0;
    float g = nl / (nl * (1.0 - k) + k) * nv / (nv * (1.0 - k) + k);
    vec3 fh = f0 + (1.0 - f0) * pow(1.0 - max(dot(h, v), 0.0), 5.0);
    vec3 spec = ndf * g * fh / (4.0 * nv * max(nl, 1e-3) + 1e-4);
    vec3 diffuse = (1.0 - fh) * (1.0 - metal) * base / 3.14159;
    return color + (diffuse + spec) * nl * KEY_COLOR * 2.4;
}

vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 encode(vec3 c) { return pow(c, vec3(1.0 / 2.2)); }

float box(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// The Dynamic Island, in mm: width, height, distance from the top.
float island(vec2 mm) {
    float top = -uScreenSize.y * 0.5;
    float d = box(mm - vec2(0.0, top + uIsland.z + uIsland.y * 0.5), uIsland.xy * 0.5, uIsland.y * 0.5);
    float w = fwidth(d);
    return 1.0 - smoothstep(-w, w, d);
}

void main() {
    vec3 n = normalize(vNormal);
    if (!gl_FrontFacing) n = -n;
    vec3 v = normalize(uEye - vWorld);

    if (vFinish == 3) {
        vec2 mm = (vUv - 0.5) * uScreenSize;
        vec3 picture = uLoaded > 0.5 ? texture(uScreen, vUv).rgb : vec3(0.012, 0.006, 0.008);
        picture = mix(picture * 0.94, vec3(0.0), island(mm));
        float nv = max(dot(n, v), 0.0);
        float f = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
        vec3 glass = aces(env(reflect(-v, n), 0.03) * f);
        outColor = vec4(encode(clamp(picture + glass * 0.8, 0.0, 1.0)), 1.0);
        return;
    }

    vec3 base;
    float rough;
    float metal;
    if (vFinish == 0) { base = uFrame; rough = uFrameFinish.x; metal = uFrameFinish.y; }
    else if (vFinish == 1) { base = uBack; rough = uBackFinish.x; metal = uBackFinish.y; }
    else if (vFinish == 2) { base = vec3(0.005); rough = 0.05; metal = 0.0; }
    else { base = vec3(0.008, 0.010, 0.018); rough = 0.06; metal = 0.0; }

    outColor = vec4(encode(aces(shade(base, rough, metal, n, v))), 1.0);
}
`;
