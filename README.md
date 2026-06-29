# Super Mario — Canvas Clone

A from-scratch HTML5 Canvas clone of the original Super Mario Bros (World 1-1 style).
No external assets — every sprite is drawn with canvas primitives (paths, gradients,
ellipses). Designed to play on both desktop (keyboard) and mobile (touch, landscape).

## Play

- **Desktop:** ←/→ move, Space/↑ jump, Z run
- **Mobile:** on-screen buttons (d-pad left, JUMP/RUN right). Rotate to landscape.

## Features

- Tile-based world (~218 cols), parallax clouds + hills
- Variable-height jump (tap = hop, hold = big jump)
- Goombas (stomp to squish) + Koopas (stomp → shell, kick shell to sweep)
- Power-ups: mushroom from `?` block (grow big) / fire flower (if already big)
- Bricks (breakable when big), hard bricks, used blocks
- Coins (static + from blocks), particles (brick shards, sparkles)
- Flagpole descent + walk-to-castle win sequence
- Camera follow, lives, score, coin counter, world timer
- Mobile landscape layout, touch buttons, portrait rotate hint, safe-area insets
- NaN guards on entities, rAF loop wrapped in try/catch, dt clamped to [0, 0.033]

## Tech

Single-file `index.html` + `style.css` + `game.js` IIFE. No build step.

## License

MIT. This is an original clone for educational purposes. Mario, Super Mario Bros,
and all related characters are trademarks of Nintendo.