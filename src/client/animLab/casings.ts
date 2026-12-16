// SPDX-License-Identifier: Apache-2.0
// Spent cases for the animation lab shooter: each one thrown out of the gun's
// ejection port to the right, a little up and back, falling under gravity,
// bouncing once or twice on the ground and lying there until it fades.
// A shotgun's are bigger red shells. Everything ages with the lab's
// animation clock, so pausing or slowing the lab holds them too.

import * as THREE from 'three';

/** Gravity, m/s². */
const GRAVITY = 9.8;
/** How fast a case leaves the port, m/s: to the right, up, and back. */
const THROW = { right: 2.2, up: 1.4, back: 0.4 };
/** Each bounce keeps this share of the downward speed and of the sideways. */
const BOUNCE = 0.3;
const SLIDE = 0.5;
/** Seconds a case lies on the ground at full strength, then fading out, gone at LIFE. */
const HOLD = 4;
const LIFE = 5;
/** Most cases kept at once: the oldest goes first. */
const MAX = 48;

interface Case {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
}

export class Casings {
  readonly group = new THREE.Group();
  private readonly cases: Case[] = [];
  private readonly brassGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.02, 6);
  private readonly shellGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.065, 8);

  /** How many cases are out now. */
  get count(): number {
    return this.cases.length;
  }

  /** Throw one case from `at`, given the gun's right, up and along. */
  eject(at: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, along: THREE.Vector3, shell = false): void {
    if (this.cases.length >= MAX) this.drop(0);
    const material = new THREE.MeshStandardMaterial({ color: shell ? 0xa83228 : 0xc9a04a, metalness: 0.6, roughness: 0.4, transparent: true });
    const mesh = new THREE.Mesh(shell ? this.shellGeo : this.brassGeo, material);
    mesh.position.copy(at);
    // a little different each time, as real ejection is
    const jitter = 0.8 + Math.random() * 0.4;
    const velocity = right
      .clone()
      .multiplyScalar(THROW.right * jitter)
      .addScaledVector(up, THROW.up * jitter)
      .addScaledVector(along, -THROW.back);
    const spin = new THREE.Vector3(Math.random() * 30, Math.random() * 30, Math.random() * 30);
    this.group.add(mesh);
    this.cases.push({ mesh, velocity, spin, age: 0 });
  }

  /** Move and age every case by dt seconds. */
  update(dt: number): void {
    for (let i = this.cases.length - 1; i >= 0; i--) {
      const c = this.cases[i];
      c.age += dt;
      if (c.age >= LIFE) {
        this.drop(i);
        continue;
      }
      const flying = c.mesh.position.y > 0.005 || c.velocity.y > 0.05;
      if (flying) {
        c.velocity.y -= GRAVITY * dt;
        c.mesh.position.addScaledVector(c.velocity, dt);
        c.mesh.rotation.x += c.spin.x * dt;
        c.mesh.rotation.y += c.spin.y * dt;
        c.mesh.rotation.z += c.spin.z * dt;
        if (c.mesh.position.y <= 0.005) {
          // hit the ground: bounce, losing most of the speed
          c.mesh.position.y = 0.005;
          c.velocity.y = -c.velocity.y * BOUNCE;
          c.velocity.x *= SLIDE;
          c.velocity.z *= SLIDE;
          c.spin.multiplyScalar(SLIDE);
          if (c.velocity.y < 0.3) {
            // settled: lying on its side
            c.velocity.set(0, 0, 0);
            c.mesh.rotation.set(Math.PI / 2, 0, c.mesh.rotation.z);
          }
        }
      }
      const fade = c.age <= HOLD ? 1 : 1 - (c.age - HOLD) / (LIFE - HOLD);
      (c.mesh.material as THREE.MeshStandardMaterial).opacity = fade;
    }
  }

  /** Take every case away (the gun changed). */
  clear(): void {
    while (this.cases.length) this.drop(0);
  }

  private drop(i: number): void {
    const [c] = this.cases.splice(i, 1);
    this.group.remove(c.mesh);
    (c.mesh.material as THREE.Material).dispose();
  }
}
