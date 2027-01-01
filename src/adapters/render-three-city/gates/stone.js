// src/adapters/render-three-city/gates/stone.js — a portal's stone: soft
// stains over the model's own colour. The relief of the full model is left
// out, a game portal is seen from far.
import { NOISE } from "./noise.glsl.js";

/** The stone in a look's own colours, {material name: hex}; a name not there keeps the model's. */
export function paint(material, colours){
  const hex = colours?.[material.name];
  if (hex !== undefined) material.color.setHex(hex);
}

// every other block of a ring darker, by the angle round its axis (the model's x)
const BLOCKS = "float block = floor(fract(atan(vStone.z, vStone.y) / 6.2831853) * BLOCKS);\ndiffuseColor.rgb *= mix(1.0, BLOCK_DARK, mod(block, 2.0));\n";
const float = (n) => Number(n).toFixed(3);

/** @param {{octaves:number, stains:number[]}} cfg  @param {{blocks?:number, dark?:number}} [ring] the ring this stone is of */
export function weather(material, { octaves, stains }, ring = {}){
  const { blocks = 0, dark = 1 } = ring;
  material.defines = { ...material.defines, OCTAVES: octaves, BLOCKS: float(blocks), BLOCK_DARK: float(dark) };
  material.customProgramCacheKey = () => `gate-stone ${stains} ${blocks > 0}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vStone;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvStone = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vStone;\n${NOISE}`)
      .replace("#include <color_fragment>",
        `#include <color_fragment>\ndiffuseColor.rgb *= mix(${stains.map(float).join(", ")}, fbm(vStone * 5.0));\n${blocks > 0 ? BLOCKS : ""}`);
  };
}
