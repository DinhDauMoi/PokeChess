/* ═══════════════════════════════════════════════════════
   PokeChess — Game Engine
   State management, economy, shop, rounds, AI
   ═══════════════════════════════════════════════════════ */

const BOARD_COLS = 7;
const BOARD_ROWS = 2;
const BENCH_SIZE = 9;
const SHOP_SIZE = 5;
const PLANNING_TIME = 30;
const BASE_GOLD = 5;

// ── Spinner Reward Rounds ──
const SPINNER_ROUNDS = [[2,1], [3,2], [4,2], [5,2]];
const SPINNER_PRIZES = [
    { gold: 3,  color:'#607D8B', weight:25 },
    { gold: 5,  color:'#4CAF50', weight:22 },
    { gold: 8,  color:'#2196F3', weight:18 },
    { gold: 10, color:'#9C27B0', weight:15 },
    { gold: 15, color:'#FF5722', weight:10 },
    { gold: 20, color:'#FF9800', weight:7  },
    { gold: 30, color:'#FFD700', weight:3  },
];

// ── Game State ──
const Game = {
    round: 1,
    stage: 1, // 1-based, resets each "set" of rounds
    phase: 'planning', // 'planning' | 'battle' | 'result'
    player: null,
    opponents: [],
    currentOpponent: null,
    pool: {},       // { pokemonId: remainingCount }
    shop: [],       // array of 5 pokemon templates (or null if bought)
    shopLocked: false,
    timer: PLANNING_TIME,
    timerInterval: null,
    battleEngine: null,
    gameOver: false,
    streak: 0,      // positive = wins, negative = losses
    pendingStarUps: [], // deferred star-ups during battle

    // ── Initialize ──
    init() {
        this.pool = {};
        POKEMON_POOL.forEach(p => { this.pool[p.id] = p.poolSize; });

        this.player = this.createPlayer('You', false, 25); // Pikachu avatar
        // Bot trainers with signature Pokemon avatars
        const botProfiles = [
            { name: 'Red',    avatar: 6   }, // Charizard
            { name: 'Blue',   avatar: 9   }, // Blastoise
            { name: 'Cynthia', avatar: 445 }, // Garchomp
            { name: 'Lance',  avatar: 149 }, // Dragonite
            { name: 'Steven', avatar: 376 }, // Metagross
            { name: 'Misty',  avatar: 121 }, // Starmie
            { name: 'Brock',  avatar: 95  }, // Onix
        ];
        this.opponents = [];
        for (let i = 0; i < 7; i++) {
            this.opponents.push(this.createPlayer(botProfiles[i].name, true, botProfiles[i].avatar));
        }

        // Stage-Round system (TFT-style: 1-1, 1-2, ..., 2-1, 2-2, ...)
        this.stage = 1;
        this.stageRound = 1;
        this.totalRound = 1;   // internal counter for scaling

        this.phase = 'planning';
        this.streak = 0;
        this.gameOver = false;
        this.shopLocked = false;
        this.playerAugments = [];
        this.isPvE = false;
        this._lastPvEGold = 0;

        // Pairing & spectate
        this.currentPairings = []; // [{a, b, result}]
        this.currentOpponent = null;
        this.viewingPlayer = null; // for spectate mode

        // Give starting gold
        this.player.gold = 3;
        this.player.level = 1;
        this.player.xp = 0;

        // Roll initial shop
        this.rollShop();
    },

    createPlayer(name, isAI, avatarId) {
        return {
            name,
            isAI,
            avatarId: avatarId || 25, // default Pikachu
            hp: 100,
            gold: 0,
            level: 1,
            xp: 0,
            board: new Array(BOARD_ROWS * BOARD_COLS).fill(null),
            bench: new Array(BENCH_SIZE).fill(null),
            alive: true,
        };
    },

    // ── Create a unit instance from pool template ──
    createUnit(template) {
        return {
            uid: uuid(),
            id: template.id,
            name: template.name,
            types: [...template.types],
            cost: template.cost,
            stars: 1,
            baseHp: template.hp,
            baseAtk: template.atk,
            baseDef: template.def,
            baseSpd: template.spd,
            range: template.range,
            // Battle state (set during battle)
            currentHp: 0,
            maxHp: 0,
            atk: 0,
            def: 0,
            spd: 0,
            mana: 0,
            maxMana: 100,
            x: 0, y: 0,
            target: null,
            attackTimer: 0,
            dead: false,
        };
    },

    // ── Get effective stats (with star scaling) ──
    getUnitStats(unit) {
        const m = STAR_MULT[unit.stars] || STAR_MULT[1];
        return {
            hp:  Math.round(unit.baseHp * m.hp),
            atk: Math.round(unit.baseAtk * m.atk),
            def: Math.round(unit.baseDef * m.def),
            spd: unit.baseSpd,
        };
    },

    // ── Economy (TFT rules) ──
    getIncome() {
        // Base: +5 gold per round (from stage 2+)
        const base = this.stage >= 2 ? BASE_GOLD : 3;
        // Interest: +1 per 10 gold (max +5, or +7 with Interest+ augment)
        const interestCap = 5 + this.getAugmentBonus('interest');
        const interest = Math.min(interestCap, Math.floor(this.player.gold / 10));
        // Streak bonus: 2=+1, 3-4=+2, 5+=+3
        const absStreak = Math.abs(this.streak);
        let streakBonus = 0;
        if (absStreak >= 5) streakBonus = 3;
        else if (absStreak >= 3) streakBonus = 2;
        else if (absStreak >= 2) streakBonus = 1;
        // Augment bonus (Gold Rush)
        const augmentGold = this.getAugmentBonus('income');
        return base + interest + streakBonus + augmentGold;
    },

    // ── Damage Calculation (stage-based) ──
    // Stage 2: 0 base + 1/unit, Stage 3: 2+1, Stage 4: 5+2, Stage 5: 10+2, Stage 6+: 15+3
    calcDamage(survivingEnemyCount) {
        let baseDmg, perUnit;
        if (this.stage <= 2)      { baseDmg = 0;  perUnit = 1; }
        else if (this.stage === 3) { baseDmg = 2;  perUnit = 1; }
        else if (this.stage === 4) { baseDmg = 5;  perUnit = 2; }
        else if (this.stage === 5) { baseDmg = 10; perUnit = 2; }
        else                       { baseDmg = 15; perUnit = 3; }
        return baseDmg + (survivingEnemyCount * perUnit);
    },

    // ── Shop ──
    rollShop(free = false) {
        if (!free) {
            if (this.player.gold < 2) return false;
            this.player.gold -= 2;
        }

        const level = this.player.level;
        const odds = SHOP_ODDS[level] || SHOP_ODDS[10];
        this.shop = [];

        for (let i = 0; i < SHOP_SIZE; i++) {
            const unit = this._rollOne(odds);
            this.shop.push(unit);
        }
        return true;
    },

    _rollOne(odds) {
        // Pick cost tier based on odds
        const roll = Math.random() * 100;
        let cumul = 0;
        let chosenCost = 1;
        for (let c = 0; c < 5; c++) {
            cumul += odds[c];
            if (roll < cumul) { chosenCost = c + 1; break; }
        }
        // Get available pokemon of that cost
        const available = POKEMON_POOL.filter(p =>
            p.cost === chosenCost && (this.pool[p.id] || 0) > 0
        );
        if (available.length === 0) return null;
        const template = pick(available);
        return { ...template };
    },

    buyPokemon(shopIndex) {
        const template = this.shop[shopIndex];
        if (!template) return false;
        const discount = this.getAugmentBonus('discount');
        const cost = Math.max(1, template.cost - discount);
        if (this.player.gold < cost) return false;

        // Find bench slot
        const benchIdx = this.player.bench.findIndex(s => s === null);
        if (benchIdx === -1) return false; // bench full

        // Remove from pool
        if (this.pool[template.id] > 0) this.pool[template.id]--;

        // Create unit and place on bench
        const unit = this.createUnit(template);
        this.player.bench[benchIdx] = unit;
        this.player.gold -= cost;
        this.shop[shopIndex] = null;

        // Check for star-up (defer during battle to keep board units intact)
        if (this.phase === 'battle') {
            this.pendingStarUps.push(unit.id);
        } else {
            this.checkStarUp(unit.id);
        }
        return true;
    },

    sellUnit(uid) {
        // Find in bench or board
        let unit = null;
        let location = null;

        for (let i = 0; i < this.player.bench.length; i++) {
            if (this.player.bench[i]?.uid === uid) {
                unit = this.player.bench[i];
                this.player.bench[i] = null;
                location = 'bench';
                break;
            }
        }
        if (!unit) {
            for (let i = 0; i < this.player.board.length; i++) {
                if (this.player.board[i]?.uid === uid) {
                    unit = this.player.board[i];
                    this.player.board[i] = null;
                    location = 'board';
                    break;
                }
            }
        }
        if (!unit) return false;

        // Return gold (star-scaled)
        const sellValue = unit.cost * unit.stars;
        this.player.gold += sellValue;

        // Return to pool
        const returnCount = Math.pow(3, unit.stars - 1);
        this.pool[unit.id] = (this.pool[unit.id] || 0) + returnCount;

        return true;
    },

    // ── Star-Up (merge 3 same into 1 higher star) ──
    checkStarUp(pokemonId) {
        const allUnits = this._getAllPlayerUnits();
        for (let targetStar = 1; targetStar <= 2; targetStar++) {
            const matching = allUnits.filter(u => u.id === pokemonId && u.stars === targetStar);
            if (matching.length >= 3) {
                // Keep first, remove other 2
                const keeper = matching[0];
                keeper.stars = targetStar + 1;
                // Play star-up SFX + cry
                if (typeof SoundManager !== 'undefined') {
                    SoundManager.playSFX('starup');
                    SoundManager.playCry(pokemonId);
                }
                // Fire visual event for UI animation
                window.dispatchEvent(new CustomEvent('pokechess-starup', {
                    detail: { uid: keeper.uid, id: pokemonId, newStar: keeper.stars }
                }));
                for (let i = 1; i < 3; i++) {
                    this._removeUnit(matching[i].uid);
                }
                // Recurse to check 2→3 star
                this.checkStarUp(pokemonId);
                return true;
            }
        }
        return false;
    },

    _getAllPlayerUnits() {
        return [
            ...this.player.board.filter(u => u !== null),
            ...this.player.bench.filter(u => u !== null),
        ];
    },

    _removeUnit(uid) {
        for (let i = 0; i < this.player.bench.length; i++) {
            if (this.player.bench[i]?.uid === uid) { this.player.bench[i] = null; return; }
        }
        for (let i = 0; i < this.player.board.length; i++) {
            if (this.player.board[i]?.uid === uid) { this.player.board[i] = null; return; }
        }
    },

    // ── Board Placement ──
    getUnitCap() {
        return (LEVEL_TABLE.find(l => l.level === this.player.level) || LEVEL_TABLE[0]).unitCap;
    },

    getBoardUnitCount() {
        return this.player.board.filter(u => u !== null).length;
    },

    moveUnit(uid, fromType, fromIdx, toType, toIdx) {
        const fromArr = fromType === 'board' ? this.player.board : this.player.bench;
        const toArr = toType === 'board' ? this.player.board : this.player.bench;

        if (fromArr[fromIdx]?.uid !== uid) return false;

        // Check cap if moving to board
        if (toType === 'board' && fromType !== 'board') {
            if (this.getBoardUnitCount() >= this.getUnitCap() && toArr[toIdx] === null) {
                return false;
            }
        }

        // Swap
        const temp = toArr[toIdx];
        toArr[toIdx] = fromArr[fromIdx];
        fromArr[fromIdx] = temp;
        return true;
    },

    // ── Level / XP ──
    buyXP() {
        if (this.player.gold < 4) return false;
        this.player.gold -= 4;
        this.player.xp += 4;
        this._checkLevelUp();
        return true;
    },

    _checkLevelUp() {
        const entry = LEVEL_TABLE.find(l => l.level === this.player.level);
        if (!entry) return;
        if (this.player.level >= 10) return;
        if (this.player.xp >= entry.xpNeeded) {
            this.player.xp -= entry.xpNeeded;
            this.player.level++;
            this._checkLevelUp(); // recursive for multi-level
        }
    },

    // ── Calculate Active Synergies ──
    // Counts UNIQUE Pokemon species per type (2x Pichu = still 1 Electric)
    getActiveSynergies(boardOverride) {
        const typeCounts = {};
        const seenPerType = {}; // track which pokemon IDs already counted per type
        const pokePerType = {}; // track pokemon names per type for tooltip
        const board = boardOverride || this.player.board;
        board.forEach(unit => {
            if (!unit) return;
            unit.types.forEach(t => {
                if (!seenPerType[t]) seenPerType[t] = new Set();
                if (!pokePerType[t]) pokePerType[t] = [];
                if (!seenPerType[t].has(unit.id)) {
                    seenPerType[t].add(unit.id);
                    typeCounts[t] = (typeCounts[t] || 0) + 1;
                    pokePerType[t].push({ name: unit.name, id: unit.id, star: unit.star || 1 });
                }
            });
        });

        const active = {};
        for (const [type, count] of Object.entries(typeCounts)) {
            const syn = SYNERGIES[type];
            if (!syn) continue;
            // Find highest reached breakpoint
            let reached = -1;
            for (let i = syn.bp.length - 1; i >= 0; i--) {
                if (count >= syn.bp[i]) { reached = i; break; }
            }
            if (reached >= 0) {
                active[type] = {
                    ...syn,
                    count,
                    tier: reached,
                    maxTier: syn.bp.length - 1,
                    pokemons: pokePerType[type] || [],
                    isExclusive: !!syn.exclusive,
                };
            }
            // Show regular synergies "in progress" (count > 0 but below first breakpoint)
            // Exclusive synergies always reach bp[1]=1 so they're always active if present
            if (!active[type] && count > 0 && !syn.exclusive) {
                active[type] = { ...syn, count, tier: -1, maxTier: syn.bp.length - 1, pokemons: pokePerType[type] || [], isExclusive: false };
            }
        }
        return active;
    },

    // ── Apply Synergy Bonuses to units ──
    applySynergyBonuses(units, synergies) {
        units.forEach(u => {
            u._bonusAtk = 0; u._bonusDef = 0; u._bonusHp = 0;
            u._bonusSpd = 0; u._bonusCrit = 0; u._bonusDodge = 0;
            u._bonusRegen = 0; u._bonusLifesteal = 0;
        });

        for (const [type, syn] of Object.entries(synergies)) {
            if (syn.tier < 0) continue;
            const t = syn.tier; // 0, 1, 2, 3
            const affected = units.filter(u => u.types.includes(type));

            switch (type) {
                case 'fire':
                    affected.forEach(u => u._bonusAtk += [0.25, 0.5, 0.8][t] || 0.8);
                    break;
                case 'water':
                    affected.forEach(u => {
                        u._bonusHp += [0.3, 0.5, 0.8][t] || 0.8;
                        if (t >= 1) u._bonusRegen += [0, 0.03, 0.05][t] || 0.05;
                    });
                    break;
                case 'grass':
                    units.forEach(u => u._bonusRegen += [0.02, 0.05, 0.08][t] || 0.08);
                    break;
                case 'electric':
                    affected.forEach(u => u._bonusSpd += [0.2, 0.4, 0.7][t] || 0.7);
                    break;
                case 'psychic':
                    affected.forEach(u => u._bonusAtk += [0.15, 0.35, 0.55, 0.8][t] || 0.8);
                    break;
                case 'dark':
                    affected.forEach(u => {
                        u._bonusCrit += [0.25, 0.5, 0.75][t] || 0.75;
                        if (t >= 1) u._bonusLifesteal += [0, 0.15, 0.3][t] || 0.3;
                    });
                    break;
                case 'dragon':
                    affected.forEach(u => {
                        const b = [0.15, 0.3, 0.5][t] || 0.5;
                        u._bonusAtk += b; u._bonusDef += b; u._bonusHp += b;
                    });
                    break;
                case 'fairy':
                    units.forEach(u => {
                        u._bonusHp += [0.1, 0.2, 0.35, 0.5][t] || 0.5;
                        if (t >= 2) u._bonusRegen += [0, 0, 0.03, 0.05][t] || 0.05;
                    });
                    break;
                case 'ghost':
                    affected.forEach(u => u._bonusDodge += [0.25, 0.4][t] || 0.4);
                    break;
                case 'fighting':
                    affected.forEach(u => u._bonusAtk += [0.3, 0.55, 0.8][t] || 0.8);
                    break;
                case 'flying':
                    affected.forEach(u => {
                        u._bonusDodge += [0.15, 0.25, 0.40, 0.60][t] || 0.60;
                        if (t >= 1) u._bonusSpd += [0, 0.15, 0.30, 0.50][t] || 0.50;
                    });
                    break;
                case 'ice':
                    // Set ice tier flag — battle.js handles slow/freeze
                    affected.forEach(u => u._iceTier = t);
                    break;
                case 'rock':
                    affected.forEach(u => u._bonusDef += [0.35, 0.6][t] || 0.6);
                    break;
                case 'ground':
                    affected.forEach(u => u._bonusDef += [0.25, 0.45, 0.7][t] || 0.7);
                    break;
                case 'steel':
                    affected.forEach(u => u._bonusDef += [0.35, 0.55, 0.8][t] || 0.8);
                    break;
                case 'poison':
                    // Set poison tier flag — battle.js handles DoT/anti-heal
                    affected.forEach(u => u._poisonTier = t);
                    break;
                case 'bug':
                    affected.forEach(u => u._bonusSpd += [0.3, 0.55][t] || 0.55);
                    break;
                case 'normal':
                    affected.forEach(u => {
                        const b = [0.12, 0.25, 0.4][t] || 0.4;
                        u._bonusAtk += b; u._bonusDef += b; u._bonusHp += b;
                    });
                    break;

                // ── Exclusive Legendary Synergies (Balanced) ──
                case 'airlock': // Rayquaza — All +15%, ATK SPD +20%
                    units.forEach(u => {
                        u._bonusAtk += 0.15; u._bonusDef += 0.15; u._bonusHp += 0.15;
                        u._bonusSpd += 0.20;
                    });
                    break;
                case 'multiscale': // Lugia — DEF +35%, HP +25%
                    affected.forEach(u => {
                        u._bonusDef += 0.35; u._bonusHp += 0.25;
                    });
                    break;
                case 'sacredfire': // Ho-Oh — ATK +30%, team regen 5%
                    affected.forEach(u => u._bonusAtk += 0.30);
                    units.forEach(u => u._bonusRegen += 0.05);
                    break;
                case 'synchronize': // Mew — ATK +35%, Dodge +15%
                    affected.forEach(u => {
                        u._bonusAtk += 0.35; u._bonusDodge += 0.15;
                    });
                    break;
                case 'pressure': // Articuno — DEF +30%, HP +20%
                    affected.forEach(u => {
                        u._bonusDef += 0.30; u._bonusHp += 0.20;
                    });
                    break;
                case 'distortion': // Giratina — Ghost ATK +25%, team dodge +20%, SPD +15%
                    units.filter(u => u.types.includes('ghost')).forEach(u => u._bonusAtk += 0.25);
                    affected.forEach(u => { u._bonusDodge += 0.20; u._bonusSpd += 0.15; });
                    break;
                case 'drought': // Groudon — Fire ATK +35%, Ground DEF +30%
                    units.filter(u => u.types.includes('fire')).forEach(u => u._bonusAtk += 0.35);
                    units.filter(u => u.types.includes('ground')).forEach(u => u._bonusDef += 0.30);
                    break;
                case 'temporal': // Dialga — Steel DEF +35%, Team ATK +20%
                    units.filter(u => u.types.includes('steel')).forEach(u => u._bonusDef += 0.35);
                    units.forEach(u => u._bonusAtk += 0.20);
                    break;
                case 'nightmare': // Darkrai — Dark Crit +30%, Lifesteal +20%, ATK +25%
                    units.filter(u => u.types.includes('dark')).forEach(u => {
                        u._bonusCrit += 0.30; u._bonusLifesteal += 0.20;
                    });
                    affected.forEach(u => u._bonusAtk += 0.25);
                    break;
            }
        }
    },

    // ═══════════════════════════════════════════════════════
    // ── Smart Bot AI System ──
    // Each bot has a personality + synergy strategy.
    // Boards are PERSISTENT — built once, then grown on level-up.
    // ═══════════════════════════════════════════════════════

    // Bot Strategy Profiles — each bot focuses on specific synergies
    _botStrategies: {
        'Red':    { primary: ['fire','flying'],      secondary: ['dragon'],    style: 'aggro' },
        'Blue':   { primary: ['water','ice'],        secondary: ['steel'],     style: 'tank' },
        'Cynthia':{ primary: ['dragon','ground'],    secondary: ['dark'],      style: 'aggro' },
        'Lance':  { primary: ['dragon','fire'],     secondary: ['flying'],    style: 'aggro' },
        'Steven': { primary: ['steel','rock'],       secondary: ['ground'],    style: 'tank' },
        'Misty':  { primary: ['water','fairy'],      secondary: ['psychic'],   style: 'balanced' },
        'Brock':  { primary: ['rock','ground'],      secondary: ['fighting'],  style: 'tank' },
    },

    // Get the best Pokemon for a bot's strategy (synergy-aware picking)
    _pickSmartUnit(opponent, maxCost) {
        const strategy = this._botStrategies[opponent.name] || { primary: ['normal'], secondary: ['fire'], style: 'balanced' };
        const currentUnits = opponent.board.filter(u => u !== null);
        const currentTypes = new Set();
        currentUnits.forEach(u => u.types.forEach(t => currentTypes.add(t)));

        // Get available pokemon up to maxCost — MUST check shared pool
        const available = POKEMON_POOL.filter(p =>
            p.cost <= maxCost && (this.pool[p.id] || 0) > 0
        );
        if (available.length === 0) return null;

        // Score each Pokemon by how well it fits the strategy
        const scored = available.map(p => {
            let score = 0;

            // Primary synergy match — HIGH priority
            const primaryMatch = p.types.filter(t => strategy.primary.includes(t)).length;
            score += primaryMatch * 50;

            // Secondary synergy match — MEDIUM priority
            const secondaryMatch = p.types.filter(t => strategy.secondary.includes(t)).length;
            score += secondaryMatch * 25;

            // Duplicate bonus — if we already have one, getting another helps star-up
            const dupeCount = currentUnits.filter(u => u.id === p.id).length;
            if (dupeCount === 1) score += 30; // could become 2★ soon
            if (dupeCount === 2) score += 60; // buying this one = instant 2★

            // Synergy breakpoint bonus — push toward activating synergies
            p.types.forEach(t => {
                const typeCount = currentUnits.filter(u => u.types.includes(t)).length;
                const syn = SYNERGIES[t];
                if (syn) {
                    for (const bp of syn.bp) {
                        // If adding this Pokemon would reach a breakpoint
                        if (typeCount + 1 >= bp && typeCount < bp) {
                            score += 40;
                        }
                    }
                }
            });

            // Higher cost = generally stronger
            score += p.cost * 5;

            // Small random factor for variety
            score += Math.random() * 10;

            return { template: p, score };
        });

        // Sort by score (best first) and pick from top candidates
        scored.sort((a, b) => b.score - a.score);

        // Pick from top 3 to add a bit of variety
        const topN = Math.min(3, scored.length);
        const chosen = scored[Math.floor(Math.random() * topN)];
        return chosen ? chosen.template : pick(available);
    },

    // Check and perform star-up merges on bot's board
    _botStarUp(opponent) {
        let merged = true;
        while (merged) {
            merged = false;
            const units = opponent.board.filter(u => u !== null);
            for (let star = 1; star <= 2; star++) {
                // Group by pokemon ID and star level
                const groups = {};
                units.forEach(u => {
                    if (u.stars === star) {
                        if (!groups[u.id]) groups[u.id] = [];
                        groups[u.id].push(u);
                    }
                });

                for (const [id, group] of Object.entries(groups)) {
                    if (group.length >= 3) {
                        // Keep the first, upgrade it, remove the other 2
                        group[0].stars = star + 1;
                        for (let i = 1; i < 3; i++) {
                            const idx = opponent.board.indexOf(group[i]);
                            if (idx !== -1) opponent.board[idx] = null;
                        }
                        merged = true;
                        break; // restart scan after merge
                    }
                }
                if (merged) break;
            }
        }
    },

    // Find available front positions (rows 0-1)
    _getAvailableFrontPositions(board) {
        const positions = [];
        for (let i = 0; i < BOARD_COLS * 2; i++) {
            if (board[i] === null) positions.push(i);
        }
        // Shuffle
        for (let i = positions.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [positions[i], positions[j]] = [positions[j], positions[i]];
        }
        return positions;
    },

    // Get max cost tier for a bot at a given round (using SHOP_ODDS logic)
    _getAIMaxCost(level, round) {
        // Bots use shop odds but with a minimum cost floor based on round
        const odds = SHOP_ODDS[level] || SHOP_ODDS[10];
        const roll = Math.random() * 100;
        let cumul = 0, chosenCost = 1;
        for (let c = 0; c < 5; c++) {
            cumul += odds[c];
            if (roll < cumul) { chosenCost = c + 1; break; }
        }
        // Minimum cost floor: bots should use stronger units as game goes on
        let minCost = 1;
        if (round >= 25) minCost = 3;
        else if (round >= 18) minCost = Math.random() < 0.6 ? 3 : 2;
        else if (round >= 12) minCost = Math.random() < 0.5 ? 2 : 1;
        else if (round >= 7) minCost = Math.random() < 0.4 ? 2 : 1;
        return Math.max(chosenCost, minCost);
    },

    // Smart positioning: melee units front row, ranged units back row
    _smartPositionUnits(board) {
        const units = [];
        for (let i = 0; i < board.length; i++) {
            if (board[i]) {
                units.push(board[i]);
                board[i] = null;
            }
        }
        if (units.length === 0) return;

        // Separate melee and ranged
        const melee = units.filter(u => u.range <= 1);
        const ranged = units.filter(u => u.range > 1);

        // Front row: positions 0-6 (row 0), Back row: positions 7-13 (row 1)
        // Melee goes to front row first, overflow to back
        // Ranged goes to back row first, overflow to front
        const frontPositions = [];
        const backPositions = [];
        for (let i = 0; i < BOARD_COLS; i++) frontPositions.push(i);
        for (let i = BOARD_COLS; i < BOARD_COLS * 2; i++) backPositions.push(i);

        // Center-outward placement for better tactical positioning
        const centerOrder = arr => {
            const mid = Math.floor(arr.length / 2);
            const result = [arr[mid]];
            for (let d = 1; d <= mid; d++) {
                if (mid + d < arr.length) result.push(arr[mid + d]);
                if (mid - d >= 0) result.push(arr[mid - d]);
            }
            return result;
        };

        const frontSlots = centerOrder(frontPositions);
        const backSlots = centerOrder(backPositions);

        let fi = 0, bi = 0;

        // Place melee in front
        melee.forEach(u => {
            if (fi < frontSlots.length) {
                board[frontSlots[fi++]] = u;
            } else if (bi < backSlots.length) {
                board[backSlots[bi++]] = u;
            }
        });

        // Place ranged in back
        ranged.forEach(u => {
            if (bi < backSlots.length) {
                board[backSlots[bi++]] = u;
            } else if (fi < frontSlots.length) {
                board[frontSlots[fi++]] = u;
            }
        });
    },

    generateAIBoard(opponent, round) {
        // ── Bot XP system: follows same LEVEL_TABLE as player ──
        if (!opponent._xp) opponent._xp = 0;
        opponent._xp += 2; // free XP per round (same as player)

        // Smart XP buying: eco early, rush when losing, always late game
        const hpPct = opponent.hp / 100;
        let buyChance = 0.3; // base chance
        if (hpPct < 0.4) buyChance = 0.8;       // losing hard → rush level
        else if (hpPct < 0.6) buyChance = 0.55;  // moderate → aggressive level
        else if (this.stage >= 4) buyChance = 0.7; // late game → always level
        else if (this.stage <= 2) buyChance = 0.15; // early → eco / save gold

        if (Math.random() < buyChance) opponent._xp += 4;

        // Calculate level from XP using LEVEL_TABLE
        let newLevel = 1;
        let xpSpent = 0;
        for (const entry of LEVEL_TABLE) {
            if (opponent._xp - xpSpent >= entry.xpNeeded) {
                xpSpent += entry.xpNeeded;
                newLevel = entry.level + 1;
            } else break;
        }
        newLevel = Math.min(10, newLevel);
        opponent.level = newLevel;

        // Unit count = bot's own unit cap
        const botEntry = LEVEL_TABLE.find(l => l.level === opponent.level) || LEVEL_TABLE[0];
        const unitCap = botEntry.unitCap;

        // ── FIRST TIME: Build initial board with synergy-aware picks ──
        if (!opponent._boardInitialized) {
            opponent.board = new Array(BOARD_ROWS * BOARD_COLS).fill(null);

            for (let i = 0; i < unitCap; i++) {
                const maxCost = this._getAIMaxCost(opponent.level, round);
                const template = this._pickSmartUnit(opponent, maxCost);
                if (template) {
                    const unit = this.createUnit(template);
                    // Remove from shared pool
                    if (this.pool[template.id] > 0) this.pool[template.id]--;
                    const pos = this._getAvailableFrontPositions(opponent.board);
                    if (pos.length > 0) {
                        opponent.board[pos[0]] = unit;
                    }
                }
            }

            // Smart positioning
            this._smartPositionUnits(opponent.board);
            this._botStarUp(opponent);
            opponent._boardInitialized = true;
            opponent._lastLevel = newLevel;
            return;
        }

        // ── SUBSEQUENT ROUNDS: Board persists! Only grow on level-up ──
        const currentBoardCount = opponent.board.filter(u => u !== null).length;

        if (newLevel > (opponent._lastLevel || 0)) {
            const slotsToAdd = unitCap - currentBoardCount;

            for (let i = 0; i < slotsToAdd; i++) {
                const maxCost = this._getAIMaxCost(opponent.level, round);
                const template = this._pickSmartUnit(opponent, maxCost);
                if (template) {
                    const unit = this.createUnit(template);
                    // Remove from shared pool
                    if (this.pool[template.id] > 0) this.pool[template.id]--;

                    // Higher-round units may start with stars
                    if (round >= 20 && Math.random() < 0.3) unit.stars = 3;
                    else if (round >= 12 && Math.random() < 0.35) unit.stars = 2;

                    const pos = this._getAvailableFrontPositions(opponent.board);
                    if (pos.length > 0) {
                        opponent.board[pos[0]] = unit;
                    }
                }
            }

            // Re-position after adding new units
            this._smartPositionUnits(opponent.board);
            this._botStarUp(opponent);
            opponent._lastLevel = newLevel;
        }

        // ── Periodic upgrades (simulate bot economy — upgrade weak units) ──
        // Upgrade up to 2 weakest units every 2 rounds
        if (round > 4 && round % 2 === 0 && Math.random() < 0.7) {
            const boardUnits = opponent.board
                .map((u, i) => u ? { unit: u, idx: i } : null)
                .filter(x => x !== null)
                .sort((a, b) => (a.unit.cost + a.unit.stars) - (b.unit.cost + b.unit.stars));

            const upgradesToDo = Math.min(2, boardUnits.length);
            for (let u = 0; u < upgradesToDo; u++) {
                const weak = boardUnits[u];
                if (!weak) break;
                const maxCost = this._getAIMaxCost(opponent.level, round);
                if (maxCost > weak.unit.cost) {
                    const better = this._pickSmartUnit(opponent, maxCost);
                    if (better && better.cost > weak.unit.cost) {
                        // Return old unit to pool
                        const returnCount = Math.pow(3, weak.unit.stars - 1);
                        this.pool[weak.unit.id] = (this.pool[weak.unit.id] || 0) + returnCount;
                        // Take new unit from pool
                        const newUnit = this.createUnit(better);
                        if (this.pool[better.id] > 0) this.pool[better.id]--;
                        // Inherit star chance from round
                        if (round >= 18 && Math.random() < 0.25) newUnit.stars = 2;
                        opponent.board[weak.idx] = newUnit;
                    }
                }
            }
            this._smartPositionUnits(opponent.board);
        }

        // ── Star-ups: simulate buying duplicates from shop (pool-aware!) ──
        opponent.board.forEach(unit => {
            if (!unit || unit.stars >= 3) return;

            let shouldUpgrade = false;
            if (round >= 15 && unit.stars < 3 && Math.random() < 0.15) {
                shouldUpgrade = true;
            } else if (round >= 10 && unit.stars < 2 && Math.random() < 0.25) {
                shouldUpgrade = true;
            } else if (round >= 6 && unit.stars < 2 && Math.random() < 0.12) {
                shouldUpgrade = true;
            }

            if (shouldUpgrade) {
                const copiesNeeded = unit.stars === 1 ? 2 : 6;
                const poolRemaining = this.pool[unit.id] || 0;

                if (poolRemaining >= copiesNeeded) {
                    this.pool[unit.id] -= copiesNeeded;
                    unit.stars += 1;
                }
            }
        });
    },

    // ── Stage-Round Display ──
    getStageRoundLabel() {
        return `${this.stage}-${this.stageRound}`;
    },

    // ── Pairing System ──
    generatePairings() {
        // Collect all alive bots (exclude player)
        const aliveBots = this.opponents.filter(o => o.alive);

        // If no bots alive, player gets a BYE
        if (aliveBots.length === 0) {
            this.currentPairings = [{ a: this.player, b: null, result: 'bye' }];
            this.currentOpponent = null;
            return;
        }

        // ── Step 1: Always pair the human player with a random alive bot ──
        // This prevents the player from getting a BYE while bots exist
        const shuffledBots = [...aliveBots];
        for (let i = shuffledBots.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffledBots[i], shuffledBots[j]] = [shuffledBots[j], shuffledBots[i]];
        }

        // Player always fights the first shuffled bot
        const playerOpponent = shuffledBots.shift();
        const pairings = [{ a: this.player, b: playerOpponent, result: null }];
        this.currentOpponent = playerOpponent;

        // ── Step 2: Pair remaining bots among themselves ──
        for (let i = 0; i + 1 < shuffledBots.length; i += 2) {
            pairings.push({ a: shuffledBots[i], b: shuffledBots[i + 1], result: null });
        }
        // If odd number of remaining bots, last one gets a BYE
        if (shuffledBots.length % 2 === 1) {
            pairings.push({ a: shuffledBots[shuffledBots.length - 1], b: null, result: 'bye' });
        }

        this.currentPairings = pairings;
    },

    // ── PvE Wild Pokémon Board Generator ──
    _generatePvEBoard() {
        const PVE_WAVES = [
            // 1-1: Easy wave — 3 weak wilds
            {
                name: '🌿 Wild Pokémon',
                units: [
                    { id:19, name:'Rattata', types:['normal'], hp:150, atk:15, def:5, spd:0.7, range:1 },
                    { id:16, name:'Pidgey',  types:['normal','flying'], hp:130, atk:12, def:5, spd:0.8, range:1 },
                    { id:10, name:'Caterpie',types:['bug'], hp:120, atk:10, def:8, spd:0.6, range:1 },
                ]
            },
            // 1-2: Medium wave — 4 mixed but still weak
            {
                name: '🦇 Wild Swarm',
                units: [
                    { id:41, name:'Zubat',   types:['poison','flying'], hp:180, atk:18, def:8, spd:0.8, range:1 },
                    { id:41, name:'Zubat',   types:['poison','flying'], hp:180, atk:18, def:8, spd:0.8, range:1 },
                    { id:74, name:'Geodude', types:['rock','ground'], hp:250, atk:20, def:20, spd:0.5, range:1 },
                    { id:92, name:'Gastly',  types:['ghost','poison'], hp:140, atk:25, def:5, spd:0.9, range:2 },
                ]
            },
            // 1-3: Boss wave — mini-boss but manageable
            {
                name: '🐉 Boss Gyarados',
                units: [
                    { id:129, name:'Magikarp',types:['water'], hp:80,  atk:5,  def:5,  spd:0.4, range:1 },
                    { id:129, name:'Magikarp',types:['water'], hp:80,  atk:5,  def:5,  spd:0.4, range:1 },
                    { id:60,  name:'Poliwag', types:['water'], hp:160, atk:18, def:10, spd:0.7, range:1 },
                    { id:118, name:'Goldeen', types:['water'], hp:180, atk:20, def:12, spd:0.75, range:1 },
                    { id:130, name:'Gyarados',types:['water','dragon'], hp:450, atk:40, def:25, spd:0.6, range:1 },
                ]
            }
        ];

        const waveIdx = Math.min(this.stageRound - 1, PVE_WAVES.length - 1);
        const wave = PVE_WAVES[waveIdx];

        // Create a fake "opponent" for display purposes
        const pve = {
            name: wave.name,
            isAI: true,
            isPvE: true,
            alive: true,
            hp: 999,
            level: waveIdx + 1,
            avatarId: wave.units[wave.units.length - 1].id,
            board: new Array(BOARD_COLS * 3).fill(null),
            bench: new Array(9).fill(null),
        };

        // Place units on board
        wave.units.forEach((template, i) => {
            const slot = i < BOARD_COLS * 3 ? i : 0;
            pve.board[slot] = {
                uid: 'pve_' + uuid(),
                id: template.id,
                name: template.name,
                types: [...template.types],
                baseHp: template.hp,
                baseAtk: template.atk,
                baseDef: template.def,
                baseSpd: template.spd,
                range: template.range,
                stars: 1,
                cost: 0,
                // Battle state placeholders
                currentHp: 0, maxHp: 0, atk: 0, def: 0, spd: 0,
            };
        });

        return pve;
    },

    // ── Round Flow ──
    startRound() {
        // Check game over
        const allAlive = [this.player, ...this.opponents].filter(p => p.alive);
        if (allAlive.length <= 1) {
            this.gameOver = true;
            return;
        }

        // Stage 1 = PvE rounds (wild Pokémon)
        this.isPvE = (this.stage === 1);

        if (this.isPvE) {
            this.currentOpponent = this._generatePvEBoard();
            this.currentPairings = [{ a: this.player, b: this.currentOpponent, result: null }];

            // ALL bots also fight PvE (auto-win) — nobody loses HP in Stage 1
            const aliveBots = this.opponents.filter(o => o.alive);
            const pveGold = this.stageRound + 1; // same bonus as player: 2g, 3g, 4g
            aliveBots.forEach(bot => {
                bot.gold += pveGold;
                this.generateAIBoard(bot, this.totalRound);
            });
        } else {
            // Normal PvP
            this.generatePairings();
            // Generate AI boards for all bots in pairings
            this.currentPairings.forEach(pair => {
                if (pair.a && pair.a.isAI) this.generateAIBoard(pair.a, this.totalRound);
                if (pair.b && pair.b.isAI) this.generateAIBoard(pair.b, this.totalRound);
            });
        }

        // Give income
        const income = this.getIncome();
        this.player.gold += income;
        this.player.xp += 2 + this.getAugmentBonus('xp');
        this._checkLevelUp();

        // Roll shop if not locked (free auto-roll at start of round)
        if (!this.shopLocked) {
            this.rollShop(true);
        } else {
            // Lock lasted 1 round — auto-unlock for next round
            this.shopLocked = false;
        }

        this.phase = 'planning';
        this.timer = PLANNING_TIME;
    },

    startBattle() {
        // Auto-fill board from bench if there are empty slots
        while (this.getBoardUnitCount() < this.getUnitCap()) {
            const benchIdx = this.player.bench.findIndex(u => u !== null);
            if (benchIdx === -1) break; // no more bench units
            const boardIdx = this.player.board.findIndex(u => u === null);
            if (boardIdx === -1) break; // no empty board slots
            this.player.board[boardIdx] = this.player.bench[benchIdx];
            this.player.bench[benchIdx] = null;
        }

        this.phase = 'battle';
    },

    endBattle(playerWon, remaining) {
        // remaining = winner's surviving units (from BattleEngine)
        const winnerSurvivors = remaining.length;

        if (playerWon) {
            this.streak = this.streak >= 0 ? this.streak + 1 : 1;

            if (this.isPvE) {
                // PvE win: bonus gold reward
                const goldReward = this.stageRound + 1; // 2g, 3g, 4g
                this.player.gold += goldReward;
                this._lastPvEGold = goldReward;
            } else if (this.currentOpponent) {
                // PvP win: damage the opponent bot
                const dmgToBot = this.calcDamage(winnerSurvivors);
                this.currentOpponent.hp -= dmgToBot;
                if (this.currentOpponent.hp <= 0) {
                    this.currentOpponent.hp = 0;
                    this.currentOpponent.alive = false;
                    this._returnUnitsToPool(this.currentOpponent);
                }
            }
        } else {
            // Damage to player (PvE deals less damage)
            const damage = this.isPvE
                ? Math.max(1, Math.floor(this.calcDamage(winnerSurvivors) * 0.5))
                : this.calcDamage(winnerSurvivors);
            this.player.hp -= damage;
            this.streak = this.streak <= 0 ? this.streak - 1 : -1;

            if (this.player.hp <= 0) {
                this.player.hp = 0;
                this.player.alive = false;
                this.gameOver = true;
            }
        }

        // Process deferred star-ups from buying during battle
        if (this.pendingStarUps.length > 0) {
            const ids = [...new Set(this.pendingStarUps)];
            this.pendingStarUps = [];
            ids.forEach(id => this.checkStarUp(id));
        }

        // Resolve all other pairings (bot-vs-bot)
        this._resolveOtherPairings();

        // Check if only 1 player remains → victory!
        const allAlive = [this.player, ...this.opponents].filter(p => p.alive);
        if (allAlive.length <= 1 && this.player.alive) {
            this.gameOver = true;
        }

        // Advance stage-round
        this._advanceRound();

        this.phase = 'result';
    },

    _advanceRound() {
        const maxRounds = getStageMaxRounds(this.stage);
        this.stageRound++;
        this.totalRound++;

        if (this.stageRound > maxRounds) {
            this.stage++;
            this.stageRound = 1;
        }
    },

    isSpinnerRound() {
        return SPINNER_ROUNDS.some(([s,r]) => this.stage === s && this.stageRound === r);
    },

    spinGold() {
        // Weighted random pick
        const total = SPINNER_PRIZES.reduce((s,p) => s + p.weight, 0);
        let r = Math.random() * total;
        for (const prize of SPINNER_PRIZES) {
            r -= prize.weight;
            if (r <= 0) return prize;
        }
        return SPINNER_PRIZES[0];
    },

    // Resolve bot-vs-bot pairings
    _resolveOtherPairings() {
        this.currentPairings.forEach(pair => {
            // Skip player's pairing (already handled) and byes
            if (pair.a === this.player || pair.b === this.player) return;
            if (!pair.b) { pair.result = 'bye'; return; }
            if (!pair.a.alive || !pair.b.alive) return;

            // Random outcome — loser takes stage-based damage
            const loser = Math.random() < 0.5 ? pair.a : pair.b;
            const winner = loser === pair.a ? pair.b : pair.a;
            // Estimate surviving units (3-5 based on round)
            const survivors = Math.min(7, 1 + Math.floor(this.totalRound / 4));
            const dmg = this.calcDamage(survivors);
            loser.hp -= dmg;
            if (loser.hp <= 0) {
                loser.hp = 0;
                loser.alive = false;
                // Return all units to shared pool
                this._returnUnitsToPool(loser);
            }
            pair.result = { winner: winner.name, loser: loser.name, dmg };
        });
    },

    // Return all units from a dead player/bot back to the shared pool
    _returnUnitsToPool(player) {
        const allUnits = [...(player.board || []), ...(player.bench || [])].filter(u => u);
        allUnits.forEach(unit => {
            const returnCount = Math.pow(3, unit.stars - 1);
            this.pool[unit.id] = (this.pool[unit.id] || 0) + returnCount;
        });
        // Clear the dead player's board & bench
        player.board = new Array(BOARD_ROWS * BOARD_COLS).fill(null);
        player.bench = new Array(BENCH_SIZE).fill(null);
    },

    // ═══════════════════════════════════════════════════════
    // ── Augment System ──
    // At specific rounds, player picks 1 of 3 buffs
    // ═══════════════════════════════════════════════════════
    AUGMENT_ROUNDS: [[2,1], [3,1], [4,1]],

    isAugmentRound() {
        return this.AUGMENT_ROUNDS.some(([s,r]) => this.stage === s && this.stageRound === r);
    },

    AUGMENT_POOL: [
        { id:'gold_rush',    name:'Gold Rush',      icon:'💰', desc:'+2 gold mỗi round',         effect:'income',  value:2 },
        { id:'interest_plus', name:'Interest+',     icon:'🏦', desc:'Interest cap +2 (max 7)',    effect:'interest',value:2 },
        { id:'xp_boost',     name:'XP Boost',       icon:'📈', desc:'+2 XP miễn phí mỗi round',  effect:'xp',      value:2 },
        { id:'iron_skin',    name:'Iron Skin',      icon:'🛡️', desc:'Tất cả unit +15% DEF',       effect:'def',     value:0.15 },
        { id:'berserker',    name:'Berserker',      icon:'⚔️', desc:'Tất cả unit +15% ATK',       effect:'atk',     value:0.15 },
        { id:'swift_feet',   name:'Swift Feet',     icon:'💨', desc:'Tất cả unit +15% SPD',       effect:'spd',     value:0.15 },
        { id:'thick_skin',   name:'Thick Skin',     icon:'❤️', desc:'Tất cả unit +20% HP',        effect:'hp',      value:0.20 },
        { id:'crit_master',  name:'Critical Master',icon:'🎯', desc:'Tất cả unit +15% Crit',      effect:'crit',    value:0.15 },
        { id:'dodge_artist', name:'Dodge Artist',   icon:'🌀', desc:'Tất cả unit +10% Dodge',     effect:'dodge',   value:0.10 },
        { id:'vampiric',     name:'Vampiric Aura',  icon:'🧛', desc:'Tất cả unit +10% Lifesteal', effect:'lifesteal',value:0.10 },
        { id:'regen_field',  name:'Regen Field',    icon:'🌿', desc:'Tất cả unit +3% Regen/s',    effect:'regen',   value:0.03 },
        { id:'shop_discount',name:'Bargain Hunter', icon:'🏷️', desc:'Shop cost -1g (min 1)',       effect:'discount',value:1 },
    ],

    // Active augments for the player
    playerAugments: [],

    rollAugmentChoices() {
        // Pick 3 random augments (no duplicates with existing)
        const existing = this.playerAugments.map(a => a.id);
        const available = this.AUGMENT_POOL.filter(a => !existing.includes(a.id));
        const shuffled = [...available].sort(() => Math.random() - 0.5);
        return shuffled.slice(0, 3);
    },

    applyAugment(augment) {
        this.playerAugments.push(augment);
    },

    // Get augment value by effect type
    getAugmentBonus(effectType) {
        return this.playerAugments
            .filter(a => a.effect === effectType)
            .reduce((sum, a) => sum + a.value, 0);
    },

    // ═══════════════════════════════════════════════════════
    // ── Carousel System ──
    // At stages 1-1, 3-1, 5-1: pick 1 free unit
    // ═══════════════════════════════════════════════════════
    CAROUSEL_ROUNDS: [[1,1], [3,1], [5,1]],

    isCarouselRound() {
        return this.CAROUSEL_ROUNDS.some(([s,r]) => this.stage === s && this.stageRound === r);
    },

    generateCarouselUnits() {
        // Generate 5 random units from pool (varied cost based on stage)
        const maxCost = Math.min(5, this.stage + 1);
        const units = [];
        for (let i = 0; i < 5; i++) {
            const cost = Math.min(maxCost, 1 + Math.floor(Math.random() * maxCost));
            const available = POKEMON_POOL.filter(p =>
                p.cost === cost && (this.pool[p.id] || 0) > 0
            );
            if (available.length > 0) {
                const template = available[Math.floor(Math.random() * available.length)];
                units.push({ ...template });
            }
        }
        return units;
    },

    pickCarouselUnit(template) {
        // Place on bench, consume from pool
        const benchIdx = this.player.bench.findIndex(s => s === null);
        if (benchIdx === -1) return false;

        if (this.pool[template.id] > 0) this.pool[template.id]--;
        const unit = this.createUnit(template);
        this.player.bench[benchIdx] = unit;
        this.checkStarUp(unit.id);
        return true;
    },
};
