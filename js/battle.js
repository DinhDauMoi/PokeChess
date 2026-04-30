/* ═══════════════════════════════════════════════════════
   PokeChess — Battle Engine
   Auto-combat simulation with animations
   ═══════════════════════════════════════════════════════ */

class BattleEngine {
    constructor(playerBoard, enemyBoard, playerSynergies, onUpdate, onEnd) {
        this.playerUnits = [];
        this.enemyUnits = [];
        this.onUpdate = onUpdate;
        this.onEnd = onEnd;
        this.running = false;
        this.elapsed = 0;
        this.events = []; // battle log events
        this.animFrame = null;
        this.lastTick = 0;
        this.TICK_RATE = 50; // ms per game tick
        this.BATTLE_GRID_ROWS = 6; // 3 rows per side
        this.battleContainer = null;

        this._initUnits(playerBoard, enemyBoard, playerSynergies);
    }

    _initUnits(playerBoard, enemyBoard, playerSynergies) {
        // Battle grid uses 3 rows per side (6 total) for tactical spacing
        // Player: rows 3-5 (front=3, mid=4, back=5)
        // Enemy:  rows 0-2 (front=2, mid=1, back=0)
        const BATTLE_HALF = 3; // rows per side in battle grid

        // Sort units by range: melee front, ranged back
        const placeUnits = (board, side) => {
            const units = [];
            for (let i = 0; i < board.length; i++) {
                const u = board[i];
                if (!u) continue;
                const col = i % BOARD_COLS;
                units.push({ unit: u, col });
            }

            // Sort: melee (range 1) first, then ranged
            units.sort((a, b) => a.unit.range - b.unit.range);

            const result = [];
            units.forEach((entry, idx) => {
                const { unit, col } = entry;
                let row;

                if (side === 'player') {
                    // Player side: row 3 = front (near center), row 4 = mid, row 5 = back
                    if (unit.range <= 1) {
                        row = BATTLE_HALF; // front row (closest to enemy)
                    } else if (unit.range === 2) {
                        row = BATTLE_HALF + 1; // mid row
                    } else {
                        row = BATTLE_HALF + 2; // back row (furthest from enemy)
                    }
                } else {
                    // Enemy side: row 2 = front, row 1 = mid, row 0 = back
                    if (unit.range <= 1) {
                        row = BATTLE_HALF - 1; // front row (closest to player)
                    } else if (unit.range === 2) {
                        row = BATTLE_HALF - 2; // mid row
                    } else {
                        row = 0; // back row (furthest from player)
                    }
                }

                const bu = this._makeBattleUnit(unit, col, row, side);
                result.push(bu);
            });

            return result;
        };

        this.playerUnits = placeUnits(playerBoard, 'player');
        this.enemyUnits = placeUnits(enemyBoard, 'enemy');

        // Apply synergy bonuses to BOTH sides (fair game!)
        if (playerSynergies) {
            Game.applySynergyBonuses(this.playerUnits, playerSynergies);
        }
        // Calculate and apply enemy synergies (skip for PvE — wild Pokémon have no synergies)
        if (!Game.isPvE) {
            const enemySynergies = Game.getActiveSynergies(enemyBoard);
            if (Object.keys(enemySynergies).length > 0) {
                Game.applySynergyBonuses(this.enemyUnits, enemySynergies);
            }
        }

        // Finalize stats
        [...this.playerUnits, ...this.enemyUnits].forEach(u => {
            const stats = Game.getUnitStats(u);
            // For player units, add augment bonuses on top of synergy
            const isPlayer = u.side === 'player';
            const augAtk = isPlayer ? Game.getAugmentBonus('atk') : 0;
            const augDef = isPlayer ? Game.getAugmentBonus('def') : 0;
            const augHp  = isPlayer ? Game.getAugmentBonus('hp')  : 0;
            const augSpd = isPlayer ? Game.getAugmentBonus('spd') : 0;

            u.maxHp = Math.round(stats.hp * (1 + (u._bonusHp || 0) + augHp));
            u.currentHp = u.maxHp;
            u.atk = Math.round(stats.atk * (1 + (u._bonusAtk || 0) + augAtk));
            u.def = Math.round(stats.def * (1 + (u._bonusDef || 0) + augDef));
            u.spd = stats.spd * (1 + (u._bonusSpd || 0) + augSpd);
            u.critChance = 0.1 + (u._bonusCrit || 0) + (isPlayer ? Game.getAugmentBonus('crit') : 0);
            u.dodgeChance = (u._bonusDodge || 0) + (isPlayer ? Game.getAugmentBonus('dodge') : 0);
            u.regen = (u._bonusRegen || 0) + (isPlayer ? Game.getAugmentBonus('regen') : 0);
            u.lifesteal = (u._bonusLifesteal || 0) + (isPlayer ? Game.getAugmentBonus('lifesteal') : 0);
            // Ice & Poison synergy flags (set by applySynergyBonuses)
            u.iceTier = u._iceTier || -1;      // -1 = no ice synergy
            u.poisonTier = u._poisonTier || -1; // -1 = no poison synergy
        });
    }

