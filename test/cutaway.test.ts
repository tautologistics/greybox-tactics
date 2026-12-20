// SPDX-License-Identifier: Apache-2.0
// The cutaway through the raised quarter: its shader patch takes hold on the
// materials it is used on (a three.js upgrade that moved the lines it hooks
// would silently leave the wall solid).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CUT_MOST, cutAway, cutUniforms, setCuts } from '../src/client/view/cutaway.ts';

describe('cutaway', () => {
  for (const [name, material, lib] of [
    ['Lambert', new THREE.MeshLambertMaterial(), THREE.ShaderLib.lambert],
    ['Basic', new THREE.MeshBasicMaterial(), THREE.ShaderLib.basic],
  ] as const) {
    it(`patches a ${name} material's shaders`, () => {
      const uniforms = cutUniforms();
      cutAway(material, uniforms);
      const shader = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: {} as Record<string, unknown> };
      material.onBeforeCompile(shader as never, null as never);
      expect(shader.vertexShader).toContain('vCutWorld = (modelMatrix');
      expect(shader.fragmentShader).toContain('discard;');
      expect(shader.uniforms.uCut).toBe(uniforms.uCut);
      expect(shader.uniforms.uCuts).toBe(uniforms.uCuts);
    });
  }

  it('takes at most CUT_MOST people', () => {
    const uniforms = cutUniforms();
    setCuts(uniforms, [1, 2, 3, 4, 5, 6]);
    expect(uniforms.uCuts.value).toBe(2);
    expect(uniforms.uCut.value[1].toArray()).toEqual([4, 5, 6, 1]);
    setCuts(uniforms, new Array((CUT_MOST + 5) * 3).fill(0));
    expect(uniforms.uCuts.value).toBe(CUT_MOST);
  });
});
