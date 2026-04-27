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
        // Interest: +1 per 10 gold (max +5)
        const interest = Math.min(5, Math.floor(this.player.gold / 10));
        // Streak bonus: 2=+1, 3-4=+2, 5+=+3
        const absStreak = Math.abs(this.streak);
        let streakBonus = 0;
        if (absStreak >= 5) streakBonus = 3;
        else if (absStreak >= 3) streakBonus = 2;
        else if (absStreak >= 2) streakBonus = 1;
        return base + interest + streakBonus;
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
        if (this.player.gold < template.cost) return false;

        // Find bench slot
        const benchIdx = this.player.bench.findIndex(s => s === null);
        if (benchIdx === -1) return false; // bench full

        // Remove from pool
        if (this.pool[template.id] > 0) this.pool[template.id]--;

        // Create unit and place on bench
        const unit = this.createUnit(template);
        this.player.bench[benchIdx] = unit;
        this.player.gold -= template.cost;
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
    getActiveSynergies() {
        const typeCounts = {};
        const seenPerType = {}; // track which pokemon IDs already counted per type
        const pokePerType = {}; // track pokemon names per type for tooltip
        this.player.board.forEach(unit => {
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
                };
            }
            // Always show if any count
            if (!active[type] && count > 0) {
                active[type] = { ...syn, count, tier: -1, maxTier: syn.bp.length - 1, pokemons: pokePerType[type] || [] };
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
            const affected = units.filter(u => u.types.includes(type));

            switch (type) {
                case 'fire':
                    affected.forEach(u => u._bonusAtk += syn.tier >= 1 ? 0.5 : 0.25);
                    break;
                case 'water':
                    affected.forEach(u => u._bonusHp += syn.tier >= 1 ? 0.5 : 0.3);
                    break;
                case 'grass':
                    units.forEach(u => u._bonusRegen += syn.tier >= 1 ? 0.05 : 0.02);
                    break;
                case 'electric':
                    affected.forEach(u => u._bonusSpd += syn.tier >= 1 ? 0.4 : 0.2);
                    break;
                case 'psychic':
                    affected.forEach(u => u._bonusAtk += syn.tier >= 1 ? 0.35 : 0.15);
                    break;
                case 'dark':
                    affected.forEach(u => u._bonusCrit += syn.tier >= 1 ? 0.5 : 0.25);
                    break;
                case 'dragon':
                    affected.forEach(u => {
                        const b = syn.tier >= 1 ? 0.3 : 0.15;
                        u._bonusAtk += b; u._bonusDef += b; u._bonusHp += b;
                    });
                    break;
                case 'fairy':
                    units.forEach(u => u._bonusHp += syn.tier >= 1 ? 0.2 : 0.1);
                    break;
                case 'ghost':
                    affected.forEach(u => u._bonusDodge += 0.25);
                    break;
                case 'fighting':
                    affected.forEach(u => u._bonusAtk += 0.3);
                    break;
                case 'flying':
                    affected.forEach(u => {
                        u._bonusDodge += syn.tier >= 1 ? 0.3 : 0.15;
                    });
                    break;
                case 'ice':
                    break; // handled in battle (slow)
                case 'rock': case 'ground': case 'steel':
                    affected.forEach(u => u._bonusDef += syn.tier >= 1 ? 0.45 : 0.3);
                    break;
                case 'poison':
                    break; // handled in battle (DoT)
                case 'bug':
                    affected.forEach(u => u._bonusSpd += 0.3);
                    break;
                case 'normal':
                    affected.forEach(u => {
                        u._bonusAtk += 0.12; u._bonusDef += 0.12; u._bonusHp += 0.12;
                    });
                    break;
            }
        }
    },

    // ── AI Opponent Logic ──
    generateAIBoard(opponent, round) {
        // Reset board
        opponent.board = new Array(BOARD_ROWS * BOARD_COLS).fill(null);

        // Bot level scales with round (roughly same pace as player)
        // Round 1-3: lv1, Round 4-6: lv2, Round 7-9: lv3, etc.
        opponent.level = Math.min(10, 1 + Math.floor((round - 1) / 3));

        // Unit count = bot's own unit cap (based on their level)
        const botEntry = LEVEL_TABLE.find(l => l.level === opponent.level) || LEVEL_TABLE[0];
        const unitCount = botEntry.unitCap;

        // AI gets Pokemon quality based on round
        const costLevel = Math.min(10, opponent.level + Math.floor(round / 5));
        const aiOdds = SHOP_ODDS[costLevel] || SHOP_ODDS[10];

        // Only place units in FRONT rows (rows 0-1 = positions 0 to BOARD_COLS*2-1)
        // This keeps them visible on the enemy board grid
        const frontPositions = [];
        for (let i = 0; i < BOARD_COLS * 2; i++) frontPositions.push(i);
        // Shuffle front positions
        for (let i = frontPositions.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [frontPositions[i], frontPositions[j]] = [frontPositions[j], frontPositions[i]];
        }

        for (let i = 0; i < unitCount && i < frontPositions.length; i++) {
            // Roll cost tier based on round-scaled odds
            const roll = Math.random() * 100;
            let cumul = 0, chosenCost = 1;
            for (let c = 0; c < 5; c++) {
                cumul += aiOdds[c];
                if (roll < cumul) { chosenCost = c + 1; break; }
            }
            const available = POKEMON_POOL.filter(p => p.cost <= chosenCost);
            const template = pick(available);
            const unit = this.createUnit(template);
            // Scale stars based on round
            if (round >= 20 && Math.random() < 0.3) unit.stars = 3;
            else if (round >= 10 && Math.random() < 0.4) unit.stars = 2;
            opponent.board[frontPositions[i]] = unit;
        }
    },

    // ── Stage-Round Display ──
    getStageRoundLabel() {
        return `${this.stage}-${this.stageRound}`;
    },

    // ── Pairing System ──
    generatePairings() {
        // Collect all alive players (including the human player)
        const allAlive = [this.player, ...this.opponents.filter(o => o.alive)];

        // Shuffle for random pairing
        for (let i = allAlive.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [allAlive[i], allAlive[j]] = [allAlive[j], allAlive[i]];
        }

        const pairings = [];
        for (let i = 0; i + 1 < allAlive.length; i += 2) {
            pairings.push({ a: allAlive[i], b: allAlive[i + 1], result: null });
        }
        // If odd number, last person gets a "ghost" round (no fight)
        if (allAlive.length % 2 === 1) {
            pairings.push({ a: allAlive[allAlive.length - 1], b: null, result: 'bye' });
        }

        this.currentPairings = pairings;

        // Find the player's pairing to set currentOpponent
        const playerPair = pairings.find(p => p.a === this.player || p.b === this.player);
        if (playerPair) {
            this.currentOpponent = playerPair.a === this.player ? playerPair.b : playerPair.a;
        } else {
            this.currentOpponent = null; // shouldn't happen
        }
    },

    // ── Round Flow ──
    startRound() {
        // Check game over
        const allAlive = [this.player, ...this.opponents].filter(p => p.alive);
        if (allAlive.length <= 1) {
            this.gameOver = true;
            return;
        }

        // Generate pairings
        this.generatePairings();

        // Generate AI boards for all bots in pairings
        this.currentPairings.forEach(pair => {
            if (pair.a && pair.a.isAI) this.generateAIBoard(pair.a, this.totalRound);
            if (pair.b && pair.b.isAI) this.generateAIBoard(pair.b, this.totalRound);
        });

        // Give income
        const income = this.getIncome();
        this.player.gold += income;
        this.player.xp += 1;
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
            // Damage the opponent bot (stage-based, from player's survivors)
            if (this.currentOpponent) {
                const dmgToBot = this.calcDamage(winnerSurvivors);
                this.currentOpponent.hp -= dmgToBot;
                if (this.currentOpponent.hp <= 0) {
                    this.currentOpponent.hp = 0;
                    this.currentOpponent.alive = false;
                }
            }
        } else {
            // Damage to player (stage-based, from enemy's survivors)
            const damage = this.calcDamage(winnerSurvivors);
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
            }
            pair.result = { winner: winner.name, loser: loser.name, dmg };
        });
    },
};