    _makeBattleUnit(unit, col, row, side) {
        return {
            ...unit,
            col, row,
            x: col, y: row,
            side,
            target: null,
            attackTimer: 0,
            dead: false,
            moving: false,
            attacking: false,
            // Status effects
            slowAmount: 0,    // % attack speed reduction
            slowTimer: 0,     // remaining slow duration
            poisonDps: 0,     // damage per second from poison
            poisonTimer: 0,   // remaining poison duration
            frozen: false,    // stun from freeze
            freezeTimer: 0,   // remaining freeze duration
            _totalDmg: 0,     // total damage dealt (for DPS meter)
            _bonusAtk: 0, _bonusDef: 0, _bonusHp: 0,
            _bonusSpd: 0, _bonusCrit: 0, _bonusDodge: 0,
            _bonusRegen: 0, _bonusLifesteal: 0,
        };
    }

    start(container) {
        this.battleContainer = container;
        this.running = true;
        this.lastTick = performance.now();
        this._renderInit();
        this.animFrame = requestAnimationFrame(t => this._loop(t));
    }

    stop() {
        this.running = false;
        if (this.animFrame) {
            cancelAnimationFrame(this.animFrame);
            this.animFrame = null;
        }
        // Clean up battle layer
        if (this.battleLayer) {
            this.battleLayer.remove();
            this.battleLayer = null;
        }
        this.battleContainer = null;
    }

    _loop(timestamp) {
        if (!this.running) return;

        const dt = timestamp - this.lastTick;
        if (dt >= this.TICK_RATE) {
            this.lastTick = timestamp;
            this.elapsed += this.TICK_RATE;
            this._tick();
        }

        // Don't render/queue if _tick stopped the engine
        if (!this.running) return;

        this._render();
        this.animFrame = requestAnimationFrame(t => this._loop(t));
    }

