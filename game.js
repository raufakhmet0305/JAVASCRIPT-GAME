// game.js — основная логика игры

// ---------- Настройки ----------
const CANVAS_SIZE = 800;
const PLAYER_SPEED = 2.4;
const TANK_SIZE = 36; // базовый размер (ширина танка)
const BULLET_SPEED = 7.5;
const BULLET_RADIUS = 5;
const ENEMY_COUNT = 1; // одновременно врагов (поддерживает 1+, но условие: после смерти появляется другой)
const MAX_ENEMIES = 3;
const ENEMY_SPEED = 1.4;
const PLAYER_MAX_HEALTH = 100;
const ENEMY_MAX_HEALTH = 50;
const ENEMY_SHOOT_INTERVAL = 1200; // ms
const PLAYER_SHOOT_COOLDOWN = 220; // ms
const SCORE_PER_KILL = 100;

// ---------- Canvas и контекст ----------
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
canvas.width = CANVAS_SIZE;
canvas.height = CANVAS_SIZE;

// UI элементы
const scoreEl = document.getElementById('score');
const highscoreEl = document.getElementById('highscore');
const playerHealthBar = document.getElementById('player-health-bar');

// локальное хранилище рекорда
const HS_KEY = 'tank_highscore_v1';
let highscore = parseInt(localStorage.getItem(HS_KEY) || '0', 10);
highscoreEl.textContent = highscore;

// ---------- Карта: препятствия ----------
const obstacles = [
  // Каждый объект: x,y,w,h — прямоугольник-препятствие
  {x: 150, y: 120, w: 120, h: 28},
  {x: 460, y: 90, w: 28, h: 220},
  {x: 320, y: 400, w: 160, h: 28},
  {x: 80, y: 520, w: 28, h: 220},
  {x: 520, y: 520, w: 220, h: 28},
  {x: 300, y: 200, w: 28, h: 120},
  {x: 650, y: 300, w: 80, h: 80},
];

// генератор случайных точек с отступом от препятствий/границ
function randomSpawnPosition(margin=50) {
  for (let tries=0; tries<100; tries++) {
    const x = margin + Math.random()*(CANVAS_SIZE-2*margin);
    const y = margin + Math.random()*(CANVAS_SIZE-2*margin);
    const rect = {x:x-20,y:y-20,w:40,h:40};
    let ok = true;
    // не внутри препятствия
    for (let o of obstacles) {
      if (rectsOverlap(rect,o)) { ok=false; break; }
    }
    if (!ok) continue;
    // достаточно далеко от игрок? (проверяется позднее)
    return {x,y};
  }
  return {x: margin+Math.random()*(CANVAS_SIZE-2*margin), y: margin+Math.random()*(CANVAS_SIZE-2*margin)};
}

function rectsOverlap(a,b){
  return !(a.x+b.w <= b.x || a.x >= b.x+b.w || a.y+b.h <= b.y || a.y >= b.y+b.h);
}

// ---------- Игровые сущности ----------
let bullets = []; // пули (игрок и враги)
let enemies = [];
let score = 0;

// игрок
const player = {
  x: CANVAS_SIZE/2,
  y: CANVAS_SIZE/2 + 100,
  angle: 0,
  size: TANK_SIZE,
  speed: PLAYER_SPEED,
  vx:0, vy:0,
  health: PLAYER_MAX_HEALTH,
  lastShot: 0
};

// клавиши
const keys = {w:false,a:false,s:false,d:false};

// мышь
let mouse = {x:0,y:0,down:false};

// ---------- Обработчики ввода ----------
window.addEventListener('keydown', e=>{
  if (e.key==='w' || e.key==='W' || e.key==='ArrowUp') keys.w=true;
  if (e.key==='a' || e.key==='A' || e.key==='ArrowLeft') keys.a=true;
  if (e.key==='s' || e.key==='S' || e.key==='ArrowDown') keys.s=true;
  if (e.key==='d' || e.key==='D' || e.key==='ArrowRight') keys.d=true;
  if (e.key === 'r' || e.key==='R') resetGame();
});
window.addEventListener('keyup', e=>{
  if (e.key==='w' || e.key==='W' || e.key==='ArrowUp') keys.w=false;
  if (e.key==='a' || e.key==='A' || e.key==='ArrowLeft') keys.a=false;
  if (e.key==='s' || e.key==='S' || e.key==='ArrowDown') keys.s=false;
  if (e.key==='d' || e.key==='D' || e.key==='ArrowRight') keys.d=false;
});

