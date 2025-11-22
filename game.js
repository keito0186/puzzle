/**
 * Puzzle Game Logic
 * Implements a Match-3 style game with free-movement mechanics.
 */

// --- Configuration ---
const CONFIG = {
    ROWS: 6,
    COLS: 5,
    ORB_SIZE: 70, // Base size, will be calculated based on canvas size
    ORB_PADDING: 4,
    ANIMATION_SPEED: 0.2, // Speed factor for animations
    MOVE_TIME_LIMIT: 4000, // 4 seconds in ms
    COLORS: [
        { name: 'Fire', color: '#ff3300', type: 0 }, // Red (Deep Orange-Red)
        { name: 'Water', color: '#4444ff', type: 1 }, // Blue
        { name: 'Wood', color: '#44ff44', type: 2 }, // Green
        { name: 'Light', color: '#ffff44', type: 3 }, // Yellow
        { name: 'Dark', color: '#aa44ff', type: 4 }, // Purple
        { name: 'Heart', color: '#ff99cc', type: 5 }  // Pink (Light Pink)
    ]
};

// --- Game State ---
const STATE = {
    IDLE: 0,
    DRAGGING: 1,
    ANIMATING: 2, // Dropping, matching, etc.
    GAME_OVER: 3
};

class SoundManager {
    constructor() {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.enabled = true;
    }

    resume() {
        if (this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
    }

    playTone(freq, type, duration, vol = 0.1) {
        if (!this.enabled) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
        gain.gain.setValueAtTime(vol, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + duration);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + duration);
    }

    playSwap() {
        // Tick sound
        this.playTone(600, 'triangle', 0.05, 0.03);
    }

    playMatch() {
        // Chime
        this.playTone(880, 'sine', 0.3, 0.1);
        setTimeout(() => this.playTone(1100, 'sine', 0.3, 0.1), 100);
    }

    playCombo(count) {
        // Ascending scale
        const baseFreq = 440;
        const scale = [0, 2, 4, 5, 7, 9, 11, 12]; // Major scale intervals
        const noteIndex = (count - 1) % scale.length;
        const octave = Math.floor((count - 1) / scale.length);
        const semitone = scale[noteIndex] + (octave * 12);
        const freq = baseFreq * Math.pow(2, semitone / 12);

        this.playTone(freq, 'sine', 0.4, 0.15);
    }
}

class Game {
    constructor() {
        this.canvas = document.getElementById('game-canvas');
        this.ctx = this.canvas.getContext('2d');
        this.timerBar = document.getElementById('timer-bar');
        this.comboDisplay = document.getElementById('combo-count');

        // Grid State: 2D array of Orb objects
        this.grid = [];
        this.width = 0;
        this.height = 0;
        this.orbRadius = 0;

        // Interaction State
        this.state = STATE.IDLE;
        this.dragStart = null; // {x, y}
        this.dragOrb = null;   // The orb currently being dragged
        this.dragOrbOrigin = null; // {r, c} original position before swap
        this.pointerPos = { x: 0, y: 0 };

        // Timer State
        this.moveStartTime = 0;
        this.remainingTime = CONFIG.MOVE_TIME_LIMIT;

        // Combo State
        this.combo = 0;

        // Animation Loop
        this.lastTime = 0;
        this.animations = []; // List of active animations

        this.soundManager = new SoundManager();

        this.init();
    }

    init() {
        this.resize();
        this.createGrid();
        this.bindEvents();
        requestAnimationFrame((t) => this.loop(t));
    }

    resize() {
        // Calculate canvas size based on Orb Size and Grid
        // We want it to fit nicely.
        // Let's fix the width to something reasonable or responsive.
        // For this prototype, we'll set fixed dimensions based on config.

        // Determine orb size based on window size to be responsive-ish
        const maxWidth = window.innerWidth - 40;
        const maxHeight = window.innerHeight - 200;

        const rawOrbWidth = Math.floor(maxWidth / CONFIG.COLS);
        const rawOrbHeight = Math.floor(maxHeight / CONFIG.ROWS);
        const size = Math.min(rawOrbWidth, rawOrbHeight, 80); // Max 80px

        this.cellSize = size;
        this.orbRadius = (this.cellSize / 2) - CONFIG.ORB_PADDING;

        this.width = this.cellSize * CONFIG.COLS;
        this.height = this.cellSize * CONFIG.ROWS;

        this.canvas.width = this.width;
        this.canvas.height = this.height;

        // Handle High DPI displays
        const dpr = window.devicePixelRatio || 1;
        this.canvas.style.width = `${this.width}px`;
        this.canvas.style.height = `${this.height}px`;
        this.canvas.width = this.width * dpr;
        this.canvas.height = this.height * dpr;
        this.ctx.scale(dpr, dpr);
    }

