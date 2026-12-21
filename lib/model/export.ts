import type { Group } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

/** Binary glTF, which opens in Blender, SketchUp, Rhino, Windows 3D Viewer and most web viewers. */
export async function toGlb(model: Group): Promise<ArrayBuffer> {
  return (await new GLTFExporter().parseAsync(model, { binary: true })) as ArrayBuffer;
}
