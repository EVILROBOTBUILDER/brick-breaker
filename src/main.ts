import './style.css'
import { Synth } from './audio'

const W = 960
const H = 640
const canvas = document.querySelector<HTMLCanvasElement>('#game')!
const ctx = canvas.getContext('2d')!
const ui = {
  hud: document.querySelector<HTMLElement>('#hud')!,
  score: document.querySelector<HTMLElement>('#score')!,
  best: document.querySelector<HTMLElement>('#best')!,
  level: document.querySelector<HTMLElement>('#level')!,
  lives: document.querySelector<HTMLElement>('#lives')!,
  combo: document.querySelector<HTMLElement>('#combo')!,
  banner: document.querySelector<HTMLElement>('#banner')!,
  title: document.querySelector<HTMLElement>('#title')!,
  paused: document.querySelector<HTMLElement>('#paused')!,
  gameover: document.querySelector<HTMLElement>('#gameover')!,
  finalScore: document.querySelector<HTMLElement>('#final-score')!,
  finalBest: document.querySelector<HTMLElement>('#final-best')!,
  play: document.querySelector<HTMLButtonElement>('#play')!,
  restart: document.querySelector<HTMLButtonElement>('#restart')!,
}

type Phase = 'title' | 'serve' | 'playing' | 'paused' | 'levelclear' | 'gameover'
type PowerKind = 'wide' | 'multi'
const COLORS = ['#ff5d7a', '#ff9f43', '#ffdc5e', '#64e08a', '#5ac8ff', '#9a8cff'] as const

interface Brick { x: number; y: number; w: number; h: number; hp: number; maxHp: number; row: number; alive: boolean }
interface Ball { x: number; y: number; vx: number; vy: number; r: number; trail: { x: number; y: number }[]; life?: boolean }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
interface Capsule { x: number; y: number; vy: number; kind: PowerKind }

const synth = new Synth()
let phase: Phase = 'title'
let score = 0
let best = Number(localStorage.getItem('brickbreaker.best') ?? 0) || 0
let level = 1
let lives = 3
let combo = 0
let comboTimer = 0
let shake = 0
let bannerTimer = 0
let wideTimer = 0
let slowTimer = 0
let levelIntro = 0
let balls: Ball[] = []
let bricks: Brick[] = []
let particles: Particle[] = []
let capsules: Capsule[] = []
let paddle = { x: W / 2 - 55, y: H - 48, w: 110, h: 13 }
let keys = new Set<string>()
let pointerX: number | null = null
let last = performance.now()

function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)) }

function makeBall(x = paddle.x + paddle.w / 2, y = paddle.y - 10): Ball {
  const speed = 280 + (level - 1) * 26
  const angle = (-Math.PI / 2) + (Math.random() - 0.5) * 0.5
  return { x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r: 7, trail: [] }
}

function buildLayout(n: number): Brick[] {
  const cols = 11
  const gap = 5
  const margin = 42
  const bw = (W - margin * 2 - gap * (cols - 1)) / cols
  const bh = 24
  const top = 104
  const out: Brick[] = []
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < cols; col++) {
      let present = true
      // Escalating layouts: level 1 full wall, then checker gaps, then fortress.
      if (n === 2) present = (row + col) % 4 !== 0 && !(row === 0 && col > 3 && col < 7)
      if (n === 3) present = !(row === 2 && col > 2 && col < 8) && !(row === 4 && (col < 2 || col > 8))
      if (n >= 4) {
        present = !(row === 1 && col % 3 === 1) && !(row === 3 && col > 3 && col < 7) && !(row === 5 && (col === 0 || col === 10))
      }
      if (!present) continue
      const armored = n >= 2 && row <= 1 && (col + row) % 3 === 0
      out.push({
        x: margin + col * (bw + gap), y: top + row * (bh + gap), w: bw, h: bh,
        hp: armored ? 2 : 1, maxHp: armored ? 2 : 1, row, alive: true,
      })
    }
  }
  return out
}