    createGrid() {
        this.grid = [];
        for (let r = 0; r < CONFIG.ROWS; r++) {
            const row = [];
            for (let c = 0; c < CONFIG.COLS; c++) {
                row.push(this.createRandomOrb(r, c));
            }
            this.grid.push(row);
        }

        // Initial check to prevent pre-matched board? 
        // For simplicity, we allow it and just let the user play, 
        // or we could clear matches initially. Let's clear initial matches.
        this.resolveMatches(true);
    }

    createRandomOrb(r, c) {
        const type = Math.floor(Math.random() * CONFIG.COLORS.length);
        return {
            type: type,
            r: r,
            c: c,
            x: c * this.cellSize + this.cellSize / 2, // Visual X
            y: r * this.cellSize + this.cellSize / 2, // Visual Y
            scale: 1,
            alpha: 1,
            isMatched: false
        };
    }

    bindEvents() {
        const start = (e) => this.handleInputStart(e);
        const move = (e) => this.handleInputMove(e);
        const end = (e) => this.handleInputEnd(e);

        this.canvas.addEventListener('mousedown', start);
        this.canvas.addEventListener('mousemove', move);
        window.addEventListener('mouseup', end);

        this.canvas.addEventListener('touchstart', (e) => { e.preventDefault(); start(e.touches[0]); }, { passive: false });
        this.canvas.addEventListener('touchmove', (e) => { e.preventDefault(); move(e.touches[0]); }, { passive: false });
        window.addEventListener('touchend', end);
    }

    getPointerPos(e) {
        const rect = this.canvas.getBoundingClientRect();
        return {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top
        };
    }

    handleInputStart(e) {
        if (this.state === STATE.ANIMATING) return;

        const pos = this.getPointerPos(e);
        const c = Math.floor(pos.x / this.cellSize);
        const r = Math.floor(pos.y / this.cellSize);

        if (r >= 0 && r < CONFIG.ROWS && c >= 0 && c < CONFIG.COLS) {
            this.state = STATE.DRAGGING;
            this.dragOrb = this.grid[r][c];
            this.dragOrbOrigin = { r, c };
            this.pointerPos = pos;

            this.soundManager.resume(); // Ensure audio context is running

            // Calculate offset so orb doesn't jump to mouse center
            this.dragOffset = {
                x: this.dragOrb.x - pos.x,
                y: this.dragOrb.y - pos.y
            };

            // Start Timer
            this.moveStartTime = Date.now();
            this.remainingTime = CONFIG.MOVE_TIME_LIMIT;
            this.combo = 0;
            this.updateComboUI();
        }
    }

    handleInputMove(e) {
        if (this.state !== STATE.DRAGGING) return;

        const pos = this.getPointerPos(e);
        this.pointerPos = pos;

        // Update Timer
        const elapsed = Date.now() - this.moveStartTime;
        this.remainingTime = Math.max(0, CONFIG.MOVE_TIME_LIMIT - elapsed);

        if (this.remainingTime <= 0) {
            this.handleInputEnd();
            return;
        }

        // Logic for swapping
        // Use the orb's center position, not the mouse pointer, for smoother feel
        const orbX = pos.x + this.dragOffset.x;
        const orbY = pos.y + this.dragOffset.y;

        // Update visual position of the dragged orb
        this.dragOrb.x = orbX;
        this.dragOrb.y = orbY;

        const c = Math.floor(orbX / this.cellSize);
        const r = Math.floor(orbY / this.cellSize);

        // Clamp grid coords
        const targetR = Math.max(0, Math.min(CONFIG.ROWS - 1, r));
        const targetC = Math.max(0, Math.min(CONFIG.COLS - 1, c));

        // If we moved to a new cell
        if (targetR !== this.dragOrb.r || targetC !== this.dragOrb.c) {
            // Check distance to center of target cell to prevent accidental diagonal swaps
            // or jitter at edges.
            const targetCenterX = targetC * this.cellSize + this.cellSize / 2;
            const targetCenterY = targetR * this.cellSize + this.cellSize / 2;
            const dist = Math.hypot(orbX - targetCenterX, orbY - targetCenterY);

            // Only swap if we are close enough to the center of the target cell
            // (e.g., within 60% of cell size)
            if (dist < this.cellSize * 0.6) {
                this.swapOrbs(this.dragOrb, this.grid[targetR][targetC]);
            }
        }
    }

