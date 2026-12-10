# Brick Breaker — original-code arcade cabinet (jumex.org/brickbreaker)

Mark's fleet task (2026-12-10): "a NEW arcade cabinet game: BRICK BREAKER — an
original-code homage to classic paddle-and-bricks arcade games". All code, art,
and sound are original; no copyrighted sprites, names, or assets.

## Stack (mirrors OpenBert doctrine)
- Vite + TypeScript + vanilla Canvas 2D. No frameworks.
- WebAudio synth SFX, generated at runtime — no audio files.
- Static build, `base: '/brickbreaker/'`, deploy target
  nest:/var/www/jumex-landing/brickbreaker.
- Screenshot lane: own headless Chrome CDP port 9338.

## Game design
- Paddle: arrows/WASD, mouse, touch drag. Ball: position-based english on paddle.
- Delta-time physics with movement substeps (no brick/paddle tunneling).
- 3 lives, escalating levels with full wall / checker gaps / fortress layouts,
  2-hit armored bricks from level 2, particles, score + combo, localStorage best.
- Wide/multi capsules, title screen, P pause, M mute, game over restart.
