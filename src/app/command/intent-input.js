// src/app/command/intent-input.js — remote-command: an Input (src/ports/
// input.js) fed from outside. A loop hands it its intent handler
// (onIntent); emit(intent) passes one in and returns the loop's answer (net:
// the stamped tick or false). No loop: false, not accepted. The side
// loop's input (SideCommand) and the main loop's face of the COMMAND panel
// (CommandTarget.mainInput) are both one.
export class IntentInput {
  #handler = null;
  onIntent(f){ this.#handler = typeof f === "function" ? f : null; }
  dispose(){ this.#handler = null; }
  emit(it){ return this.#handler ? this.#handler(it) : false; }
}