    handleInputEnd(e) {
        if (this.state !== STATE.DRAGGING) return;

        this.state = STATE.ANIMATING; // Lock input
        this.dragOrb = null;
        this.remainingTime = CONFIG.MOVE_TIME_LIMIT; // Reset visual timer

        // Snap everyone to grid visually
        this.grid.forEach(row => row.forEach(orb => {
            orb.x = orb.c * this.cellSize + this.cellSize / 2;
            orb.y = orb.r * this.cellSize + this.cellSize / 2;
        }));

        // Start Match Evaluation
        this.resolveMatches();
    }

    swapOrbs(orbA, orbB) {
        // Swap in grid array
        const tempR = orbA.r;
        const tempC = orbA.c;

        this.grid[orbA.r][orbA.c] = orbB;
        this.grid[orbB.r][orbB.c] = orbA;

        this.soundManager.playSwap();

        // Update internal coordinates
        orbA.r = orbB.r;
        orbA.c = orbB.c;

        orbB.r = tempR;
        orbB.c = tempC;
    }

    async resolveMatches(isInitial = false) {
        let hasMatches = true;
        let loopCount = 0;

        while (hasMatches) {
            const groups = this.findMatches(); // Now returns groups
            if (groups.length === 0) {
                hasMatches = false;
                break;
            }

            const allMatchedOrbs = [];
            groups.forEach(g => {
                allMatchedOrbs.push(...g.orbs);
                if (!isInitial) {
                    // Combo logic
                    this.combo++;

                    // 4+ Match Effect
                    if (g.orbs.length >= 4) {
                        this.triggerSpecialEffect(g);
                    }
                }
            });

            if (!isInitial) {
                this.soundManager.playMatch(); // Play match sound
                this.updateComboUI();
                await this.animateMatches(allMatchedOrbs);
            }

            this.removeOrbs(allMatchedOrbs);
            this.fillEmptySpaces();

            if (!isInitial) {
                await this.animateDrop();
            }

            loopCount++;
            if (loopCount > 20) break;
        }

        this.state = STATE.IDLE;
    }

    findMatches() {
        return this.findConnectedMatchGroups();
    }

    findConnectedMatchGroups() {
        const matchedOrbs = new Set();

        // 1. Identify all orbs that are part of a match
        // Horizontal
        for (let r = 0; r < CONFIG.ROWS; r++) {
            let matchLen = 1;
            for (let c = 1; c < CONFIG.COLS; c++) {
                if (this.grid[r][c].type !== -1 && this.grid[r][c].type === this.grid[r][c - 1].type) {
                    matchLen++;
                } else {
                    if (matchLen >= 3) {
                        for (let k = 0; k < matchLen; k++) matchedOrbs.add(this.grid[r][c - 1 - k]);
                    }
                    matchLen = 1;
                }
            }
            if (matchLen >= 3) {
                for (let k = 0; k < matchLen; k++) matchedOrbs.add(this.grid[r][CONFIG.COLS - 1 - k]);
            }
        }

        // Vertical
        for (let c = 0; c < CONFIG.COLS; c++) {
            let matchLen = 1;
            for (let r = 1; r < CONFIG.ROWS; r++) {
                if (this.grid[r][c].type !== -1 && this.grid[r][c].type === this.grid[r - 1][c].type) {
                    matchLen++;
                } else {
                    if (matchLen >= 3) {
                        for (let k = 0; k < matchLen; k++) matchedOrbs.add(this.grid[r - 1 - k][c]);
                    }
                    matchLen = 1;
                }
            }
            if (matchLen >= 3) {
                for (let k = 0; k < matchLen; k++) matchedOrbs.add(this.grid[CONFIG.ROWS - 1 - k][c]);
            }
        }

        // 2. Cluster into groups
        const groups = [];
        const visited = new Set();
        const list = Array.from(matchedOrbs);

        const getNeighbors = (orb) => {
            const n = [];
            const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
            dirs.forEach(([dr, dc]) => {
                const nr = orb.r + dr, nc = orb.c + dc;
                if (nr >= 0 && nr < CONFIG.ROWS && nc >= 0 && nc < CONFIG.COLS) {
                    const neighbor = this.grid[nr][nc];
                    if (matchedOrbs.has(neighbor) && neighbor.type === orb.type) {
                        n.push(neighbor);
                    }
                }
            });
            return n;
        };

        for (let orb of list) {
            if (!visited.has(orb)) {
                const group = [];
                const stack = [orb];
                visited.add(orb);
                while (stack.length) {
                    const curr = stack.pop();
                    group.push(curr);
                    const neighbors = getNeighbors(curr);
                    for (let n of neighbors) {
                        if (!visited.has(n)) {
                            visited.add(n);
                            stack.push(n);
                        }
                    }
                }
                groups.push({ type: orb.type, orbs: group });
            }
        }
        return groups;
    }

