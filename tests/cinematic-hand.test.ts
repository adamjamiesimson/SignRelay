import { describe, expect, it } from "vitest";
import { BONES, HAND, handParticles } from "../components/cinematic/hand-geometry";
import { particleCeiling } from "../components/cinematic/particle-scene";

describe("homepage particle geometry", () => {
  it("has 21 landmarks and a connected chain to every fingertip", () => {
    expect(HAND).toHaveLength(21);
    const reachable = new Set([0]);
    for (let pass = 0; pass < HAND.length; pass++) {
      for (const [a, b] of BONES) {
        if (reachable.has(a)) reachable.add(b);
        if (reachable.has(b)) reachable.add(a);
      }
    }
    expect(reachable.size).toBe(HAND.length);
  });

  it("provides stable 3D points with closer landmark targets", () => {
    const particles = handParticles(512);
    expect(particles).toEqual(handParticles(512));
    expect(particles).toHaveLength(512 * 7);
    expect(particles.every(Number.isFinite)).toBe(true);
    let homeDepth = 0, targetDepth = 0;
    for (let i = 0; i < particles.length; i += 7) {
      homeDepth += Math.abs(particles[i + 2]);
      targetDepth += Math.abs(particles[i + 5]);
      expect(particles[i + 6]).toBeGreaterThanOrEqual(0);
      expect(particles[i + 6]).toBeLessThan(1);
    }
    expect(homeDepth).toBeGreaterThan(targetDepth);
  });

  it("caps touch devices and uses a static poster for constrained devices", () => {
    const hardware = (cores: number, memory: number, saveData = false) =>
      ({ hardwareConcurrency: cores, deviceMemory: memory, connection: { saveData } });
    expect(particleCeiling(hardware(12, 8, true), false)).toBe(0);
    expect(particleCeiling(hardware(2, 8), false)).toBe(0);
    expect(particleCeiling(hardware(8, 2), false)).toBe(0);
    expect(particleCeiling(hardware(8, 8), true)).toBe(20_000);
    expect(particleCeiling(hardware(8, 8), false)).toBe(150_000);
  });
});