canvas.addEventListener('mousemove', e=>{
  const rect = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - rect.left) * (canvas.width / rect.width);
  mouse.y = (e.clientY - rect.top) * (canvas.height / rect.height);
});

canvas.addEventListener('mousedown', e=>{
  if (e.button === 0) { mouse.down = true; shootPlayer(); }
});
canvas.addEventListener('mouseup', e=>{
  if (e.button === 0) mouse.down = false;
});

// Чтобы при удерживании мыши можно было стрелять автоматом
setInterval(()=>{ if (mouse.down) shootPlayer(); }, 120);

// ---------- Вспомогательные функции ----------
function clamp(v,a,b){ return Math.max(a,Math.min(b,v)); }

function dist(a,b){
  const dx = a.x-b.x, dy = a.y-b.y;
  return Math.sqrt(dx*dx + dy*dy);
}

function angleTo(a,b){
  return Math.atan2(b.y - a.y, b.x - a.x);
}

function pointInRect(px,py,rect){
  return px>=rect.x && px<=rect.x+rect.w && py>=rect.y && py<=rect.y+rect.h;
}

// Столкновение круга (пуля) и прямоугольника (танк как bbox)
function circleRectCollision(cx,cy,r, rect){
  // ближайшая точка на rect к центру круга
  const nearestX = clamp(cx, rect.x, rect.x + rect.w);
  const nearestY = clamp(cy, rect.y, rect.y + rect.h);
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return (dx*dx + dy*dy) <= r*r;
}

// ---------- Пули ----------
function spawnBullet(x,y,angle,speed,team,damage=15){
  bullets.push({
    x,y, vx: Math.cos(angle)*speed, vy: Math.sin(angle)*speed,
    r: BULLET_RADIUS, team, damage, life: 2000, born: performance.now()
  });
}

// Игрок стреляет
function shootPlayer(){
  const now = performance.now();
  if (now - player.lastShot < PLAYER_SHOOT_COOLDOWN) return;
  player.lastShot = now;
  const angle = angleTo(player, mouse);
  // небольшая позиционная поправка чтобы пуля появлялась у дула
  const muzzleX = player.x + Math.cos(angle)*(player.size/2 + 6);
  const muzzleY = player.y + Math.sin(angle)*(player.size/2 + 6);
  spawnBullet(muzzleX, muzzleY, angle, BULLET_SPEED, 'player', 22);
  // звуковой эффект можно добавить здесь (опционально)
}

// Враги стреляют
function enemyShoot(enemy){
  const angle = angleTo(enemy, player);
  const muzzleX = enemy.x + Math.cos(angle)*(enemy.size/2 + 6);
  const muzzleY = enemy.y + Math.sin(angle)*(enemy.size/2 + 6);
  spawnBullet(muzzleX, muzzleY, angle, BULLET_SPEED*0.9, 'enemy', 12);
}

// ---------- Спавн врага ----------
function spawnEnemy(){
  const pos = randomSpawnPosition(40);
  // убедимся что не спавн слишком близко к игроку
  if (Math.hypot(pos.x-player.x, pos.y-player.y) < 120) {
    pos.x += 120 * (Math.random()>0.5?1:-1);
    pos.y += 120 * (Math.random()>0.5?1:-1);
    pos.x = clamp(pos.x, 40, CANVAS_SIZE-40);
    pos.y = clamp(pos.y, 40, CANVAS_SIZE-40);
  }
  const enemy = {
    id: Math.random().toString(36).slice(2,9),
    x: pos.x, y: pos.y, size: TANK_SIZE,
    angle: 0,
    speed: ENEMY_SPEED,
    health: ENEMY_MAX_HEALTH,
    lastShot: performance.now() + Math.random()*400,
    lastAI: performance.now(),
    target: null
  };
  enemies.push(enemy);
}

// поддерживаем ENEMY_COUNT — после смерти создаём новый; не больше MAX_ENEMIES
function maintainEnemies(){
  while (enemies.length < ENEMY_COUNT && enemies.length < MAX_ENEMIES) spawnEnemy();
}

