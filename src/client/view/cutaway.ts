// SPDX-License-Identifier: Apache-2.0
// A cutaway for big shapes that can't fade as a whole: the raised quarter's
// ground and its retaining wall are one mesh, so instead of fading it, the part
// of it that stands between the camera and someone kept in view (the squad, and
// enemies in its fight) is thinned to a faint screen door round the line of
// sight. Only what stands above that person's feet is cut, so the ground they
// stand on, and the ground in front of them, stay solid; whatever is behind
// them is never touched.

import * as THREE from 'three';

/** Most people the cut follows at once. */
export const CUT_MOST = 16;
/** Radius (m) of the cut round the line from the eye to a person, solid again by this far out. */
const CUT_RADIUS = 1.6;
/** Inside the cut, about this much of the surface is still drawn, as a screen door. */
const CUT_LEFT = 0.18;
/** Ground this little (m) above someone's feet still counts as their own level: not cut. */
const OWN_LEVEL = 0.3;

/** The shared uniforms: each person as a chest point (x, y, z, 1). */
export interface CutUniforms {
  uCut: { value: THREE.Vector4[] };
  uCuts: { value: number };
}

export function cutUniforms(): CutUniforms {
  return { uCut: { value: Array.from({ length: CUT_MOST }, () => new THREE.Vector4()) }, uCuts: { value: 0 } };
}

/** Load the people to keep in view: (x, chest y, z) triples, metres. */
export function setCuts(uniforms: CutUniforms, points: readonly number[]): void {
  const n = Math.min(CUT_MOST, Math.floor(points.length / 3));
  for (let k = 0; k < n; k++) uniforms.uCut.value[k].set(points[k * 3], points[k * 3 + 1], points[k * 3 + 2], 1);
  uniforms.uCuts.value = n;
}

/** Cut `material` away where it stands between the eye and someone in `uniforms`
 *  (the chest point is a metre over the feet). Works for Lambert and Basic materials. */
export function cutAway(material: THREE.Material, uniforms: CutUniforms): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCut = uniforms.uCut;
    shader.uniforms.uCuts = uniforms.uCuts;
    shader.vertexShader = 'varying vec3 vCutWorld;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vCutWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader =
      `varying vec3 vCutWorld;
uniform vec4 uCut[${CUT_MOST}];
uniform int uCuts;
float cutKeep(vec3 p) {
  float keep = 1.0;
  for (int k = 0; k < ${CUT_MOST}; k++) {
    if (k >= uCuts) break;
    vec3 t = uCut[k].xyz;
    if (p.y < t.y - ${(1 - OWN_LEVEL).toFixed(2)}) continue;
    vec3 d = t - cameraPosition;
    float s = dot(p - cameraPosition, d) / dot(d, d);
    if (s <= 0.0 || s >= 1.0) continue;
    float off = length(p - cameraPosition - d * s);
    keep = min(keep, smoothstep(${(CUT_RADIUS * 0.7).toFixed(2)}, ${CUT_RADIUS.toFixed(2)}, off));
  }
  return keep;
}
float cutBayer(vec2 c) {
  vec2 q = mod(floor(c), 4.0);
  int i = int(q.x) + int(q.y) * 4;
  float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (m[i] + 0.5) / 16.0;
}
` +
      shader.fragmentShader.replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        `vec4 diffuseColor = vec4( diffuse, opacity );
  if (uCuts > 0 && cutBayer(gl_FragCoord.xy) > mix(${CUT_LEFT.toFixed(2)}, 1.0, cutKeep(vCutWorld))) discard;`,
      );
  };
  material.needsUpdate = true;
}
