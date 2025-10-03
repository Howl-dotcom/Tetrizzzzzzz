// script.js — fixed full Tetris script (preview, sounds, keyboard, touch, start screen, music, highscore)

/////////////////////////////////////////////////
// DOM & constants
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const previewCanvas = document.getElementById('preview');
const pctx = previewCanvas ? previewCanvas.getContext('2d') : null;

const scale = 18;
const COLS = 10;
const ROWS = 20;
canvas.width = COLS * scale;
canvas.height = ROWS * scale;
const PREVIEW_BLOCK = 16;

/////////////////////////////////////////////////
// UI elements (guarded)
const scoreEl = document.getElementById('score');
const pauseBtn = document.getElementById('pauseBtn');
const restartBtn = document.getElementById('restartBtn');
const gameOverEl = document.getElementById('gameOver');
const musicBtn = document.getElementById('musicBtn');
const startScreen = document.getElementById('start-screen');
const playBtn = document.getElementById('playBtn');
const instructionsBtn = document.getElementById('instructionsBtn');
const highscoreBtn = document.getElementById('highscoreBtn');
const instructionsScreen = document.getElementById('instructions-screen');
const highscoreScreen = document.getElementById('highscore-screen');
const highscoreValue = document.getElementById('highscoreValue');
const gameUI = document.getElementById('game-ui'); // optional wrapper for in-game UI

/////////////////////////////////////////////////
// Audio loader (safe)
function loadAudio(path){
  try {
    const a = new Audio(path);
    a.preload = 'auto';
    return a;
  } catch(e){
    return { play: ()=>{}, pause: ()=>{}, currentTime: 0, onended: null, loop: false, volume: 0 };
  }
}

const sounds = {
  rotate: loadAudio('sounds/rotate.wav'),
  drop: loadAudio('sounds/drop.wav'),
  line: loadAudio('sounds/line.wav'),
  gameover: loadAudio('sounds/gameover.wav')
};

const bgMusic = loadAudio('sounds/bg-music.mp3');
if (bgMusic && typeof bgMusic.loop !== 'undefined') { bgMusic.loop = true; bgMusic.volume = 0.5; }

/////////////////////////////////////////////////
// Pieces & colors
const PIECES = {
  I: [[1,1,1,1]],
  J: [[1,0,0],[1,1,1]],
  L: [[0,0,1],[1,1,1]],
  O: [[1,1],[1,1]],
  S: [[0,1,1],[1,1,0]],
  T: [[0,1,0],[1,1,1]],
  Z: [[1,1,0],[0,1,1]]
};
const COLORS = {
  I:'#00e5ff', J:'#304ffe', L:'#ff6d00', O:'#ffd600', S:'#00c853', T:'#d500f9', Z:'#ff1744'
};

/////////////////////////////////////////////////
// State
let grid = createMatrix(COLS, ROWS);
let current = null;
let nextPiece = null;
let dropCounter = 0;
let dropInterval = 700;
let lastTime = 0;
let paused = false;
let running = false;
let score = 0;
let gameOver = false;
let musicMuted = false;

// NEW: line clear animation state
let clearingRows = [];
let clearAnimTime = 0;

let highscore = Number(localStorage.getItem('tetrisHighscore') || 0);
if (highscoreValue) highscoreValue.textContent = highscore;

/////////////////////////////////////////////////
// Helpers
function createMatrix(cols, rows){
  const m = [];
  for(let r=0;r<rows;r++) m.push(new Array(cols).fill(0));
  return m;
}
function pickPiece(){ const keys = Object.keys(PIECES); return keys[Math.floor(Math.random()*keys.length)]; }
function cloneShape(shape){ return shape.map(r => r.slice()); }
function newPiece(type){
  const shape = cloneShape(PIECES[type]);
  return { shape, x: Math.floor((COLS - shape[0].length)/2), y: -shape.length, color: COLORS[type] };
}

/////////////////////////////////////////////////
// Unified drawMatrix
function drawMatrix(matrix, pos, ctx, colorOverride){
  for(let y=0; y<matrix.length; y++){
    for(let x=0; x<matrix[y].length; x++){
      const cell = matrix[y][x];
      if(!cell) continue;
      const drawX = pos.x + x;
      const drawY = pos.y + y;
      if(drawY < 0) continue;
      const color = (typeof cell === 'string') ? cell : (colorOverride || '#fff');
      ctx.fillStyle = color;
      ctx.fillRect(drawX*scale, drawY*scale, scale-1, scale-1);
    }
  }
}