// ---------- Логика движения / столкновений ----------
function moveEntity(entity, dx, dy){
  if (dx === 0 && dy === 0) return;
  const newRect = {x: entity.x + dx - entity.size/2, y: entity.y + dy - entity.size/2, w: entity.size, h: entity.size};

  // Проверка сталкивания с препятствиями
  for (let o of obstacles) {
    if (rectsOverlap(newRect, o)) {
      // простая коррекция: попробуем по осям отдельно
      const rectX = {x: entity.x + dx - entity.size/2, y: entity.y - entity.size/2, w: entity.size, h: entity.size};
      const rectY = {x: entity.x - entity.size/2, y: entity.y + dy - entity.size/2, w: entity.size, h: entity.size};
      if (!rectsOverlap(rectX, o)) {
        entity.x += dx;
      } else if (!rectsOverlap(rectY, o)) {
        entity.y += dy;
      }
      return;
    }
  }

  // Проверка выхода за границы карты
  const half = entity.size/2;
  const clampedX = clamp(entity.x + dx, half, CANVAS_SIZE - half);
  const clampedY = clamp(entity.y + dy, half, CANVAS_SIZE - half);
  entity.x = clampedX;
  entity.y = clampedY;
}

// ---------- Обновление состояния ----------
let lastTime = performance.now();

function update(now){
  const dt = now - lastTime;
  lastTime = now;

  // Игрок движение
  let mvx = 0, mvy = 0;
  if (keys.w) mvy -= player.speed;
  if (keys.s) mvy += player.speed;
  if (keys.a) mvx -= player.speed;
  if (keys.d) mvx += player.speed;

  // нормализуем, чтобы не ускоряться по диагонали
  if (mvx !== 0 && mvy !== 0) {
    mvx *= Math.SQRT1_2;
    mvy *= Math.SQRT1_2;
  }
  moveEntity(player, mvx, mvy);

  // угол игрока к мыши
  player.angle = angleTo(player, mouse);

  // AI врагов
  for (let e of enemies) {
    // простое поведение: двигаться к игроку, иногда менять поведение
    if (performance.now() - e.lastAI > 400) {
      e.lastAI = performance.now();
      // направление к игроку с небольшим случайным смещением
      e.angle = angleTo(e, player) + (Math.random()-0.5)*0.2;
    }
    // движение вперёд если нет прямого препятствия
    const vx = Math.cos(e.angle) * e.speed;
    const vy = Math.sin(e.angle) * e.speed;
    moveEntity(e, vx, vy);

    // прицель и стрельба
    if (performance.now() - e.lastShot > ENEMY_SHOOT_INTERVAL + Math.random()*800) {
      e.lastShot = performance.now();
      enemyShoot(e);
    }
  }

  // Обновление пуль
  bullets = bullets.filter(b=>{
    // переместить
    b.x += b.vx;
    b.y += b.vy;
    // проверка границ
    if (b.x < -20 || b.x > CANVAS_SIZE+20 || b.y < -20 || b.y > CANVAS_SIZE+20) return false;
    // столкновение с препятствием — пуля уничтожается
    for (let o of obstacles) {
      if (circleRectCollision(b.x,b.y,b.r,o)) return false;
    }

    // столкновение с танками
    if (b.team === 'player') {
      // атакуем врагов
      for (let i = enemies.length-1; i>=0; i--) {
        const e = enemies[i];
        const rect = {x: e.x - e.size/2, y: e.y - e.size/2, w: e.size, h: e.size};
        if (circleRectCollision(b.x,b.y,b.r, rect)) {
          e.health -= b.damage;
          // визуальные эффекты можно добавить (вспышка)
          if (e.health <= 0) {
            // смерть врага
            enemies.splice(i,1);
            score += SCORE_PER_KILL;
            scoreEl.textContent = score;
            // апдейт рекорда
            if (score > highscore) { highscore = score; localStorage.setItem(HS_KEY, String(highscore)); highscoreEl.textContent = highscore; }
            // появление нового врага
            setTimeout(()=>{ maintainEnemies(); }, 350);
          }
          return false; // пуля исчезает при попадании
        }
      }
    } else if (b.team === 'enemy') {
      // атакует игрок
      const rectP = {x: player.x - player.size/2, y: player.y - player.size/2, w: player.size, h: player.size};
      if (circleRectCollision(b.x,b.y,b.r, rectP)) {
        player.health -= b.damage;
        if (player.health <= 0) {
          // игрок мертв — рестарт (можно показать экран game over)
          player.health = 0;
          updatePlayerHealthUI();
          setTimeout(()=>{ gameOver(); }, 120);
        }
        return false;
      }
    }

    return true;
  });

  updatePlayerHealthUI();

  maintainEnemies();
}