function clearRound(nextLevel: boolean): void {
  if (nextLevel) level++
  bricks = buildLayout(level)
  balls = [makeBall()]
  capsules = []
  wideTimer = 0
  slowTimer = 0
  paddle.w = 110
  paddle.x = W / 2 - paddle.w / 2
  phase = 'levelclear'
  levelIntro = 1.1
  showBanner(`LEVEL ${level}`, level === 1 ? 'BREAK THE WALL' : 'NEW FORMATION')
  synth.level()
}

function startGame(): void {
  score = 0
  lives = 3
  level = 1
  combo = 0
  particles = []
  clearRound(false)
  hideScreens()
}

function hideScreens(): void {
  ui.title.classList.add('hidden')
  ui.gameover.classList.add('hidden')
  ui.paused.classList.add('hidden')
  ui.hud.classList.remove('hidden')
}

function showBanner(title: string, sub = ''): void {
  ui.banner.innerHTML = sub ? `${title}<div style="font-size:0.45em;color:#9fb8da">${sub}</div>` : title
  ui.banner.classList.remove('hidden')
  bannerTimer = 1.1
}

function saveBest(): void {
  if (score > best) {
    best = score
    localStorage.setItem('brickbreaker.best', String(best))
  }
}

function burst(x: number, y: number, color: string, count = 10): void {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2
    const sp = 60 + Math.random() * 190
    const life = 0.25 + Math.random() * 0.4
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life, color, size: 2 + Math.random() * 3 })
  }
}

function spawnCapsule(x: number, y: number): void {
  const kind: PowerKind = Math.random() < 0.5 ? 'wide' : 'multi'
  capsules.push({ x, y, vy: 125, kind })
}

function hitBrick(b: Brick, ball: Ball): void {
  b.hp--
  combo++
  comboTimer = 1.6
  const points = (b.maxHp - b.row + 5) * 10 * Math.min(combo, 8)
  score += points
  if (b.hp <= 0) {
    b.alive = false
    burst(b.x + b.w / 2, b.y + b.h / 2, COLORS[b.row % COLORS.length], 12)
    synth.brick(combo)
    if (Math.random() < 0.14) spawnCapsule(b.x + b.w / 2, b.y + b.h / 2)
    shake = Math.min(7, shake + 2)
  } else {
    burst(ball.x, ball.y, '#ffffff', 4)
    synth.armor()
  }
  if (!bricks.some((br) => br.alive)) {
    saveBest()
    clearRound(true)
  }
}

function reflectOffPaddle(ball: Ball): void {
  const rel = clamp((ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2), -1, 1)
  const speed = Math.min(620, Math.hypot(ball.vx, ball.vy) * 1.015)
  // Position-based english: hitting the paddle edge steers the outgoing angle.
  const angle = -Math.PI / 2 + rel * 1.02
  ball.vx = Math.cos(angle) * speed
  ball.vy = Math.sin(angle) * speed
  if (ball.y + ball.r >= paddle.y && ball.y - ball.r <= paddle.y + paddle.h &&
      ball.x + ball.r >= paddle.x && ball.x - ball.r <= paddle.x + paddle.w) {
    ball.y = paddle.y - ball.r - 0.5
  }
  combo = 0
  comboTimer = 0
  synth.paddle()
}

