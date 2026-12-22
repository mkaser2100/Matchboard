import { positionNumber } from "./shared.js";
import { popup, options, state } from "./shared.js";
import { change } from "./supabase.js";
export function kit() {
  let v = state.team.kit;
  popup(
    "Team look",
    "<label>Display<select name=view>" +
      options(["Jersey", "Card", "Circle"], v.view) +
      "</select></label><label>Jersey design<select name=style>" +
      options(["Solid", "Stripes", "Sash", "Hoops"], v.style) +
      '</select></label><div class=row><label>Shirt<input type=color name=base value="' +
      v.base +
      '"></label><label>Accent<input type=color name=trim value="' +
      v.trim +
      '"></label></div>',
    "Apply",
    (d) => {
      state.team.kit = d;
      change(false);
    },
  );
}
export function shirt(i) {
  let { style, view, base, trim } = state.team.kit;
  if (view === "Card") return "<span>#" + positionNumber(i) + "</span>";
  if (view === "Circle")
    return (
      '<div class=dot style="background:' +
      base +
      '">' +
      positionNumber(i) +
      "</div>"
    );
  let stripes = {
    Solid: "",
    Stripes: "M19 11V51 M33 11V51",
    Sash: "M14 12L40 41",
    Hoops: "M12 22H40 M12 34H40",
  };
  return (
    '<svg viewBox="0 0 52 54"><path fill="' +
    base +
    '" stroke="#ffffffaa" d="M17 3Q26 11 35 3L45 7L51 21L42 26L39 21V51H13V21L10 26L1 21L7 7Z"/><path stroke="' +
    trim +
    '" stroke-width="5" d="' +
    stripes[style] +
    '"/><path stroke="' +
    trim +
    '" stroke-width="3" fill="none" d="M17 4Q26 17 35 4M3 19L11 23M41 23L49 19"/><text x="26" y="35" text-anchor="middle" fill="white" stroke="#102040" stroke-width="2" paint-order="stroke" font-size="17">' +
    positionNumber(i) +
    "</text></svg>"
  );
}
