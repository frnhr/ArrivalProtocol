import * as THREE from 'three';

// Everything see-through here writes premultiplied colour, so one material can both cover (smoke, crisp lines over a
// bright planet) and add light (glow) with no second draw call.
export const PREMULTIPLIED = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

export const FINISH = /* glsl */`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

const QUAD = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);

export function quad(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(QUAD.slice(), 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  return g;
}

/** Per-instance vec4 attributes, interleaved in one buffer. */
export class Instances {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly data: Float32Array;
  readonly stride: number;
  readonly buffer: THREE.InstancedInterleavedBuffer;

  constructor(geometry: THREE.InstancedBufferGeometry, material: THREE.ShaderMaterial, names: string[], readonly capacity: number) {
    this.stride = names.length * 4;
    this.data = new Float32Array(capacity * this.stride);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, this.stride);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    names.forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  upload(first: number, count: number): void {
    this.buffer.addUpdateRange(first * this.stride, count * this.stride);
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** An immediate-mode batch: begin, add what is visible this frame, end. */
export class FrameBatch extends Instances {
  protected count = 0;

  begin(): void { this.count = 0; }

  /** The offset of a fresh instance, or -1 when the batch is full (the least important things are added last). */
  protected next(): number {
    return this.count < this.capacity ? this.count++ * this.stride : -1;
  }

  end(): void {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count > 0) this.upload(0, this.count);
  }
}