function moveBall(ball: Ball, dt: number): void {
  const speedScale = slowTimer > 0 ? 0.55 : 1
  const dx = ball.vx * dt * speedScale
  const dy = ball.vy * dt * speedScale
  // Substep so the ball cannot tunnel through a brick or the paddle.
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 5))
  const sx = dx / steps
  const sy = dy / steps
  for (let s = 0; s < steps; s++) {
    ball.x += sx
    ball.y += sy
    if (ball.x - ball.r < 0) { ball.x = ball.r; ball.vx = Math.abs(ball.vx); synth.wall() }
    if (ball.x + ball.r > W) { ball.x = W - ball.r; ball.vx = -Math.abs(ball.vx); synth.wall() }
    if (ball.y - ball.r < 56) { ball.y = 56 + ball.r; ball.vy = Math.abs(ball.vy); synth.wall() }

    if (ball.vy > 0 && ball.y + ball.r >= paddle.y && ball.y - ball.r <= paddle.y + paddle.h &&
        ball.x + ball.r >= paddle.x && ball.x - ball.r <= paddle.x + paddle.w) {
      reflectOffPaddle(ball)
      continue
    }

    for (const b of bricks) {
      if (!b.alive) continue
      if (ball.x + ball.r > b.x && ball.x - ball.r < b.x + b.w &&
          ball.y + ball.r > b.y && ball.y - ball.r < b.y + b.h) {
        const overlapX = Math.min(ball.x + ball.r - b.x, b.x + b.w - (ball.x - ball.r))
        const overlapY = Math.min(ball.y + ball.r - b.y, b.y + b.h - (ball.y - ball.r))
        if (overlapX < overlapY) ball.vx = -ball.vx
        else ball.vy = -ball.vy
        hitBrick(b, ball)
        break
      }
    }
    if (ball.y - ball.r > H + 8) { ball.life = true; break }
  }
  ball.trail.push({ x: ball.x, y: ball.y })
  if (ball.trail.length > 8) ball.trail.shift()
}

function update(dt: number): void {
  if (bannerTimer > 0) {
    bannerTimer -= dt
    if (bannerTimer <= 0) ui.banner.classList.add('hidden')
  }
  if (shake > 0) shake = Math.max(0, shake - dt * 22)
  if (comboTimer > 0) {
    comboTimer -= dt
    if (comboTimer <= 0) combo = 0
  }
  if (wideTimer > 0) {
    wideTimer -= dt
    if (wideTimer <= 0) { paddle.w = 110; paddle.x = clamp(paddle.x, 0, W - paddle.w) }
  }
  if (slowTimer > 0) slowTimer -= dt

  if (phase === 'levelclear') {
    levelIntro -= dt
    if (levelIntro <= 0) phase = 'serve'
  }
  if (phase !== 'playing' && phase !== 'serve' && phase !== 'levelclear') return

  const left = keys.has('ArrowLeft') || keys.has('a') || keys.has('A')
  const right = keys.has('ArrowRight') || keys.has('d') || keys.has('D')
  if (left || right) {
    paddle.x += ((right ? 1 : 0) - (left ? 1 : 0)) * 540 * dt
    pointerX = null
  } else if (pointerX !== null) {
    const target = pointerX - paddle.w / 2
    paddle.x += clamp(target - paddle.x, -700 * dt, 700 * dt)
  }
  // Ignore the up/down keys for movement but keep them recognized as controls.
  keys.has('ArrowUp'); keys.has('ArrowDown')
  paddle.x = clamp(paddle.x, 4, W - paddle.w - 4)

  if (phase === 'serve') {
    for (const b of balls) {
      b.x = paddle.x + paddle.w / 2
      b.y = paddle.y - b.r - 2
    }
    if (keys.has(' ') || keys.has('Enter')) launch()
    return
  }
  if (phase !== 'playing') return

  for (const ball of balls) moveBall(ball, dt)
  const lost = balls.filter((b) => b.life)
  if (lost.length > 0) {
    balls = balls.filter((b) => !b.life)
    if (balls.length === 0) {
      lives--
      combo = 0
      synth.lose()
      if (lives <= 0) {
        saveBest()
        phase = 'gameover'
        ui.hud.classList.add('hidden')
        ui.gameover.classList.remove('hidden')
        ui.finalScore.textContent = String(score)
        ui.finalBest.textContent = String(best)
        balls = []
      } else {
        balls = [makeBall()]
        phase = 'serve'
        showBanner('BALL LOST', `${lives} ${lives === 1 ? 'life' : 'lives'} left`)
      }
    }
  }

  for (const c of capsules) {
    c.y += c.vy * dt
    if (c.y > H + 20) continue
    if (c.y + 9 >= paddle.y && c.y - 9 <= paddle.y + paddle.h &&
        c.x >= paddle.x && c.x <= paddle.x + paddle.w) {
      synth.power()
      if (c.kind === 'wide') {
        paddle.w = Math.min(210, paddle.w + 70)
        wideTimer = 12
        showBanner('WIDE PADDLE')
      } else {
        const source = balls[0]
        if (source) {
          for (const sign of [-1, 1]) {
            const nb = makeBall(source.x, source.y)
            nb.vx = sign * Math.max(150, Math.abs(source.vx))
            nb.vy = source.vy < 0 ? source.vy : -Math.abs(source.vy)
            balls.push(nb)
          }
        }
        showBanner('MULTI BALL')
      }
      c.y = H + 100
    }
  }
  capsules = capsules.filter((c) => c.y <= H + 20)

  for (const p of particles) {
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.vy += 320 * dt
    p.life -= dt
  }
  particles = particles.filter((p) => p.life > 0)
}