    _tick() {
        const allUnits = [...this.playerUnits, ...this.enemyUnits].filter(u => !u.dead);
        const pAlive = this.playerUnits.filter(u => !u.dead);
        const eAlive = this.enemyUnits.filter(u => !u.dead);

        // Check win condition
        if (pAlive.length === 0 || eAlive.length === 0) {
            this.running = false;
            const playerWon = eAlive.length === 0;
            // Pass winner's surviving units for damage calculation
            const remaining = playerWon ? pAlive : eAlive;
            // Include all units for DPS meter
            const allPlayerUnits = [...this.playerUnits];
            const allEnemyUnits = [...this.enemyUnits];
            setTimeout(() => this.onEnd(playerWon, remaining, allPlayerUnits, allEnemyUnits), 600);
            return;
        }

        allUnits.forEach(unit => {
            // ── Status effect timers ──
            const tickSec = this.TICK_RATE / 1000;

            // Freeze (stun)
            if (unit.frozen) {
                unit.freezeTimer -= tickSec;
                if (unit.freezeTimer <= 0) {
                    unit.frozen = false;
                    unit.freezeTimer = 0;
                }
                return; // Frozen units skip their turn entirely
            }

            // Slow timer decay
            if (unit.slowTimer > 0) {
                unit.slowTimer -= tickSec;
                if (unit.slowTimer <= 0) {
                    unit.slowAmount = 0;
                    unit.slowTimer = 0;
                }
            }

            // Poison DoT
            if (unit.poisonTimer > 0) {
                unit.poisonTimer -= tickSec;
                const poisonDmg = unit.poisonDps * tickSec;
                unit.currentHp -= poisonDmg;
                if (unit.currentHp <= 0) {
                    unit.currentHp = 0;
                    unit.dead = true;
                    this._addEvent(unit, '☠️', '#A040A0');
                    this._spawnDeathVFX(unit);
                    return;
                }
                if (unit.poisonTimer <= 0) {
                    unit.poisonDps = 0;
                    unit.poisonTimer = 0;
                }
            }

            // Regen (reduced by poison anti-heal)
            if (unit.regen > 0) {
                const regenMult = unit.poisonTimer > 0 ? 0.5 : 1.0; // Poison reduces healing
                unit.currentHp = Math.min(unit.maxHp,
                    unit.currentHp + unit.maxHp * unit.regen * tickSec * regenMult);
            }

            // Find target
            const enemies = unit.side === 'player' ? eAlive : pAlive;
            if (!unit.target || unit.target.dead) {
                unit.target = this._findTarget(unit, enemies);
            }

            if (!unit.target) return;

            const dist = this._distance(unit, unit.target);

            if (dist <= unit.range + 0.5) {
                // In range — attack (apply slow reduction to attack speed)
                unit.moving = false;
                unit.attackTimer += tickSec;
                const effectiveSpd = unit.spd * (1 - (unit.slowAmount || 0));
                const attackInterval = 1.0 / Math.max(0.1, effectiveSpd);

                if (unit.attackTimer >= attackInterval) {
                    unit.attackTimer = 0;
                    this._attack(unit, unit.target);
                }
            } else {
                // Move toward target (slow also reduces movement)
                unit.moving = true;
                const moveMult = 1 - (unit.slowAmount || 0) * 0.5;
                const speed = 2.0 * tickSec * Math.max(0.3, moveMult);
                const dx = unit.target.x - unit.x;
                const dy = unit.target.y - unit.y;
                const d = Math.sqrt(dx * dx + dy * dy);
                if (d > 0) {
                    unit.x += (dx / d) * speed;
                    unit.y += (dy / d) * speed;
                }
            }
        });
    }

    _findTarget(unit, enemies) {
        if (enemies.length === 0) return null;
        let nearest = null;
        let nearDist = Infinity;
        for (const e of enemies) {
            const d = this._distance(unit, e);
            if (d < nearDist) { nearDist = d; nearest = e; }
        }
        return nearest;
    }

    _distance(a, b) {
        return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
    }