/////////////////////////////////////////////////
// Ghost drawing
function drawGhost(){
  if(!current) return;
  let dropY = current.y;
  outer: while(true){
    for(let y=0; y<current.shape.length; y++){
      for(let x=0; x<current.shape[y].length; x++){
        if(!current.shape[y][x]) continue;
        const px = current.x + x;
        const py = dropY + y + 1;
        if(py >= ROWS || (py >= 0 && grid[py][px])) break outer;
      }
    }
    dropY++;
  }
  ctx.globalAlpha = 0.28;
  drawMatrix(current.shape, {x: current.x, y: dropY}, ctx, current.color);
  ctx.globalAlpha = 1.0;
}

/////////////////////////////////////////////////
// Main draw function
function draw(){
  ctx.clearRect(0,0,canvas.width,canvas.height);
  drawMatrix(grid, {x:0, y:0}, ctx);

  // NEW: flashing cleared rows
  if(clearingRows.length){
    const flash = Math.sin(Date.now()/100) > 0 ? 1 : 0;
    if(flash){
      ctx.fillStyle = "white";
      clearingRows.forEach(row=>{
        ctx.fillRect(0, row*scale, canvas.width, scale);
      });
    }
  }

  if(current){
    drawGhost();
    drawMatrix(current.shape, {x: current.x, y: current.y}, ctx, current.color);
  }
}

/////////////////////////////////////////////////
// Preview draw
function drawPreview(piece){
  if(!pctx || !previewCanvas) return;
  pctx.clearRect(0,0, previewCanvas.width, previewCanvas.height);
  if(!piece) return;
  const block = PREVIEW_BLOCK;
  const h = piece.shape.length;
  const w = piece.shape[0].length;
  const totalW = w * block;
  const totalH = h * block;
  const offsetX = Math.max(4, Math.floor((previewCanvas.width - totalW)/2));
  const offsetY = Math.max(4, Math.floor((previewCanvas.height - totalH)/2));
  piece.shape.forEach((row,y)=>{
    row.forEach((val,x)=>{
      if(val){
        pctx.fillStyle = piece.color;
        pctx.fillRect(offsetX + x*block, offsetY + y*block, block-1, block-1);
      }
    });
  });
}

/////////////////////////////////////////////////
// Collision & merge
function collide(matrix, piece){
  for(let y=0;y<piece.shape.length;y++){
    for(let x=0;x<piece.shape[y].length;x++){
      if(piece.shape[y][x]){
        const px = piece.x + x;
        const py = piece.y + y;
        if(px < 0 || px >= COLS || py >= ROWS) return true;
        if(py >= 0 && matrix[py][px]) return true;
      }
    }
  }
  return false;
}
function merge(){
  current.shape.forEach((row,y)=>{
    row.forEach((val,x)=>{
      if(val){
        const gx = current.x + x;
        const gy = current.y + y;
        if(gy >= 0) grid[gy][gx] = current.color;
      }
    });
  });
}

/////////////////////////////////////////////////
// Rotation
function rotate(shape, dir){
  const N = shape.length, M = shape[0].length;
  const result = Array.from({length: M}, ()=>new Array(N).fill(0));
  for(let r=0;r<N;r++) for(let c=0;c<M;c++) result[c][r] = shape[r][c];
  if(dir>0) result.forEach(row=>row.reverse()); else result.reverse();
  return result;
}

/////////////////////////////////////////////////
// Game actions
function playerMove(dir){
  if(!current || gameOver) return;
  current.x += dir;
  if(collide(grid,current)) current.x -= dir;
}
function playerRotate(){
  if(!current || gameOver) return;
  const old = current.shape;
  current.shape = rotate(current.shape, 1);
  const kicks = [0,-1,1,-2,2];
  for(let k of kicks){
    current.x += k;
    if(!collide(grid,current)){
      try{ sounds.rotate.play(); }catch(e){}
      return;
    }
    current.x -= k;
  }
  current.shape = old;
}
function playerDrop(){
  if(!current || gameOver) return;
  current.y++;
  if(collide(grid,current)){
    current.y--;
    merge();
    let highest = Infinity;
    current.shape.forEach((row,ry)=>{
      row.forEach((val,rx)=>{
        if(val){
          highest = Math.min(highest, current.y + ry);
        }
      });
    });
    if(highest < 0){
      gameOverHandler();
      return;
    }
    try{ sounds.drop.play(); }catch(e){}
    sweep();
    spawn();
  }
  dropCounter = 0;
}