function launch(): void {
  phase = 'playing'
  showBanner('GO!')
  if (balls[0]) {
    const speed = Math.hypot(balls[0].vx, balls[0].vy)
    balls[0].vx = (Math.random() < 0.5 ? -1 : 1) * speed * 0.45
    balls[0].vy = -speed * 0.89
  }
}

function roundRect(x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function draw(dt: number): void {
  ctx.clearRect(0, 0, W, H)
  ctx.save()
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake)

  const bg = ctx.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#0e1738')
  bg.addColorStop(1, '#060917')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  // Subtle cabinet grid.
  ctx.strokeStyle = '#22345d55'
  ctx.lineWidth = 1
  for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke() }
  for (let y = 56; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke() }

  ctx.fillStyle = '#0a1028'
  ctx.fillRect(0, 0, W, 56)
  ctx.fillStyle = '#5a76ac'
  ctx.font = 'bold 13px ui-monospace, monospace'
  ctx.fillText('BRICK BREAKER', 16, 35)
  ctx.textAlign = 'right'
  ctx.fillText(synth.muted ? 'MUTED (M)' : 'SOUND ON (M)', W - 16, 35)
  ctx.textAlign = 'left'

  for (const b of bricks) {
    if (!b.alive) continue
    const color = COLORS[b.row % COLORS.length]
    ctx.fillStyle = color
    ctx.shadowColor = color
    ctx.shadowBlur = 9
    roundRect(b.x, b.y, b.w, b.h, 4)
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.fillStyle = '#ffffff38'
    roundRect(b.x + 2, b.y + 2, b.w - 4, 5, 2)
    ctx.fill()
    if (b.maxHp === 2) {
      ctx.fillStyle = b.hp === 2 ? '#ffffffbb' : '#00000055'
      ctx.fillRect(b.x + b.w / 2 - 9, b.y + b.h / 2 - 1.5, 18, 3)
    }
  }

  for (const c of capsules) {
    ctx.fillStyle = c.kind === 'wide' ? '#5ce1a0' : '#ff80c7'
    ctx.shadowColor = ctx.fillStyle
    ctx.shadowBlur = 14
    roundRect(c.x - 13, c.y - 9, 26, 18, 7)
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.fillStyle = '#06111c'
    ctx.font = 'bold 11px ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.fillText(c.kind === 'wide' ? 'W' : 'M', c.x, c.y + 4)
    ctx.textAlign = 'left'
  }

  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1)
    ctx.fillStyle = p.color
    ctx.fillRect(p.x, p.y, p.size, p.size)
  }
  ctx.globalAlpha = 1

  ctx.fillStyle = '#dcecff'
  ctx.shadowColor = '#68b4ff'
  ctx.shadowBlur = 16
  roundRect(paddle.x, paddle.y, paddle.w, paddle.h, 6)
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.fillStyle = '#6da6ff'
  roundRect(paddle.x + 6, paddle.y + paddle.h - 5, paddle.w - 12, 3, 2)
  ctx.fill()

  for (const ball of balls) {
    for (let i = 0; i < ball.trail.length; i++) {
      const t = ball.trail[i]
      ctx.globalAlpha = (i / ball.trail.length) * 0.3
      ctx.fillStyle = '#9ed4ff'
      ctx.beginPath()
      ctx.arc(t.x, t.y, ball.r * (i / ball.trail.length), 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = '#ffffff'
    ctx.shadowColor = '#9ed4ff'
    ctx.shadowBlur = 18
    ctx.beginPath()
    ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2)
    ctx.fill()
    ctx.shadowBlur = 0
  }

  if (phase === 'serve') {
    ctx.fillStyle = '#a7c8ff'
    ctx.font = 'bold 14px ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.fillText('SPACE / CLICK TO LAUNCH', W / 2, H - 105)
    ctx.textAlign = 'left'
  }
  ctx.restore()

  ui.score.textContent = String(score)
  ui.best.textContent = String(best)
  ui.level.textContent = String(level)
  ui.lives.textContent = String(lives)
  ui.combo.textContent = combo > 1 ? `COMBO x${combo}` : ''
  void dt
}

