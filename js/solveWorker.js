import loadHighs from "../vendor/highs.mjs";
import { solve } from "./optimizer.js?v=20261222-rotation3";
self.onmessage = async ({ data }) => {
  try {
    const highs = await loadHighs({ print: () => {}, printErr: () => {} });
    self.postMessage({ rows: solve(data, highs) });
  } catch (e) {
    self.postMessage({ error: e.message || "Could not start the planner." });
  }
};