/////////////////////////////////////////////////
// Sweep / scoring with animation
function sweep(){
  let rows = [];
  for(let y = ROWS-1; y>=0; y--){
    if(grid[y].every(cell => cell)){
      rows.push(y);
    }
  }
  if(rows.length){
    clearingRows = rows;
    clearAnimTime = 500; // 0.5s flash
    score += rows.length * rows.length * 100;
    if(scoreEl) scoreEl.textContent = 'Score: ' + score;
    try{ sounds.line.play(); }catch(e){}
    dropInterval = Math.max(100, dropInterval - rows.length * 10);
  }
}

/////////////////////////////////////////////////
// Spawn / reset / gameOverHandler
function spawn(){
  current = nextPiece || newPiece(pickPiece());
  nextPiece = newPiece(pickPiece());
  drawPreview(nextPiece);
  if(collide(grid,current)){
    gameOverHandler();
  }
}
function reset(){
  grid = createMatrix(COLS, ROWS);
  score = 0;
  dropInterval = 700;
  gameOver = false;
  paused = false;
  current = null;
  nextPiece = null;
  dropCounter = 0;
  if(scoreEl) scoreEl.textContent = 'Score: ' + score;
  if(gameOverEl) gameOverEl.classList.add('hidden');
  spawn();
}

function gameOverHandler(){
  running = false;
  gameOver = true;
  if(bgMusic && !bgMusic.paused) try{ bgMusic.pause(); }catch(e){}
  try {
    sounds.gameover.currentTime = 0;
    sounds.gameover.play();
    sounds.gameover.onended = () => {
      if(!musicMuted && bgMusic) try{ bgMusic.play(); }catch(e){}
    };
  } catch(e){}
  if(score > highscore){
    highscore = score;
    localStorage.setItem('tetrisHighscore', String(highscore));
    if(highscoreValue) highscoreValue.textContent = highscore;
  }
  grid = createMatrix(COLS, ROWS);
  current = null;
  draw();
  if(gameOverEl) gameOverEl.classList.remove('hidden');
}

/////////////////////////////////////////////////
// Main loop
function update(time = 0){
  if(!running){ lastTime = time; return; }
  const delta = time - lastTime;
  lastTime = time;
  dropCounter += delta;
  if(dropCounter > dropInterval) playerDrop();
  draw();

  // NEW: handle row removal after flash
  if(clearingRows.length){
    clearAnimTime -= delta;
    if(clearAnimTime <= 0){
      clearingRows.forEach(y=>{
        grid.splice(y,1);
        grid.unshift(new Array(COLS).fill(0));
      });
      clearingRows = [];
    }
  }

  requestAnimationFrame(update);
}

/////////////////////////////////////////////////
// Input handlers (keyboard)
document.addEventListener('keydown', (e)=>{
  if(gameOver) return;
  if(paused) return;
  const key = e.key.toLowerCase();
  if(key === 'a') playerMove(-1);
  else if(key === 'd') playerMove(1);
  else if(key === 's') playerDrop();
  else if(key === 'w' || e.code === 'Space') playerRotate();
  draw();
});

/////////////////////////////////////////////////
// Pause / Restart
if(pauseBtn){
  pauseBtn.addEventListener('click', ()=>{
    if(gameOver) return;
    paused = !paused;
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
    if(!paused){
      lastTime = performance.now();
      update();
    }
  });
}
if (restartBtn) {
  restartBtn.addEventListener('click', () => {
    if (gameOverEl) gameOverEl.classList.add('hidden');
    reset();
    running = true;
    paused = false;
    lastTime = performance.now();
    if(!musicMuted && bgMusic && bgMusic.paused){
      try{ bgMusic.play(); }catch(e){}
    }
    update();
  });
}

/////////////////////////////////////////////////
// Music toggle
if(musicBtn){
  musicBtn.addEventListener('click', ()=>{
    if(!bgMusic) return;
    if(musicMuted){
      musicMuted = false;
      try{ bgMusic.play(); }catch(e){}
      musicBtn.textContent = 'Mute Music';
    } else {
      musicMuted = true;
      try{ bgMusic.pause(); }catch(e){}
      musicBtn.textContent = 'Unmute Music';
    }
  });
}

