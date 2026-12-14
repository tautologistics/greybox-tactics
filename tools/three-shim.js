export * from 'three';
export class WebGLRenderer {
  constructor(o) { this.domElement = o.canvas; this.shadowMap = {}; globalThis.__renders ??= 0; }
  dispose() {}
  setPixelRatio() {}
  setSize() {}
  render() { globalThis.__renders++; }
}
