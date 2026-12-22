import * as THREE from 'three';

/** What three keeps of a shader program and its types leave out. */
interface Program {
  usedTimes: number;
  isReady(): boolean;
  getUniforms(): unknown;
  getAttributes(): unknown;
}

/**
 * Shaders made ahead of time. three has a material's shader made when it is first drawn, and then the page stands still
 * until the graphics driver is done with it: several seconds for this scene. Here the drawing is rehearsed first: every pass
 * runs as it will, only that nothing is drawn, so each shader is asked for exactly as it will be needed (for the screen, for
 * the light probe, for the lamp's shadow). The driver makes them side by side while the page goes on.
 */
export class Warmer {
  private readonly kept = new WeakSet<Program>();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
  ) {}

  /** Ask for every shader that `draw` needs. */
  rehearse(draw: () => void): void {
    const { renderer, scene } = this;
    const real = renderer.renderBufferDirect;
    const seen = new WeakMap<THREE.Material, WeakSet<THREE.Object3D>>();
    renderer.renderBufferDirect = (camera, drawn, _geometry, material, object) => {
      // (what is seen from both sides is drawn once for each: the side is part of it)
      const twice = material.transparent && material.side !== THREE.DoubleSide && !material.forceSinglePass;
      const met = seen.get(material) ?? new WeakSet<THREE.Object3D>();
      if (met.has(object) && !twice) return;
      seen.set(material, met.add(object));
      const mesh = object as THREE.Mesh;
      const own = mesh.material;
      mesh.material = material;
      // (the shadow pass draws without a scene: without its haze, that is)
      const { fog } = scene;
      if (!drawn) scene.fog = null;
      renderer.compile(object, camera, drawn ?? scene);
      scene.fog = fog;
      mesh.material = own;
    };
    try {
      draw();
    } finally {
      renderer.renderBufferDirect = real;
    }
  }

  /** Resolves when the driver has made everything it was asked for so far. The page draws and answers in the meantime. */
  async ready(): Promise<void> {
    let waiting = this.programs();
    for (const program of waiting) {
      // (kept for good: the next table, or the next probe, is drawn with the same ones)
      if (this.kept.has(program)) continue;
      this.kept.add(program);
      program.usedTimes += 1;
    }
    for (;;) {
      // the first look at a finished program takes a moment too: a few at a time
      const until = performance.now() + 6;
      // (the graphics were taken away and came back: what was asked for before will never be done)
      const live = new Set(this.programs());
      waiting = waiting.filter((program) => {
        if (!live.has(program)) return false;
        if (performance.now() > until || !program.isReady()) return true;
        program.getUniforms();
        program.getAttributes();
        return false;
      });
      if (waiting.length === 0) return;
      await new Promise((done) => window.setTimeout(done, 4));
    }
  }

  private programs(): Program[] {
    return [...((this.renderer.info.programs ?? []) as unknown as Program[])];
  }
}
