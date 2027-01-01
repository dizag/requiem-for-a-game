// src/app/wait/maze-wait.js — owner 2027-01-01: while a picked maze opens, the poster with a pulsing
// LOADING and a light along its white line (before: an empty frame with a spinner). The markup is
// index.html's #mazeWait, the look and the motion are its CSS; this only puts the words in and shows
// or hides it. When: loading-screen.js says.

export function createMazeWait(root, t) {
  for (const n of root.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
  return {
    show(on) { root.classList.toggle("gone", !on); root.setAttribute("aria-busy", String(on)); },
  };
}
