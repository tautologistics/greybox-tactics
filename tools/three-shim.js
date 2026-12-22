// SPDX-License-Identifier: Apache-2.0
// Stand-in for three.js in the headless smoke test (tools/smoke.mjs): everything real
// except the WebGL renderer, which only counts renders, since there is no GPU there.
export * from 'three';
import { WebGLCoordinateSystem } from 'three';
export class WebGLRenderer {
  constructor(o) { this.domElement = o.canvas; this.shadowMap = {}; this.xr = { enabled: false }; this.coordinateSystem = WebGLCoordinateSystem; this.target = null; globalThis.__renders ??= 0; }
  getPixelRatio() { return 1; }
  // the agent view (src/client/view/panorama.ts) draws into the faces of a cube first
  setRenderTarget(t) { this.target = t; }
  getRenderTarget() { return this.target; }
  getActiveCubeFace() { return 0; }
  getActiveMipmapLevel() { return 0; }
  dispose() {}
  setPixelRatio() {}
  setSize() {}
  render() { globalThis.__renders++; }
  getSize(v) { return v.set(1024, 768); }
  setViewport() {}
  setScissor() {}
  // an inset view (src/client/eyesOn.ts) is drawn inside a scissor box
  setScissorTest(on) { if (on) globalThis.__insets = (globalThis.__insets ?? 0) + 1; }
}
