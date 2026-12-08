/** Shared numeric formatting: fixed precision, no negative zero. */
export const f = (n) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
};
