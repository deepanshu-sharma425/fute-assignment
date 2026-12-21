import * as THREE from 'three';

/**
 * Movement and light for the model, done on the graphics card. Every shape carries its own
 * timing and direction (set in build.ts), so thousands of tiles can move without extra work in JavaScript.
 */
export interface Effects {
  time: { value: number }; // seconds, for wind and water
  explode: { value: number }; // 0 closed, 1 opened up
  night: { value: number }; // 0 day, 1 dusk
  mark: { value: number }; // 1 turns everything grey except the parts that change
}

export const createEffects = (): Effects => ({ time: { value: 0 }, explode: { value: 0 }, night: { value: 0 }, mark: { value: 0 } });

/** A build clock past every shape's arrival: the finished model. */
export const BUILT = 3.8;
const ARRIVAL = '0.65'; // seconds each shape takes to settle

const materials = {
  solid: { roughness: 0.85 },
  glass: { roughness: 0.12, metalness: 0.35 },
  rail: { roughness: 0.1, transparent: true, opacity: 0.4 },
  water: { roughness: 0.08, metalness: 0.1 },
} satisfies Record<string, THREE.MeshStandardMaterialParameters>;
export type Surface = keyof typeof materials;

export const createMaterial = (surface: Surface) =>
  new THREE.MeshStandardMaterial({ name: surface, vertexColors: true, ...materials[surface] });

const vertexHead = /* glsl */ `
attribute vec3 aPivot; attribute vec3 aFrom; attribute vec3 aExplode; attribute vec2 aTiming;
uniform float uBuild; uniform float uExplode; uniform float uTime;
varying vec3 vPlace; varying float vWall;
#include <common>`;

const vertexBody = /* glsl */ `
#include <begin_vertex>
vPlace = position;
vWall = 1.0 - abs(normal.y);
float arrive = clamp((uBuild - aTiming.x) / ${ARRIVAL}, 0.0, 1.0);
float left = pow(1.0 - arrive, 3.0);
transformed = aPivot + (transformed - aPivot) * (1.0 - left) + aFrom * left + aExplode * uExplode;
transformed.x += aTiming.y * sin(uTime * 1.4 + aPivot.x * 0.35 + aPivot.z * 0.2) * 0.02 * position.y;`;

const greyed = /* glsl */ `
#include <color_fragment>
float aside = uMark * (1.0 - uChanged);
float tone = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34 + 0.4 * tone), aside);`;

// At dusk each window has its own moment to light up, so they come on one by one.
const windows = /* glsl */ `
#include <emissivemap_fragment>
vec3 cell = floor(vec3(vPlace.x / 1.7, vPlace.y / 3.3, vPlace.z / 1.7));
float chance = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
float lit = smoothstep(chance, chance + 0.12, uNight * 0.78) * step(0.5, vWall);
totalEmissiveRadiance += mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.8, 0.52), fract(chance * 7.0)) * lit * (0.55 + 0.5 * fract(chance * 13.0)) * (1.0 - 0.85 * aside);`;

const ripples = /* glsl */ `
#include <normal_fragment_maps>
normal = normalize(normal + vec3(sin(vPlace.x * 2.6 + uTime * 1.7), 0.0, cos(vPlace.z * 3.1 + uTime * 1.3)) * 0.05);`;

export function addEffects(mesh: THREE.Mesh, surface: Surface, effects: Effects, build: { value: number }, changed: { value: number }) {
  const motion = { uBuild: build, uExplode: effects.explode, uTime: effects.time };
  const moving = (shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string }) => {
    Object.assign(shader.uniforms, motion);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', vertexHead).replace('#include <begin_vertex>', vertexBody);
  };
  const material = mesh.material as THREE.MeshStandardMaterial;
  material.onBeforeCompile = (shader) => {
    moving(shader);
    Object.assign(shader.uniforms, { uNight: effects.night, uMark: effects.mark, uChanged: changed });
    shader.fragmentShader = `uniform float uNight; uniform float uTime; uniform float uMark; uniform float uChanged; varying vec3 vPlace; varying float vWall;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', greyed);
    if (surface === 'glass') shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', windows);
    if (surface === 'water') {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <normal_fragment_maps>', ripples)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.05, 0.42, 0.5) * uNight * (1.0 - aside);');
    }
  };
  material.customProgramCacheKey = () => `pcd-${surface}`;

  // Shadows are drawn with a separate material, which has to move in the same way.
  const shadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  shadow.onBeforeCompile = moving;
  shadow.customProgramCacheKey = () => 'pcd-shadow';
  mesh.customDepthMaterial = shadow;
  mesh.frustumCulled = false; // shapes travel outside the bounds three.js would cull by
}
