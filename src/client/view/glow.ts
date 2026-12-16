// SPDX-License-Identifier: Apache-2.0
// The soft round glow texture shared by muzzle flashes, tracer rounds, grenade blasts and the
// animation lab's shots: one place, so every glow in the game looks alike.

import * as THREE from 'three';

/** A soft round glow (white centre fading to nothing) for muzzle flashes. */
export function glowTexture(): THREE.Texture {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const radius = Math.min(1, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2));
      const pixel = (y * size + x) * 4;
      pixels[pixel] = 255;
      pixels[pixel + 1] = Math.round(255 * (0.55 + 0.45 * (1 - radius)));
      pixels[pixel + 2] = Math.round(255 * (0.25 + 0.75 * Math.pow(1 - radius, 3)));
      pixels[pixel + 3] = Math.round(255 * Math.pow(1 - radius, 2.2));
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
