// src/adapters/render-three-city/gates/stone.js — a portal's stone: soft
// stains over the model's own colour. The relief of the full model is left
// out, a game portal is seen from far.
import { NOISE } from "./noise.glsl.js";

export function weather(material, octaves){
  material.defines = { ...material.defines, OCTAVES: octaves };
  material.customProgramCacheKey = () => "gate-stone";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vStone;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvStone = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vStone;\n${NOISE}`)
      .replace("#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb *= mix(0.55, 1.35, fbm(vStone * 5.0));");
  };
}