    _attack(attacker, defender) {
        attacker.attacking = true;
        setTimeout(() => { attacker.attacking = false; }, 200);

        // Spawn type-based attack VFX
        this._spawnAttackVFX(attacker, defender);

        // Dodge check
        if (Math.random() < defender.dodgeChance) {
            this._addEvent(defender, 'DODGE', '#87CEEB');
            return;
        }

        // Calculate damage
        let dmg = calcTypeDamage(attacker.atk, attacker.types, defender.types);

        // Defense reduction
        dmg = Math.max(1, Math.round(dmg * (100 / (100 + defender.def))));

        // Critical hit
        const isCrit = Math.random() < attacker.critChance;
        if (isCrit) dmg = Math.round(dmg * 1.5);

        defender.currentHp -= dmg;
        attacker._totalDmg += dmg;

        // Lifesteal
        if (attacker.lifesteal > 0) {
            attacker.currentHp = Math.min(attacker.maxHp,
                attacker.currentHp + dmg * attacker.lifesteal);
        }

        // Events
        this._addEvent(defender, isCrit ? `${dmg}!` : `${dmg}`, isCrit ? '#FFD700' : '#ff4444');

        // ── Ice Synergy: Slow on hit ──
        if (attacker.iceTier >= 0) {
            const slowPct = [0.25, 0.40][attacker.iceTier] || 0.40;
            defender.slowAmount = Math.max(defender.slowAmount || 0, slowPct);
            defender.slowTimer = 2.5; // 2.5 second slow
            // Tier 1: Freeze on crit (1.5s stun)
            if (attacker.iceTier >= 1 && isCrit && !defender.frozen) {
                defender.frozen = true;
                defender.freezeTimer = 1.5;
                this._addEvent(defender, '❄️', '#98D8D8');
            }
        }

        // ── Poison Synergy: DoT on hit ──
        if (attacker.poisonTier >= 0) {
            const dotPct = [0.03, 0.04, 0.06][attacker.poisonTier] || 0.06;
            defender.poisonDps = defender.maxHp * dotPct;
            defender.poisonTimer = 3.0; // 3 second poison
            this._addEvent(defender, '☠️', '#A040A0');
        }

        if (defender.currentHp <= 0) {
            defender.currentHp = 0;
            defender.dead = true;
            this._addEvent(defender, '💀', '#ff0000');
            this._spawnDeathVFX(defender);
        }
    }

    // ── Type-based Attack VFX ──
    static TYPE_VFX = {
        fire:     { particles: ['🔥','🔥','💥','✨'], color: '#FF6B35', trail: true },
        water:    { particles: ['💧','💧','🌊','💦'], color: '#4A90D9', trail: true },
        grass:    { particles: ['🍃','🌿','🍀','✨'], color: '#4CAF50', trail: true },
        electric: { particles: ['⚡','⚡','💛','✨'], color: '#F7D02C', trail: false },
        psychic:  { particles: ['🔮','💜','✨','🌀'], color: '#F85888', trail: true },
        dark:     { particles: ['🌑','💀','🖤','✨'], color: '#705848', trail: false },
        dragon:   { particles: ['🐉','💥','🔥','⭐'], color: '#7038F8', trail: true },
        ice:      { particles: ['❄️','❄️','💎','✨'], color: '#98D8D8', trail: true },
        ghost:    { particles: ['👻','💜','🌀','✨'], color: '#705898', trail: false },
        fighting: { particles: ['👊','💥','💢','⭐'], color: '#C03028', trail: false },
        fairy:    { particles: ['✨','💖','🌸','⭐'], color: '#EE99AC', trail: true },
        normal:   { particles: ['💥','⭐','✨','💫'], color: '#A8A878', trail: false },
        rock:     { particles: ['🪨','💥','🗿','✨'], color: '#B8A038', trail: false },
        bug:      { particles: ['🐛','🍃','💚','✨'], color: '#A8B820', trail: true },
        flying:   { particles: ['🌪️','💨','🪶','✨'], color: '#A890F0', trail: true },
        poison:   { particles: ['☠️','💜','🟣','✨'], color: '#A040A0', trail: true },
        ground:   { particles: ['🌍','💥','🪨','✨'], color: '#E0C068', trail: false },
        steel:    { particles: ['⚔️','🛡️','✨','💥'], color: '#B8B8D0', trail: false },
    };