    triggerSpecialEffect(group) {
        // Center of the group
        let sumX = 0, sumY = 0;
        group.orbs.forEach(o => {
            sumX += o.x;
            sumY += o.y;
        });
        const cx = sumX / group.orbs.length;
        const cy = sumY / group.orbs.length;

        // Add a flash effect object to animations list
        this.animations.push({
            type: 'flash',
            x: cx,
            y: cy,
            life: 1.0,
            color: CONFIG.COLORS[group.type].color
        });
    }

    removeOrbs(matches) {
        matches.forEach(orb => {
            orb.type = -1; // Mark as empty
        });
    }

    fillEmptySpaces() {
        // Shift down
        for (let c = 0; c < CONFIG.COLS; c++) {
            let writeR = CONFIG.ROWS - 1;
            for (let r = CONFIG.ROWS - 1; r >= 0; r--) {
                if (this.grid[r][c].type !== -1) {
                    if (writeR !== r) {
                        // Move orb down
                        this.grid[writeR][c] = this.grid[r][c];
                        this.grid[writeR][c].r = writeR;
                        this.grid[r][c] = null; // Temp clear
                    }
                    writeR--;
                }
            }
            // Fill top with new orbs
            for (let r = writeR; r >= 0; r--) {
                this.grid[r][c] = this.createRandomOrb(r, c);
                // Set start Y above screen for drop animation
                this.grid[r][c].y = -this.cellSize * (writeR - r + 1);
            }
        }
    }

    animateMatches(matches) {
        return new Promise(resolve => {
            let progress = 0;
            const animate = () => {
                progress += 0.1;
                matches.forEach(orb => {
                    orb.scale = 1 - progress;
                    orb.alpha = 1 - progress;
                });
                if (progress < 1) {
                    requestAnimationFrame(animate);
                } else {
                    resolve();
                }
            };
            animate();
        });
    }

    animateDrop() {
        return new Promise(resolve => {
            let settled = false;
            const animate = () => {
                settled = true;
                this.grid.forEach(row => row.forEach(orb => {
                    const targetY = orb.r * this.cellSize + this.cellSize / 2;
                    const diff = targetY - orb.y;
                    if (Math.abs(diff) > 1) {
                        orb.y += diff * 0.2; // Ease in
                        settled = false;
                    } else {
                        orb.y = targetY;
                    }
                    // Reset visual props
                    orb.scale = 1;
                    orb.alpha = 1;
                }));

                if (!settled) {
                    requestAnimationFrame(animate);
                } else {
                    resolve();
                }
            };
            animate();
        });
    }

    updateComboUI() {
        this.comboDisplay.textContent = this.combo;
        this.comboDisplay.style.transform = 'scale(1.5)';
        if (this.combo > 0) this.soundManager.playCombo(this.combo);
        setTimeout(() => this.comboDisplay.style.transform = 'scale(1)', 150);
    }

    draw() {
        this.ctx.clearRect(0, 0, this.width, this.height);

        // Draw Grid Background (optional, for visual guide)
        this.ctx.strokeStyle = '#333';
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        for (let i = 0; i <= CONFIG.COLS; i++) {
            this.ctx.moveTo(i * this.cellSize, 0);
            this.ctx.lineTo(i * this.cellSize, this.height);
        }
        for (let i = 0; i <= CONFIG.ROWS; i++) {
            this.ctx.moveTo(0, i * this.cellSize);
            this.ctx.lineTo(this.width, i * this.cellSize);
        }
        this.ctx.stroke();

        // Draw Orbs
        // We draw non-dragged orbs first
        this.grid.forEach(row => row.forEach(orb => {
            if (orb !== this.dragOrb && orb.type !== -1) {
                // Lerp towards grid position if not dragging
                // (Simple lerp for smooth swap animation)
                const targetX = orb.c * this.cellSize + this.cellSize / 2;
                const targetY = orb.r * this.cellSize + this.cellSize / 2;

                // If animating drop, we use orb.y, else we lerp
                if (this.state !== STATE.ANIMATING) {
                    orb.x += (targetX - orb.x) * 0.3;
                    orb.y += (targetY - orb.y) * 0.3;
                }

                this.drawOrb(orb);
            }
        }));

        // Draw Dragged Orb on top
        if (this.dragOrb && this.state === STATE.DRAGGING) {
            // Position is already updated in handleInputMove
            // But we need to ensure it respects the offset logic we added?
            // handleInputMove updates dragOrb.x/y directly.
            this.drawOrb(this.dragOrb, true);
        }

        // Draw Effects
        this.drawEffects();
    }