// ---------- Отображение ----------

function drawTank(x,y,angle,size,team,health,maxHealth){
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(angle);

  // Тело танка (четкий прямоугольник с "текстурой")
  ctx.beginPath();
  ctx.rect(-size/2, -size/2, size, size);
  // заливка в зависимости от команды: игрок - зеленый, враг - красный
  if (team === 'player') {
    // текстура: слегка полосатая
    const g = ctx.createLinearGradient(-size/2, -size/2, size/2, size/2);
    g.addColorStop(0, '#2b7a2b');
    g.addColorStop(0.5, '#3db24a');
    g.addColorStop(1, '#2a6b2a');
    ctx.fillStyle = g;
  } else {
    const g = ctx.createLinearGradient(-size/2, -size/2, size/2, size/2);
    g.addColorStop(0, '#8b1a1a');
    g.addColorStop(0.5, '#d13a3a');
    g.addColorStop(1, '#7b1515');
    ctx.fillStyle = g;
  }
  ctx.fill();
  // Немного текстуры в виде диагональных линий
  ctx.strokeStyle = 'rgba(0,0,0,0.15)';
  ctx.lineWidth = 1;
  for (let i=-size; i<size*2; i+=6){
    ctx.beginPath();
    ctx.moveTo(-size + i, -size/2);
    ctx.lineTo(-size + i + size, size/2);
    ctx.stroke();
  }

  // Башня (маленький круг)
  ctx.beginPath();
  ctx.arc(0,0, size*0.28, 0, Math.PI*2);
  ctx.fillStyle = 'rgba(30,30,30,0.85)';
  ctx.fill();

  // Дуло
  ctx.beginPath();
  ctx.rect(size*0.28, -size*0.07, size*0.6, size*0.14);
  ctx.fillStyle = '#111';
  ctx.fill();

  // Контур
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-size/2, -size/2, size, size);

  // Health bar над танком
  ctx.restore();
  const screenX = x;
  const screenY = y - size/1.3;
  const barW = size*1.2;
  const barH = 6;
  const healthRatio = clamp(health/maxHealth, 0, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(screenX - barW/2 - 1, screenY - 1, barW + 2, barH + 2);
  // градиент в зависимости от здоровья
  const grad = ctx.createLinearGradient(screenX - barW/2, 0, screenX + barW/2, 0);
  grad.addColorStop(0, '#ff4d4d');
  grad.addColorStop(0.5, '#ffd24d');
  grad.addColorStop(1, '#4dff86');
  ctx.fillStyle = '#444';
  ctx.fillRect(screenX - barW/2, screenY, barW, barH);
  ctx.fillStyle = grad;
  ctx.fillRect(screenX - barW/2, screenY, barW * healthRatio, barH);
}

function drawBullet(b){
  // детализированная пуля: внешнее свечение + цилиндрическая форма
  ctx.save();
  ctx.translate(b.x, b.y);
  const angle = Math.atan2(b.vy, b.vx);
  ctx.rotate(angle);
  // хвост (trail)
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.moveTo(-b.r*2.5, -b.r/2);
  ctx.lineTo(-b.r*6, 0);
  ctx.lineTo(-b.r*2.5, b.r/2);
  ctx.closePath();
  ctx.fillStyle = 'rgba(200,180,40,0.25)';
  ctx.fill();

  // корпус
  ctx.beginPath();
  ctx.rect(-b.r, -b.r, b.r*2, b.r*2);
  ctx.fillStyle = '#eee';
  if (b.team === 'player') ctx.fillStyle = '#fff8c8';
  else ctx.fillStyle = '#f6d6d6';
  ctx.fill();

  // ядро
  ctx.beginPath();
  ctx.arc(0,0,b.r*0.9,0,Math.PI*2);
  ctx.fillStyle = '#ffda6b';
  if (b.team==='enemy') ctx.fillStyle = '#ff9a9a';
  ctx.fill();

  ctx.restore();
  ctx.globalAlpha = 1;
}

