// One 4×4 Bayer screen shared by the shaders, software sand and printed type.
export const screen4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
].map(rank => (rank + 0.5) / 16);
