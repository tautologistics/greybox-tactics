// SPDX-License-Identifier: Apache-2.0
// Spike: a rigged model fitted to a figure's joints. The stand-in is built to
// the figure's own proportions, so its joints should land on the solved points.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Figure } from '../src/client/animLab/figure.ts';
import { FittedBody, findBones, makeStandIn, measureModel } from '../src/client/animLab/skinnedBody.ts';
import { bodyLook, setBodyLook } from '../src/client/animLab/bodyLook.ts';

function posed(): Figure {
  const figure = new Figure();
  const facing = new THREE.Vector3(0.6, 0, 0.8).normalize();
  const right = new THREE.Vector3().crossVectors(facing, new THREE.Vector3(0, 1, 0)).normalize();
  const pelvis = new THREE.Vector3(1, 0.9, 2);
  figure.pose(
    {
      pelvis,
      chest: pelvis.clone().add(new THREE.Vector3(0, 0.5, 0)).addScaledVector(facing, 0.12),
      head: pelvis.clone().add(new THREE.Vector3(0, 0.72, 0)).addScaledVector(facing, 0.16),
      facing,
      footL: pelvis.clone().setY(0).addScaledVector(facing, 0.3).addScaledVector(right, -0.12),
      footR: pelvis.clone().setY(0.1).addScaledVector(facing, -0.25).addScaledVector(right, 0.12),
      handL: pelvis.clone().add(new THREE.Vector3(0, 0.45, 0)).addScaledVector(facing, 0.35).addScaledVector(right, -0.1),
      handR: pelvis.clone().add(new THREE.Vector3(0, 0.35, 0)).addScaledVector(facing, 0.2).addScaledVector(right, 0.25),
    },
    35,
    30,
  );
  return figure;
}

describe('skinned body (spike)', () => {
  it('the stand-in has every bone the fit needs', () => {
    expect(findBones(makeStandIn(new THREE.MeshBasicMaterial())).missing).toEqual([]);
  });

  it("fits the stand-in's joints onto the figure's solved points", () => {
    const figure = posed();
    const p = figure.lastSkeleton!;
    const body = new FittedBody(makeStandIn(new THREE.MeshBasicMaterial()));
    figure.group.add(body.root);
    body.fit(p);
    const near = (role: Parameters<FittedBody['jointAt']>[0], want: THREE.Vector3, within: number): void => {
      const got = body.jointAt(role);
      expect(got.distanceTo(want), role).toBeLessThan(within);
    };
    near('upLegL', p.hipL, 0.02);
    near('upLegR', p.hipR, 0.02);
    near('legL', p.kneeL, 0.02);
    near('legR', p.kneeR, 0.02);
    near('footL', p.ankleL, 0.03);
    near('footR', p.ankleR, 0.03);
    near('armL', p.shoulderL, 0.04);
    near('armR', p.shoulderR, 0.04);
    near('foreArmL', p.elbowL, 0.05);
    near('foreArmR', p.elbowR, 0.05);
    near('handL', p.wristL, 0.06);
    near('handR', p.wristR, 0.06);
  });

  it('fits a model exported in centimetres, facing the other way, inside an armature node', () => {
    const figure = posed();
    const p = figure.lastSkeleton!;
    const inner = makeStandIn(new THREE.MeshBasicMaterial());
    inner.scale.setScalar(100);
    const armature = new THREE.Group();
    armature.name = 'Armature';
    armature.scale.setScalar(0.01 * 0.5); // and half the figure's size
    armature.rotation.y = Math.PI;
    armature.add(inner);
    const template = new THREE.Group();
    template.add(armature);
    const body = new FittedBody(template);
    // sized by its height: twice the stand-in's own scale
    expect(body.scale).toBeCloseTo(measureModel(makeStandIn(new THREE.MeshBasicMaterial())).scale * 2, 3);
    figure.group.add(body.root);
    body.fit(p);
    expect(body.jointAt('legL').distanceTo(p.kneeL)).toBeLessThan(0.02);
    expect(body.jointAt('handR').distanceTo(p.wristR)).toBeLessThan(0.06);
  });

  it("measures a model's own height and the stretch its legs need, whatever units and turn it came in", () => {
    const plain = measureModel(makeStandIn(new THREE.MeshBasicMaterial()));
    // the stand-in is the figure: nothing to scale or stretch
    expect(plain.scale).toBeCloseTo(1, 1);
    expect(plain.thighStretch).toBeCloseTo(1, 1);
    expect(plain.shinStretch).toBeCloseTo(1, 1);
    expect(plain.drawnHeight).toBeCloseTo(1.8, 1);
    expect(plain.thighShare).toBeCloseTo(0.5, 2);
    const inner = makeStandIn(new THREE.MeshBasicMaterial());
    const armature = new THREE.Group();
    armature.scale.setScalar(0.37);
    armature.rotation.x = -Math.PI / 2; // a Z-up file
    armature.add(inner);
    const file = new THREE.Group(); // the loader's scene around the armature
    file.add(armature);
    const odd = measureModel(file);
    expect(odd.ownHeight).toBeCloseTo(plain.ownHeight * 0.37, 3);
    expect(odd.scale).toBeCloseTo(plain.scale / 0.37, 2);
    expect(odd.thighStretch).toBeCloseTo(plain.thighStretch, 3);
    expect(odd.drawnHeight).toBeCloseTo(plain.drawnHeight, 3);
  });

  it('stretches a short-legged model so its knees and ankles still land on the figure', () => {
    const model = makeStandIn(new THREE.MeshBasicMaterial());
    // thighs of 0.35 m and shins of 0.4 m: legs short for its height
    model.traverse((node) => {
      if (/(Left|Right)Leg$/.test(node.name)) node.position.y = -0.35;
      if (/(Left|Right)Foot$/.test(node.name)) node.position.y = -0.4;
    });
    model.updateMatrixWorld(true);
    const size = measureModel(model);
    expect(size.thighStretch).toBeGreaterThan(1.15);
    expect(size.shinStretch).toBeGreaterThan(1.03);
    expect(size.drawnHeight).toBeGreaterThan(1.8);
    const figure = posed();
    const p = figure.lastSkeleton!;
    const body = new FittedBody(model);
    figure.group.add(body.root);
    body.fit(p);
    expect(body.jointAt('legL').distanceTo(p.kneeL)).toBeLessThan(0.02);
    expect(body.jointAt('footR').distanceTo(p.ankleR)).toBeLessThan(0.03);
  });

  it('a figure switches look when told, drawing the model in place of the sticks', () => {
    const before = bodyLook.look;
    setBodyLook('standin');
    const figure = posed();
    expect(figure.group.children.some((child) => child.children.some((c) => c.name === 'StandInModel'))).toBe(true);
    setBodyLook('sticks');
    figure.drawSkeleton(figure.lastSkeleton!);
    expect(figure.group.children.some((child) => child.children.some((c) => c.name === 'StandInModel'))).toBe(false);
    setBodyLook(before);
  });
});