function positionHud(): void {
  const rect = canvas.getBoundingClientRect()
  ui.hud.style.top = `${rect.top + rect.height * (68 / H)}px`
  ui.hud.style.left = `${rect.left}px`
  ui.hud.style.width = `${rect.width}px`
  ui.hud.style.transform = 'none'
  ui.hud.style.padding = '0 14px'
}

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  positionHud()
  update(dt)
  draw(dt)
  requestAnimationFrame(frame)
}

function pointerMove(e: PointerEvent): void {
  const rect = canvas.getBoundingClientRect()
  pointerX = ((e.clientX - rect.left) / rect.width) * W
}

canvas.addEventListener('pointermove', pointerMove)
canvas.addEventListener('pointerdown', (e) => {
  pointerMove(e)
  canvas.setPointerCapture(e.pointerId)
  if (phase === 'serve') launch()
})
window.addEventListener('keydown', (e) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault()
  keys.add(e.key)
  if (e.key === 'p' || e.key === 'P') {
    if (phase === 'paused') { phase = 'playing'; ui.paused.classList.add('hidden') }
    else if (phase === 'playing' || phase === 'serve' || phase === 'levelclear') {
      phase = 'paused'; ui.paused.classList.remove('hidden')
    }
  }
  if (e.key === 'm' || e.key === 'M') synth.muted = !synth.muted
  if (e.key === 'Enter' && phase === 'gameover') startGame()
  if ((e.key === ' ' || e.key === 'Enter') && phase === 'title') startGame()
})
window.addEventListener('keyup', (e) => keys.delete(e.key))
ui.play.addEventListener('click', () => { synth.muted = false; startGame() })
ui.restart.addEventListener('click', startGame)

// Verification hook: machine-readable game state for screenshot automation.
declare global {
  interface Window {
    __brickbreaker: {
      state: () => Record<string, unknown>
      set: (patch: { score?: number; lives?: number; level?: number; wide?: boolean; slow?: boolean }) => void
      forceBreak: (count: number) => void
    }
  }
}
window.__brickbreaker = {
  state: () => ({
    phase, score, best, level, lives, combo, bricksLeft: bricks.filter((b) => b.alive).length,
    balls: balls.map((b) => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy })),
    particles: particles.length, capsules: capsules.length,
  }),
  set: (patch) => {
    if (patch.score !== undefined) score = patch.score
    if (patch.lives !== undefined) lives = patch.lives
    if (patch.level !== undefined) level = patch.level
    if (patch.wide) { paddle.w = 190; wideTimer = 30 }
    if (patch.slow) slowTimer = 30
  },
  forceBreak: (count) => {
    const alive = bricks.filter((b) => b.alive)
    for (const b of alive.slice(0, count)) {
      b.alive = false
      burst(b.x + b.w / 2, b.y + b.h / 2, COLORS[b.row % COLORS.length], 12)
    }
    score += count * 100
    if (!bricks.some((b) => b.alive)) clearRound(true)
  },
}

bricks = buildLayout(1)
balls = [makeBall()]
requestAnimationFrame(frame)
