import * as THREE from 'three';
import type { ActionPrompt } from '../hud/index.ts';
import { make } from '../hud/layer.ts';

/** Someone at the table the player can choose. */
export interface Candidate {
  /** their seat at the table (1 left, 2 across, 3 right) and in the match */
  k: number;
  seat: number;
  name: string;
  /** what is left to be checked on their phone */
  unread: number;
}

/**
 * Choosing a person at the table: whoever is under the pointer, or else nearest to the middle of the view, is marked
 * round head and shoulders (their plate over the head says who it is). A click or tap on a person chooses them.
 */
export class TargetPicker {
  current: Candidate | null = null;
  private candidates: Candidate[] = [];
  private pointer: { x: number; y: number } | null = null;
  private readonly mark: HTMLElement;
  private readonly head = new THREE.Vector3();
  private readonly chest = new THREE.Vector3();
  private readonly side = new THREE.Vector3();

  constructor(
    root: HTMLElement,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly element: HTMLElement,
    /** the eyes of a seat of the table (world) */
    private readonly eyes: (k: number) => THREE.Vector3 | undefined,
  ) {
    this.mark = make('div', 'v2-mark');
    this.mark.hidden = true;
    this.mark.append(make('i', 'v2-mark__frame'));
    root.appendChild(this.mark);
  }

  dispose(): void {
    this.mark.remove();
  }

  /** Who can be chosen; nobody ends the choice. */
  offer(candidates: Candidate[]): void {
    this.candidates = candidates;
    if (!candidates.length) {
      this.current = null;
      this.pointer = null;
      this.mark.hidden = true;
    }
  }

  /** Where the pointer is (client pixels), or null when it is off the picture or turning the view. */
  point(at: { x: number; y: number } | null): void {
    this.pointer = at;
  }

  /** Where a person is on the picture (pixels in the element): the face, how large it is, and the chest. */
  private place(k: number): { x: number; y: number; r: number; chestX: number; chestY: number } | null {
    const eyes = this.eyes(k);
    if (!eyes) return null;
    const { clientWidth: w, clientHeight: h } = this.element;
    this.side.setFromMatrixColumn(this.camera.matrixWorld, 0);
    const project = (point: THREE.Vector3) => ({ x: (point.x * 0.5 + 0.5) * w, y: (-point.y * 0.5 + 0.5) * h, z: point.z });
    // (behind the eye there is nothing to see)
    this.head.copy(eyes).setY(eyes.y - 0.03);
    if (this.chest.copy(this.head).applyMatrix4(this.camera.matrixWorldInverse).z > -0.05) return null;
    this.chest.copy(this.head).addScaledVector(this.side, 0.15);
    const face = project(this.head.project(this.camera));
    const edge = project(this.chest.project(this.camera));
    const body = project(this.chest.copy(eyes).setY(eyes.y - 0.42).project(this.camera));
    return { x: face.x, y: face.y, r: Math.hypot(edge.x - face.x, edge.y - face.y), chestX: body.x, chestY: body.y };
  }

  /** The person who can be chosen under a point of the picture (client pixels). */
  at(x: number, y: number): Candidate | null {
    const k = this.personAt(x, y, this.candidates.map((candidate) => candidate.k));
    return this.candidates.find((candidate) => candidate.k === k) ?? null;
  }

  /** The seat of the table, of these, whose person is under a point of the picture (client pixels). */
  personAt(x: number, y: number, among: readonly number[] = [1, 2, 3]): number | null {
    const box = this.element.getBoundingClientRect();
    const px = x - box.left;
    const py = y - box.top;
    let best: number | null = null;
    let near = 1;
    for (const k of among) {
      const place = this.place(k);
      if (!place) continue;
      // (from the top of the head down to the chest, as wide as the shoulders)
      const dx = place.chestX - place.x;
      const dy = place.chestY - place.y;
      const along = Math.min(1, Math.max(0, ((px - place.x) * dx + (py - place.y) * dy) / Math.max(1, dx * dx + dy * dy)));
      const off = Math.hypot(px - place.x - dx * along, py - place.y - dy * along) / (place.r * (1.1 + along * 0.6));
      if (off < near) {
        near = off;
        best = k;
      }
    }
    return best;
  }

  /** The seat nearest to the middle of the view, if it is near it. */
  inView(): number | null {
    const { clientWidth: w } = this.element;
    let best: number | null = null;
    let near = 0.16;
    for (const k of [1, 2, 3]) {
      const place = this.place(k);
      const off = place ? Math.abs(place.x / w - 0.5) : 1;
      if (off < near) {
        near = off;
        best = k;
      }
    }
    return best;
  }

  /** Every frame while there is a choice. */
  update(): void {
    if (!this.candidates.length) return;
    const { clientWidth: w, clientHeight: h } = this.element;
    let next = this.pointer ? this.at(this.pointer.x, this.pointer.y) : null;
    if (!next) {
      let near = Infinity;
      for (const candidate of this.candidates) {
        const place = this.place(candidate.k);
        if (!place) continue;
        // (the one who is marked keeps the mark until another is clearly nearer)
        const off = Math.abs(place.x - w / 2) * (candidate.k === this.current?.k ? 0.85 : 1);
        if (off < near) {
          near = off;
          next = candidate;
        }
      }
    }
    this.current = next ? (this.candidates.find((candidate) => candidate.k === next.k) ?? null) : null;
    const place = this.current ? this.place(this.current.k) : null;
    this.mark.hidden = place === null;
    if (!place || !this.current) return;
    // head and shoulders, as far as they are on the picture (someone at its edge keeps all four corners)
    const { r } = place;
    const edge = 6;
    const [left, right] = [Math.max(edge, place.x - r * 1.75), Math.min(w - edge, place.x + r * 1.75)];
    const [top, bottom] = [Math.max(edge, place.y - r * 1.3), Math.min(h - edge, place.y + r * 2.25)];
    this.mark.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    this.mark.style.width = `${Math.round(right - left)}px`;
    this.mark.style.height = `${Math.round(bottom - top)}px`;
  }

  /** The bar's prompts: one for each person, by key, from the left round to the right. */
  prompts(): ActionPrompt[] {
    return this.candidates.map((candidate, i) => ({
      id: `seat${candidate.seat}`,
      label: candidate.name,
      key: { code: `Digit${i + 1}`, cap: String(i + 1) },
      icon: 'person' as const,
      state: candidate.k === this.current?.k ? ('primary' as const) : ('ready' as const),
    }));
  }
}
