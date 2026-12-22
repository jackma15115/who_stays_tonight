import * as THREE from 'three';
import type { Character } from '../Character.ts';

/**
 * Two people at one table can be the same person in the same usual clothes (a new account has two to choose from). The one with the
 * later seat in the match then wears the top in another tone: every page counts the seats alike, so all see the same one in it.
 * A tone is what the cloth's own picture is multiplied by (over 1: lighter), no file of its own. Dressed up, nobody is changed.
 */
type Tone = [number, number, number];
const TONES: Record<string, Tone[]> = {
  a_jie: [[2.1, 1.35, 0.8], [1.0, 1.35, 0.85], [2.0, 1.7, 1.4]],
  vivian: [[1.0, 1.3, 1.1], [1.7, 1.25, 1.2], [1.9, 1.75, 1.45]],
};
/** (a top of several materials is several meshes, named after what it was drawn as) */
const TOP = /^(top_|suit_dinner_jacket|male_worksuit)/i;
const OTHERS: Tone[] = [[1.0, 0.72, 0.62], [0.66, 0.78, 0.7], [0.62, 0.62, 0.68]];

/** Which tone each of them wears (0: their own). `seat`: the match's; null: nobody sits there yet. */
export function tonesOf(people: { id: string; outfit: string | null; seat: number | null }[]): number[] {
  return people.map((one) => (one.seat === null || one.outfit ? 0 : people.filter((other) => other.id === one.id && !other.outfit && other.seat !== null && other.seat < one.seat!).length));
}

export function dye(character: Character, id: string, tone: number): void {
  if (!tone) return;
  const tones = TONES[id] ?? OTHERS;
  const color = tones[(tone - 1) % tones.length];
  for (const mesh of character.meshes) {
    if (!TOP.test(mesh.name)) continue;
    (mesh.material as THREE.MeshStandardMaterial).color.multiply(new THREE.Color().setRGB(...color));
  }
}