/////////////////////////////////////////////////
// Start / overlays / highscore UI
if (playBtn) {
  playBtn.addEventListener("click", () => {
    startScreen.classList.add("hidden");
    gameUI.classList.remove("hidden");
    reset();
    running = true;
    lastTime = performance.now();
    update();
    if (!musicMuted && bgMusic) {
      try { bgMusic.currentTime = 0; bgMusic.play(); } catch (e) {}
    }
  });
}

if (instructionsBtn && instructionsScreen) {
  instructionsBtn.addEventListener("click", () => {
    startScreen.classList.add("hidden");
    instructionsScreen.classList.remove("hidden");
  });
}
if (backInstructionsBtn) {
  backInstructionsBtn.addEventListener("click", () => {
    instructionsScreen.classList.add("hidden");
    startScreen.classList.remove("hidden");
  });
}

if (highscoreBtn && highscoreScreen) {
  highscoreBtn.addEventListener("click", () => {
    startScreen.classList.add("hidden");
    highscoreScreen.classList.remove("hidden");
  });
}
if (backHighscoreBtn) {
  backHighscoreBtn.addEventListener("click", () => {
    highscoreScreen.classList.add("hidden");
    startScreen.classList.remove("hidden");
  });
}

/////////////////////////////////////////////////
// Touch (swipe/tap)
let touchStartX = 0, touchStartY = 0, touchStartTime = 0;
const TAP_MAX_DISTANCE = 12;
const TAP_MAX_TIME = 250;
const SWIPE_MIN_DISTANCE = 20;
const gameWrap = document.getElementById('game-wrap') || canvas.parentElement;

function handleTouchStart(evt){
  const t = (evt.touches && evt.touches[0]) || evt;
  touchStartX = t.clientX; touchStartY = t.clientY; touchStartTime = Date.now();
}
function handleTouchEnd(evt){
  if(gameOver || paused) return;
  const t = (evt.changedTouches && evt.changedTouches[0]) || evt;
  const dx = t.clientX - touchStartX;
  const dy = t.clientY - touchStartY;
  const dt = Date.now() - touchStartTime;
  if(Math.hypot(dx,dy) <= TAP_MAX_DISTANCE && dt <= TAP_MAX_TIME){
    playerRotate(); draw(); return;
  }
  if(Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > SWIPE_MIN_DISTANCE){
    if(dx < 0) playerMove(-1); else playerMove(1);
  } else if(Math.abs(dy) > SWIPE_MIN_DISTANCE){
    if(dy > 0) playerDrop();
  }
  draw();
}
if(gameWrap){
  gameWrap.addEventListener('touchstart', (e)=>{ e.preventDefault(); handleTouchStart(e); }, {passive:false});
  gameWrap.addEventListener('touchend',   (e)=>{ e.preventDefault(); handleTouchEnd(e); }, {passive:false});
  gameWrap.addEventListener('pointerdown', (e)=>{ if(e.pointerType === 'touch') handleTouchStart(e); });
  gameWrap.addEventListener('pointerup',   (e)=>{ if(e.pointerType === 'touch') handleTouchEnd(e); });
}

/////////////////////////////////////////////////
// Init (show start screen)
reset();
lastTime = performance.now();

document.addEventListener("DOMContentLoaded", () => {
  const startScreen = document.getElementById("start-screen");
  const instructionsScreen = document.getElementById("instructions-screen");
  const highscoreScreen = document.getElementById("highscore-screen");
  const gameUI = document.getElementById("game-ui");
  const playBtn = document.getElementById("playBtn");
  const instructionsBtn = document.getElementById("instructionsBtn");
  const highscoreBtn = document.getElementById("highscoreBtn");
  const backInstructionsBtn = document.getElementById("backInstructionsBtn");
  const backHighscoreBtn = document.getElementById("backHighscoreBtn");

  playBtn.addEventListener("click", () => {
    startScreen.classList.add("hidden");
    gameUI.classList.remove("hidden");
  });
  instructionsBtn.addEventListener("click", () => {
    startScreen.classList.add("hidden");
    instructionsScreen.classList.remove("hidden");
  });
  backInstructionsBtn.addEventListener("click", () => {
    instructionsScreen.classList.add("hidden");
    startScreen.classList.remove("hidden");
  });
  highscoreBtn.addEventListener("click", () => {
    startScreen.classList.add("hidden");
    highscoreScreen.classList.remove("hidden");
  });
});