// фон карты: рисуем плитку или текстуру пола
function drawMap(){
  // фон-градиент
  const g = ctx.createLinearGradient(0,0,0,CANVAS_SIZE);
  g.addColorStop(0, '#183243');
  g.addColorStop(1, '#10222e');
  ctx.fillStyle = g;
  ctx.fillRect(0,0,CANVAS_SIZE,CANVAS_SIZE);

  // сетка плитки (декоративно)
  ctx.strokeStyle = 'rgba(255,255,255,0.02)';
  ctx.lineWidth = 1;
  const tile = 40;
  for (let x=0; x<CANVAS_SIZE; x+=tile){
    ctx.beginPath();
    ctx.moveTo(x,0); ctx.lineTo(x,CANVAS_SIZE); ctx.stroke();
  }
  for (let y=0; y<CANVAS_SIZE; y+=tile){
    ctx.beginPath();
    ctx.moveTo(0,y); ctx.lineTo(CANVAS_SIZE,y); ctx.stroke();
  }

  // препятствия
  for (let o of obstacles){
    ctx.fillStyle = '#6b4f3a';
    ctx.fillRect(o.x, o.y, o.w, o.h);
    // контур и "кирпичная" текстура
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.strokeRect(o.x, o.y, o.w, o.h);
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let i=0;i<o.w;i+=8){
      ctx.fillRect(o.x + i, o.y + (i%16), 4, Math.min(o.h,6));
    }
  }
}

// главный рендер
function render(){
  // фон
  drawMap();

  // пули (сзади)
  for (let b of bullets) drawBullet(b);

  // враги
  for (let e of enemies) {
    drawTank(e.x, e.y, angleTo(e, player), e.size, 'enemy', e.health, ENEMY_MAX_HEALTH);
  }

  // игрок поверх
  drawTank(player.x, player.y, player.angle, player.size, 'player', player.health, PLAYER_MAX_HEALTH);

  // HUD точечные эффекты: курсор
  ctx.beginPath();
  ctx.arc(mouse.x, mouse.y, 6, 0, Math.PI*2);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // прицел (линия)
  ctx.beginPath();
  ctx.moveTo(player.x, player.y);
  ctx.lineTo(mouse.x, mouse.y);
  ctx.strokeStyle = 'rgba(255,255,255,0.02)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

// Обновление UI здоровья игрока
function updatePlayerHealthUI(){
  const perc = clamp(player.health / PLAYER_MAX_HEALTH * 100, 0, 100);
  playerHealthBar.style.width = perc + '%';
  if (perc > 60) playerHealthBar.style.background = 'linear-gradient(90deg,#38b000,#74f28b)';
  else if (perc > 25) playerHealthBar.style.background = 'linear-gradient(90deg,#ffd24d,#ff6b2d)';
  else playerHealthBar.style.background = 'linear-gradient(90deg,#ff4d4d,#5c0000)';
}

// ---------- Game Over & Reset ----------
function gameOver(){
  // остановить врагов и пули — но реализуем простой рестарт
  alert('Вы погибли! Ваш счёт: ' + score + '\nИгра перезапустится.');
  resetGame();
}

function resetGame(){
  // сброс состояния
  bullets = [];
  enemies = [];
  score = 0;
  scoreEl.textContent = score;
  player.x = CANVAS_SIZE/2;
  player.y = CANVAS_SIZE/2 + 100;
  player.health = PLAYER_MAX_HEALTH;
  player.lastShot = 0;
  maintainEnemies();
}

// ---------- Инициализация ----------
function init(){
  // спавним начальные враги
  for (let i=0;i<ENEMY_COUNT;i++) spawnEnemy();
  lastTime = performance.now();
  loop();
}

function loop(now){
  if (!now) now = performance.now();
  update(now);
  render();
  requestAnimationFrame(loop);
}

// запускаем
init();