    drawEffects() {
        for (let i = this.animations.length - 1; i >= 0; i--) {
            const anim = this.animations[i];
            if (anim.type === 'flash') {
                this.ctx.save();
                this.ctx.globalAlpha = anim.life;
                this.ctx.fillStyle = anim.color;
                this.ctx.beginPath();
                this.ctx.arc(anim.x, anim.y, this.cellSize * 2 * (2 - anim.life), 0, Math.PI * 2);
                this.ctx.fill();

                // Star burst
                this.ctx.strokeStyle = 'white';
                this.ctx.lineWidth = 2;
                this.ctx.beginPath();
                const r = this.cellSize * 1.5 * (2 - anim.life);
                for (let k = 0; k < 8; k++) {
                    const angle = k * Math.PI / 4;
                    this.ctx.moveTo(anim.x + Math.cos(angle) * r * 0.5, anim.y + Math.sin(angle) * r * 0.5);
                    this.ctx.lineTo(anim.x + Math.cos(angle) * r, anim.y + Math.sin(angle) * r);
                }
                this.ctx.stroke();

                this.ctx.restore();

                anim.life -= 0.05;
                if (anim.life <= 0) this.animations.splice(i, 1);
            }
        }
    }

    drawOrb(orb, isDragging = false) {
        const x = orb.x;
        const y = orb.y;
        const radius = this.orbRadius * (orb.scale || 1);
        const colorDef = CONFIG.COLORS[orb.type];

        this.ctx.save();
        this.ctx.globalAlpha = orb.alpha !== undefined ? orb.alpha : 1;

        // Translate to position first
        this.ctx.translate(x, y);

        if (isDragging) {
            this.ctx.shadowColor = 'white';
            this.ctx.shadowBlur = 20;
            this.ctx.scale(1.2, 1.2);
        }

        // Draw at (0,0)
        const grad = this.ctx.createRadialGradient(-radius / 3, -radius / 3, radius / 5, 0, 0, radius);
        grad.addColorStop(0, '#fff');
        grad.addColorStop(0.3, colorDef.color);
        grad.addColorStop(1, this.darken(colorDef.color, 40));

        this.ctx.fillStyle = grad;
        this.ctx.beginPath();
        this.ctx.arc(0, 0, radius, 0, Math.PI * 2);
        this.ctx.fill();

        // Inner highlight
        this.ctx.fillStyle = 'rgba(255,255,255,0.3)';
        this.ctx.beginPath();
        this.ctx.arc(-radius / 3, -radius / 3, radius / 4, 0, Math.PI * 2);
        this.ctx.fill();

        this.ctx.restore();
    }

    darken(hex, percent) {
        // Simple darken helper
        let num = parseInt(hex.replace("#", ""), 16),
            amt = Math.round(2.55 * percent),
            R = (num >> 16) - amt,
            B = (num >> 8 & 0x00FF) - amt,
            G = (num & 0x0000FF) - amt;
        return "#" + (0x1000000 + (R < 255 ? R < 1 ? 0 : R : 255) * 0x10000 + (B < 255 ? B < 1 ? 0 : B : 255) * 0x100 + (G < 255 ? G < 1 ? 0 : G : 255)).toString(16).slice(1);
    }

    loop(t) {
        // Timer UI update
        if (this.state === STATE.DRAGGING) {
            const pct = (this.remainingTime / CONFIG.MOVE_TIME_LIMIT) * 100;
            this.timerBar.style.width = `${pct}%`;
            // Color shift
            if (pct < 30) this.timerBar.style.background = '#f44336';
            else if (pct < 60) this.timerBar.style.background = '#ffeb3b';
            else this.timerBar.style.background = 'linear-gradient(90deg, #4caf50, #ffeb3b, #f44336)';
        } else {
            this.timerBar.style.width = '100%';
            this.timerBar.style.background = '#4caf50';
        }

        this.draw();
        requestAnimationFrame((t) => this.loop(t));
    }
}

// Start Game
window.onload = () => {
    new Game();
};
