// Signal volume, drawing: one raymarched box per floor, filled from volume-core.js. Ported from the OpenplanRF synthetic demo house (volume.js),
// which draws one floor; here each floor has its own box between its own slabs, coloured with the plan view's bands.
import * as THREE from 'three';

const VERT = /* glsl */ `
out vec3 vLocal; out vec3 vCam;
void main(){ vLocal = position; vCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = /* glsl */ `
precision highp float; precision highp sampler3D;
uniform sampler3D uVol; uniform vec3 uSize, uRamp[7]; uniform float uNH, uDensity, uStep; uniform bool uStepped;
in vec3 vLocal; in vec3 vCam; out highp vec4 fragColor;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 colour(float v){
  if (uStepped) return uRamp[int(clamp(floor(v * 8.0 - 1.0), 0.0, 5.0))]; // 40 dB across, 5 dB a band, the requirement at 0.5
  float t = clamp(v, 0.0, 1.0) * 6.0; int i = min(5, int(floor(t))); return mix(uRamp[i], uRamp[i + 1], t - float(i));
}
void main(){
  vec3 rd = normalize(vLocal - vCam), inv = 1.0 / rd, a = (vec3(-0.5) - vCam) * inv, b = (vec3(0.5) - vCam) * inv, lo = min(a, b), hi = max(a, b);
  float tN = max(max(max(lo.x, lo.y), lo.z), 0.0), tF = min(min(hi.x, hi.y), hi.z); if (tF <= tN) discard;
  float metres = length(rd * (tF - tN) * uSize); int n = int(clamp(ceil(metres / uStep), 1.0, 192.0));
  float dt = (tF - tN) / float(n), dm = metres / float(n), t = tN + dt * hash(gl_FragCoord.xy); // jittered start: no wood-grain banding
  vec3 acc = vec3(0.0); float al = 0.0;
  for (int i = 0; i < 192; i++) {
    if (i >= n || al > 0.98) break;
    vec3 p = vCam + rd * t + 0.5; vec2 s = texture(uVol, vec3(p.x, p.z, (p.y * (uNH - 1.0) + 0.5) / uNH)).rg;
    if (s.g > 0.05) {
      float v = s.r / s.g, shell = uStepped ? exp(-pow((v - 0.5) * 40.0 / 0.9, 2.0)) : 0.0; // a lighter shell where the field meets the requirement
      float o = (1.0 - exp(-uDensity * (1.0 + 4.0 * shell) * dm)) * smoothstep(0.3, 0.7, s.g);
      acc += (1.0 - al) * mix(colour(v), vec3(1.0), 0.55 * shell) * o; al += (1.0 - al) * o;
    }
    t += dt;
  }
  if (al < 0.003) discard;
  fragColor = vec4(acc, al); // premultiplied
}`;
const rgb = (h) => new THREE.Vector3(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));

// grid: { nx, nz, x0, z0, cell } of the floor's heat map. heights: metres above floorY, evenly spaced. data: packVolume(). scale: volumeScale().
export function volumeMesh({ grid, floorY, heights, data, scale, density = 1 }) {
  const { nx, nz, x0, z0, cell } = grid, w = nx * cell, d = nz * cell, h = heights.at(-1) - heights[0];
  const tex = new THREE.Data3DTexture(data, nx, nz, heights.length);
  Object.assign(tex, { format: THREE.RGFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1, needsUpdate: true });
  const mat = new THREE.ShaderMaterial({
    // Back faces, so the camera can fly inside; depth-tested, so a slab in front hides the storey under it.
    glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uVol: { value: tex }, uSize: { value: new THREE.Vector3(w, h, d) }, uRamp: { value: scale.colors.map(rgb) }, uNH: { value: heights.length },
      uDensity: { value: 0 }, uStep: { value: Math.max(0.1, Math.hypot(w, h, d) / 190) }, uStepped: { value: scale.stepped } },
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat); mesh.scale.set(w, h, d); mesh.position.set(x0 + w / 2, floorY + heights[0] + h / 2, z0 + d / 2);
  // Fog thickness follows the size of the floor: the same haze per metre that suits a house would make a school opaque.
  const setDensity = (k) => { mat.uniforms.uDensity.value = (k * 4) / Math.hypot(w, d); }; setDensity(density);
  return { mesh, setDensity, dispose() { tex.dispose(); mat.dispose(); mesh.geometry.dispose(); mesh.removeFromParent(); } };
}
