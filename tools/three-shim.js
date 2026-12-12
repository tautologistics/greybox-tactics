export * from 'three';
export class WebGLRenderer {
  constructor(o) { this.domElement = o.canvas; globalThis.__renders = 0; }
  setPixelRatio() {}
  setSize() {}
  render() { globalThis.__renders++; }
}
