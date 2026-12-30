// Soft contact shadow where surfaces meet (three.js GTAO), laid over the finished picture. Only with a graphics card, and never over a signal layer:
// a darker green would read as a different level.
import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export function contactShade(renderer, scene, camera) {
  const pass = new GTAOPass(scene, camera, 8, 8), size = new THREE.Vector2(); pass.output = GTAOPass.OUTPUT.Off; let was = '';
  pass.updateGtaoMaterial({ radius: 1.0, distanceExponent: 1.2, thickness: 0.35, scale: 1.1, samples: 12, distanceFallOff: 1, screenSpaceRadius: false }); pass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
  const over = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D t; varying vec2 u; void main(){ float a = texture2D(t, u).r; gl_FragColor = vec4(vec3(mix(1.0, a, 0.7)), 1.0); }' }));
  return () => {
    renderer.getDrawingBufferSize(size); const k = size.x > 1800 ? 0.5 : 0.75, w = Math.round(size.x * k), h = Math.round(size.y * k); if (was !== `${w}x${h}`) { pass.setSize(w, h); was = `${w}x${h}`; }
    const off = []; scene.traverseVisible((o) => { if (o.userData.noAO || o.isSprite || (o.isMesh && [o.material].flat().some((m) => m.transparent))) off.push(o); }); for (const o of off) o.visible = false;
    const auto = renderer.autoClear, sh = renderer.shadowMap.needsUpdate; renderer.shadowMap.needsUpdate = false; pass.render(renderer, null, null); for (const o of off) o.visible = true; renderer.shadowMap.needsUpdate = sh;
    renderer.setRenderTarget(null); renderer.autoClear = false; over.material.uniforms.t.value = pass.pdRenderTarget.texture; over.render(renderer); renderer.autoClear = auto;
  };
}
