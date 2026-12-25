
import loadHighs from "../vendor/highs.mjs";
import { solve } from "./optimizer.js?v=keeper-halftime2";
self.onmessage = async ({ data }) => {
  try {
    const highs = await loadHighs({ print: () => {}, printErr: () => {} });
    self.postMessage({ rows: solve(data, highs) });
  } catch (e) {
    self.postMessage({ error: e.message || "Could not start the planner." });
  }
};
