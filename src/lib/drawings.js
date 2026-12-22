// Students' constellations. Stars are stored by catalogue id, not by position
// in the file, so drawings survive a data refresh.
const KEY = 'exosky.constellations.v1';

export function readDrawings(storage = window.localStorage) {
  try {
    const all = JSON.parse(storage.getItem(KEY));
    return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
  } catch {
    return {};
  }
}

/** Returns false when the browser refuses to store (private mode, full disk). */
export function writeDrawings(all, storage = window.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}

const same = (a, b) => (a[0] === b[0] && a[1] === b[1]) || (a[0] === b[1] && a[1] === b[0]);

/**
 * Tapping stars one after another draws a connected line. Tapping the last
 * star again lifts the pen, so the next tap starts a new line.
 */
export function tapStar(draft, id) {
  if (draft.pen === id) return { ...draft, pen: null };
  if (draft.pen === null) return { ...draft, pen: id };
  const line = [draft.pen, id];
  if (draft.lines.some((l) => same(l, line))) return { ...draft, pen: id };
  return { lines: [...draft.lines, line], pen: id };
}

export function undoTap(draft) {
  if (!draft.lines.length) return EMPTY_DRAFT;
  const last = draft.lines[draft.lines.length - 1];
  return { lines: draft.lines.slice(0, -1), pen: last[0] };
}

export const EMPTY_DRAFT = { lines: [], pen: null };
