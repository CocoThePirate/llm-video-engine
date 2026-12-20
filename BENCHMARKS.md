# Benchmarks

1280x720 at 60 fps, vector mode, median of 3 full renders including encoding, on a laptop with a Ryzen 9 270 and an RTX 5070.
Regenerate with `npm run bench -- --label NAME` and then `npm run report`.

Token counts are estimates (3 characters per token), because Claude's tokenizer is not available offline. Use them to compare cycles, not as exact counts.

## Scene size (estimated tokens)

| cycle | ball | characters | morph | parallax | typography |
|---|---:|---:|---:|---:|---:|
| iter-0 | 335 | 866 | 323 | 548 | 478 |
| iter-1 | 342 | 866 | 323 | 548 | 478 |
| iter-2 | 342 | 683 | 323 | 548 | 328 |
| iter-3 | 133 | 683 | 323 | 548 | 328 |
| iter-5 | 133 | 684 | 323 | 548 | 328 |
| iter-7 | 133 | 684 | 323 | 548 | 328 |
| iter-8 | 133 | 684 | 323 | 548 | 328 |
| iter-9 | 133 | 684 | 323 | 548 | 328 |
| iter-12 | 133 | 684 | 323 | 548 | 328 |
| iter-13 | 133 | 655 | 323 | 480 | 328 |
| iter-14 | 133 | 655 | 323 | 480 | 328 |
| iter-17 | 133 | 655 | 323 | 480 | 328 |
| iter-18 | 133 | 655 | 323 | 480 | 328 |
| iter-20 | 133 | 655 | 323 | 480 | 328 |
| iter-21 | 133 | 655 | 323 | 480 | 328 |
| iter-22 | 133 | 655 | 323 | 480 | 328 |
| iter-27 | 133 | 655 | 323 | 480 | 328 |
| iter-28 | 133 | 655 | 323 | 480 | 328 |
| iter-29 | 133 | 655 | 323 | 480 | 328 |

## Render time (seconds)

| cycle | ball | characters | morph | parallax | typography |
|---|---:|---:|---:|---:|---:|
| iter-0 | 0.8 | 1.73 | 1.42 | 2.32 | 3.17 |
| iter-1 | 0.8 | 1.48 | 1.42 | 2.26 | 1.57 |
| iter-2 | 0.79 | 1.46 | 1.45 | 2.26 | 1.82 |
| iter-3 | 0.83 | 1.48 | 1.43 | 2.3 | 1.83 |
| iter-5 | 0.84 | 1.53 | 1.51 | 2.34 | 1.85 |
| iter-7 | 0.81 | 1.51 | 1.44 | 2.54 | 1.86 |
| iter-8 | 0.82 | 1.44 | 1.45 | 2.39 | 1.81 |
| iter-9 | 0.83 | 1.44 | 1.49 | 2.41 | 1.83 |
| iter-12 | 0.84 | 1.41 | 1.49 | 2.41 | 1.81 |
| iter-13 | 0.84 | 1.42 | 1.46 | 2.37 | 1.82 |
| iter-14 | 0.84 | 1.42 | 1.48 | 2.45 | 1.81 |
| iter-17 | 0.87 | 1.43 | 1.43 | 2.38 | 1.8 |
| iter-18 | 0.83 | 1.36 | 1.44 | 2.4 | 1.32 |
| iter-20 | 0.85 | 1.35 | 1.45 | 2.06 | 1.39 |
| iter-21 | 0.86 | 1.37 | 1.48 | 2.05 | 1.31 |
| iter-22 | 0.89 | 1.37 | 1.47 | 2.07 | 1.39 |
| iter-27 | 0.84 | 1.43 | 1.48 | 2.04 | 1.39 |
| iter-28 | 0.84 | 1.46 | 1.53 | 1.8 | 1.37 |
| iter-29 | 0.85 | 1.43 | 1.5 | 1.77 | 1.36 |

## File size (KB)

| cycle | ball | characters | morph | parallax | typography |
|---|---:|---:|---:|---:|---:|
| iter-0 | 87 | 365 | 452 | 492 | 545 |
| iter-1 | 87 | 283 | 452 | 492 | 346 |
| iter-2 | 87 | 290 | 452 | 492 | 260 |
| iter-3 | 92 | 290 | 452 | 492 | 260 |
| iter-5 | 92 | 290 | 452 | 492 | 260 |
| iter-7 | 92 | 290 | 452 | 491 | 260 |
| iter-8 | 92 | 290 | 452 | 496 | 260 |
| iter-9 | 92 | 290 | 452 | 496 | 260 |
| iter-12 | 92 | 290 | 452 | 496 | 260 |
| iter-13 | 92 | 290 | 452 | 497 | 260 |
| iter-14 | 92 | 290 | 452 | 497 | 260 |
| iter-17 | 92 | 290 | 452 | 497 | 260 |
| iter-18 | 92 | 290 | 452 | 497 | 261 |
| iter-20 | 92 | 290 | 452 | 496 | 261 |
| iter-21 | 92 | 290 | 452 | 496 | 261 |
| iter-22 | 92 | 290 | 452 | 496 | 261 |
| iter-27 | 92 | 290 | 452 | 496 | 261 |
| iter-28 | 92 | 290 | 452 | 490 | 261 |
| iter-29 | 92 | 290 | 452 | 490 | 260 |

## RIFE modes (single runs)

| cycle | mode | ball | characters | morph | parallax | typography |
|---|---|---:|---:|---:|---:|---:|
| iter-0 | rife | 10.59s | 16.53s | 16.23s | 16.11s | 14.41s |
| iter-5 | hybrid | 8.45s | 10.24s | 10.35s | 10.72s | 9.45s |
| iter-14-hybrid | hybrid | 8.29s | 10.27s | 10.6s | 11.29s | 9.74s |