    _spawnAttackVFX(attacker, defender) {
        if (!this.battleLayer || !this.battleContainer) return;

        const type = attacker.types[0] || 'normal';
        const vfx = BattleEngine.TYPE_VFX[type] || BattleEngine.TYPE_VFX.normal;

        const cellW = this.battleContainer.clientWidth / BOARD_COLS;
        const cellH = this.battleContainer.clientHeight / (this.BATTLE_GRID_ROWS);

        const startX = attacker.x * cellW + cellW / 2;
        const startY = attacker.y * cellH + cellH / 2;
        const endX = defender.x * cellW + cellW / 2;
        const endY = defender.y * cellH + cellH / 2;

        // Spawn 3-5 particles
        const count = 3 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; i++) {
            const particle = document.createElement('div');
            particle.className = 'atk-particle';
            particle.textContent = vfx.particles[Math.floor(Math.random() * vfx.particles.length)];
            particle.style.setProperty('--vfx-color', vfx.color);

            // Stagger start
            const delay = i * 60;
            const duration = 350 + Math.random() * 200;

            // Randomize path slightly
            const spreadX = (Math.random() - 0.5) * cellW * 0.6;
            const spreadY = (Math.random() - 0.5) * cellH * 0.6;

            particle.style.left = `${startX}px`;
            particle.style.top = `${startY}px`;
            particle.style.setProperty('--end-x', `${endX + spreadX - startX}px`);
            particle.style.setProperty('--end-y', `${endY + spreadY - startY}px`);
            particle.style.animationDuration = `${duration}ms`;
            particle.style.animationDelay = `${delay}ms`;

            this.battleLayer.appendChild(particle);

            // Trail particles for certain types
            if (vfx.trail && i < 2) {
                setTimeout(() => {
                    const trail = document.createElement('div');
                    trail.className = 'atk-trail';
                    trail.style.left = `${startX + (endX - startX) * 0.4}px`;
                    trail.style.top = `${startY + (endY - startY) * 0.4}px`;
                    trail.style.setProperty('--vfx-color', vfx.color);
                    this.battleLayer.appendChild(trail);
                    setTimeout(() => trail.remove(), 400);
                }, delay + duration * 0.4);
            }

            // Remove after animation
            setTimeout(() => particle.remove(), delay + duration + 50);
        }

