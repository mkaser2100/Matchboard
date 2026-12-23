// Kickoff is a local wall-clock time (HH:mm), not a UTC timestamp.
// Existing date-only games remain valid, with no invented start time.
export function kickoffTime(value) {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? value
    : "";
}
export function formatKickoff(game) {
  const time = kickoffTime(game.startTime);
  if (!time) return "";
  const [hour, minute] = time.split(":").map(Number);
  return (
    (hour % 12 || 12) +
    ":" +
    String(minute).padStart(2, "0") +
    (hour < 12 ? " AM" : " PM")
  );
}
export function scheduledDate(game) {
  const time = formatKickoff(game);
  return game.date + (time ? " · " + time : "");
}
// Unscheduled times appear after known times on the same date.
// Creation time is a stable tie-breaker, never the last edit timestamp.
export function compareSchedule(a, b) {
  return (
    String(a.date).localeCompare(String(b.date)) ||
    (kickoffTime(a.startTime) || "24:00").localeCompare(
      kickoffTime(b.startTime) || "24:00",
    ) ||
    String(a.createdAt || "").localeCompare(String(b.createdAt || ""))
  );
}
// Don't infer a same-day game's precedence if one kickoff is unknown.
// Keep the old creation-order fallback when neither game has a kickoff.
export function earlierGame(a, b) {
  if (a.date !== b.date) return a.date < b.date;
  const t = kickoffTime(a.startTime),
    u = kickoffTime(b.startTime);
  if (t && u) return t < u;
  if (t || u) return false;
  return !!(a.createdAt && b.createdAt && a.createdAt < b.createdAt);
}