        // Impact burst at defender
        setTimeout(() => {
            const burst = document.createElement('div');
            burst.className = 'atk-burst';
            burst.textContent = vfx.particles[0];
            burst.style.left = `${endX}px`;
            burst.style.top = `${endY}px`;
            burst.style.setProperty('--vfx-color', vfx.color);
            this.battleLayer.appendChild(burst);
            setTimeout(() => burst.remove(), 500);
        }, count * 60 + 300);
    }

    _spawnDeathVFX(unit) {
        if (!this.battleLayer || !this.battleContainer) return;

        const cellW = this.battleContainer.clientWidth / BOARD_COLS;
        const cellH = this.battleContainer.clientHeight / (this.BATTLE_GRID_ROWS);
        const cx = unit.x * cellW + cellW / 2;
        const cy = unit.y * cellH + cellH / 2;

        // Scatter particles outward
        for (let i = 0; i < 8; i++) {
            const p = document.createElement('div');
            p.className = 'death-particle';
            const angle = (i / 8) * Math.PI * 2;
            const dist = 30 + Math.random() * 40;
            p.textContent = ['💥','⭐','✨','💫'][Math.floor(Math.random() * 4)];
            p.style.left = `${cx}px`;
            p.style.top = `${cy}px`;
            p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
            p.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
            this.battleLayer.appendChild(p);
            setTimeout(() => p.remove(), 600);
        }
    }

    _addEvent(unit, text, color) {
        this.events.push({
            x: unit.x, y: unit.y,
            text, color,
            time: this.elapsed,
            duration: 800,
        });
    }

    // ── Rendering ──
    _renderInit() {
        if (!this.battleContainer) return;

        // Create a separate battle layer — don't destroy existing board grids
        this.battleLayer = document.createElement('div');
        this.battleLayer.className = 'battle-layer';
        this.battleLayer.style.cssText = 'position:absolute;inset:0;z-index:10;';
        this.battleContainer.appendChild(this.battleLayer);

        // Create unit elements inside battle layer
        [...this.playerUnits, ...this.enemyUnits].forEach(unit => {
            const el = document.createElement('div');
            el.className = `battle-unit ${unit.side}`;
            el.id = `bu-${unit.uid}`;
            el.innerHTML = `
                <div class="bu-hp-bar"><div class="bu-hp-fill"></div></div>
                <div class="bu-sprite-wrap">
                    <img src="${spriteURL(unit.id)}" 
                         onerror="this.src='${staticURL(unit.id)}'"
                         class="bu-sprite" draggable="false">
                </div>
                <div class="bu-stars">${'★'.repeat(unit.stars)}</div>
                <div class="bu-name">${unit.name}</div>
            `;
            el.style.setProperty('--type-color', TYPE_COLORS[unit.types[0]] || '#fff');
            this.battleLayer.appendChild(el);
        });
    }

    _render() {
        if (!this.battleContainer) return;
        const cellW = this.battleContainer.clientWidth / BOARD_COLS;
        const cellH = this.battleContainer.clientHeight / (this.BATTLE_GRID_ROWS);

        [...this.playerUnits, ...this.enemyUnits].forEach(unit => {
            const el = document.getElementById(`bu-${unit.uid}`);
            if (!el) return;

            if (unit.dead) {
                el.style.opacity = '0';
                el.style.transform = 'scale(0.3)';
                return;
            }

            const px = unit.x * cellW + cellW / 2;
            const py = unit.y * cellH + cellH / 2;
            el.style.left = `${px}px`;
            el.style.top = `${py}px`;

            // HP bar — blue for player, red for enemy
            const hpFill = el.querySelector('.bu-hp-fill');
            const pct = unit.currentHp / unit.maxHp;
            hpFill.style.width = `${pct * 100}%`;
            if (unit.side === 'player') {
                hpFill.style.background = pct > 0.5 ? '#4CAF50' : pct > 0.25 ? '#FF9800' : '#F44336';
            } else {
                hpFill.style.background = pct > 0.5 ? '#e53935' : pct > 0.25 ? '#c62828' : '#b71c1c';
            }

            // Attack animation
            if (unit.attacking) {
                el.classList.add('attacking');
            } else {
                el.classList.remove('attacking');
            }
        });

        // Render floating damage numbers
        const now = this.elapsed;
        this.events = this.events.filter(ev => {
            const age = now - ev.time;
            if (age > ev.duration) return false;

            // Create floating text if not exists
            let fel = document.getElementById(`fe-${ev.time}-${ev.text}`);
            if (!fel) {
                fel = document.createElement('div');
                fel.className = 'floating-text';
                fel.id = `fe-${ev.time}-${ev.text}`;
                fel.textContent = ev.text;
                fel.style.color = ev.color;
                this.battleLayer.appendChild(fel);
            }

            const px = ev.x * (this.battleContainer.clientWidth / BOARD_COLS) +
                       (this.battleContainer.clientWidth / BOARD_COLS) / 2;
            const py = ev.y * (this.battleContainer.clientHeight / (this.BATTLE_GRID_ROWS)) +
                       (this.battleContainer.clientHeight / (this.BATTLE_GRID_ROWS)) / 2;
            const yOff = (age / ev.duration) * 60;
            const opacity = 1 - (age / ev.duration);

            fel.style.left = `${px}px`;
            fel.style.top = `${py - yOff}px`;
            fel.style.opacity = opacity;
            return true;
        });

        // Clean up old floating texts
        this.battleLayer.querySelectorAll('.floating-text').forEach(el => {
            if (parseFloat(el.style.opacity) <= 0.01) el.remove();
        });
    }
}
