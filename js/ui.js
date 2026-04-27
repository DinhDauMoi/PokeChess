/* ═══════════════════════════════════════════════════════
   PokeChess — UI Controller
   Rendering, drag & drop, shop UI, animations
   ═══════════════════════════════════════════════════════ */

const UI = {
    dragData: null,
    sellZoneActive: false,
    hoveredUnitUid: null,

    init() {
        this.cacheDom();
        this.renderBoard();
        this.renderBench();
        this.bindEvents();
        this.updateAll();
    },

    cacheDom() {
        this.els = {
            playerBoard: document.getElementById('player-board'),
            enemyBoard: document.getElementById('enemy-board'),
            bench: document.getElementById('bench-slots'),
            shopCards: document.getElementById('shop-cards'),
            synergyPanel: document.getElementById('synergy-panel'),
            gold: document.getElementById('gold-display'),
            level: document.getElementById('level-display'),
            xp: document.getElementById('xp-display'),
            hp: document.getElementById('hp-display'),
            hpFill: document.getElementById('hp-fill'),
            round: document.getElementById('round-display'),
            timer: document.getElementById('timer-display'),
            phase: document.getElementById('phase-display'),
            unitCap: document.getElementById('unit-cap'),
            income: document.getElementById('income-display'),
            streak: document.getElementById('streak-display'),
            btnRefresh: document.getElementById('btn-refresh'),
            btnBuyXP: document.getElementById('btn-buy-xp'),
            btnLock: document.getElementById('btn-lock'),
            btnStartBattle: document.getElementById('btn-start-battle'),
            battleOverlay: document.getElementById('battle-overlay'),
            battleBoard: document.getElementById('battle-board'),
            resultOverlay: document.getElementById('result-overlay'),
            resultText: document.getElementById('result-text'),
            sellZone: document.getElementById('sell-zone'),
            opponentInfo: document.getElementById('opponent-info'),
            gameOverOverlay: document.getElementById('game-over-overlay'),
            gameOverText: document.getElementById('game-over-text'),
            leaderboardList: document.getElementById('leaderboard-list'),
            // Info panels
            btnTypeChart: document.getElementById('btn-type-chart'),
            btnDmgFormula: document.getElementById('btn-dmg-formula'),
            typeChartPanel: document.getElementById('type-chart-panel'),
            dmgFormulaPanel: document.getElementById('dmg-formula-panel'),
            typeChartContent: document.getElementById('type-chart-content'),
            dmgLiveCalc: document.getElementById('dmg-live-calc'),
            dmgBotCalc: document.getElementById('dmg-bot-calc'),
        };
    },

    bindEvents() {
        this.els.btnRefresh.addEventListener('click', () => {
            if (Game.phase !== 'planning' && Game.phase !== 'battle') return;
            if (Game.rollShop()) {
                this.renderShop();
                this.updateGold();
                this.playSound('roll');
            }
        });

        this.els.btnBuyXP.addEventListener('click', () => {
            if (Game.phase !== 'planning' && Game.phase !== 'battle') return;
            if (Game.buyXP()) {
                this.updateLevel();
                this.updateGold();
                this.updateUnitCap();
                this.playSound('levelup');
            }
        });

        this.els.btnLock.addEventListener('click', () => {
            Game.shopLocked = !Game.shopLocked;
            this.els.btnLock.classList.toggle('locked', Game.shopLocked);
            this.els.btnLock.textContent = Game.shopLocked ? '🔒 Locked' : '🔓 Lock';
        });

        this.els.btnStartBattle.addEventListener('click', () => {
            if (Game.phase !== 'planning') return;
            this.startBattle();
        });

        // Sell zone
        this.els.sellZone.addEventListener('dragover', e => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            this.els.sellZone.classList.add('sell-hover');
        });
        this.els.sellZone.addEventListener('dragleave', () => {
            this.els.sellZone.classList.remove('sell-hover');
        });
        this.els.sellZone.addEventListener('drop', e => {
            e.preventDefault();
            this.els.sellZone.classList.remove('sell-hover');
            if (!this.dragData) return;
            const { uid } = this.dragData;
            if (Game.sellUnit(uid)) {
                this.updateAll();
                this.playSound('sell');
            }
            this.dragData = null;
        });

        // Result overlay — no longer needed for round advance (auto-advance)
        // Kept as fallback dismiss
        this.els.resultOverlay.addEventListener('click', () => {
            this.els.resultOverlay.classList.remove('show');
        });

        // Game over restart
        this.els.gameOverOverlay.addEventListener('click', () => {
            this.els.gameOverOverlay.classList.remove('show');
            this._cleanupBattle();
            const bc = document.getElementById('board-container');
            bc.classList.remove('battle-mode');
            Game.init();
            Game.startRound();
            this.updateAll();
            this.renderShop();
            this.renderBoard();
            this.renderBench();
            this.startTimer();
        });

        // ── Info Panel Toggles ──
        this.els.btnTypeChart.addEventListener('click', () => {
            this._togglePanel('type-chart-panel', 'btn-type-chart');
        });
        this.els.btnDmgFormula.addEventListener('click', () => {
            this._togglePanel('dmg-formula-panel', 'btn-dmg-formula');
        });

        // Close buttons inside panels
        document.querySelectorAll('.info-close-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const targetId = btn.dataset.target;
                document.getElementById(targetId)?.classList.add('hidden');
                // Deactivate corresponding toggle button
                if (targetId === 'type-chart-panel') this.els.btnTypeChart.classList.remove('active');
                if (targetId === 'dmg-formula-panel') this.els.btnDmgFormula.classList.remove('active');
            });
        });

        // Build the type chart once
        this._buildTypeChart();
    },

    // ── Board Rendering (Square Grid) ──
    renderBoard() {
        this.els.playerBoard.innerHTML = '';
        this.els.enemyBoard.innerHTML = '';

        // Remove old divider if any
        const bc = document.getElementById('board-container');
        bc.querySelectorAll('.board-divider').forEach(el => el.remove());

        // Player board (7×2)
        for (let i = 0; i < BOARD_ROWS * BOARD_COLS; i++) {
            this.els.playerBoard.appendChild(this._createCell('board', i));
        }

        // Enemy board (7×2)
        for (let i = 0; i < BOARD_ROWS * BOARD_COLS; i++) {
            const eCell = document.createElement('div');
            eCell.className = 'board-cell enemy-cell';
            this.els.enemyBoard.appendChild(eCell);
        }

        // Add divider between boards if not already present
        if (!bc.querySelector('.board-divider')) {
            const divider = document.createElement('div');
            divider.className = 'board-divider';
            bc.insertBefore(divider, this.els.playerBoard);
        }

        this._updateBoardUnits();
        this._updateEnemyBoard();
    },

    _createCell(type, index) {
        const cell = document.createElement('div');
        cell.className = 'board-cell';
        cell.dataset.type = type;
        cell.dataset.index = index;

        cell.addEventListener('dragover', e => {
            // Block board drops during battle
            if (type === 'board' && Game.phase === 'battle') return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            cell.classList.add('drag-over');
        });
        cell.addEventListener('dragleave', () => cell.classList.remove('drag-over'));
        cell.addEventListener('drop', e => {
            e.preventDefault();
            cell.classList.remove('drag-over');
            if (!this.dragData) return;
            // Block board drops during battle
            if (type === 'board' && Game.phase === 'battle') return;
            this._handleDrop(type, index);
        });

        return cell;
    },

    _handleDrop(toType, toIdx) {
        const { uid, fromType, fromIdx } = this.dragData;
        if (Game.moveUnit(uid, fromType, fromIdx, toType, toIdx)) {
            this._updateBoardUnits();
            this._updateBenchUnits();
            this.updateSynergies();
            this.updateUnitCap();
            this.playSound('place');
        }
        this.dragData = null;
    },

    _updateBoardUnits() {
        const cells = this.els.playerBoard.querySelectorAll('.board-cell');
        cells.forEach((cell, i) => {
            const existing = cell.querySelector('.unit-piece');
            if (existing) existing.remove();

            const unit = Game.player.board[i];
            if (unit) {
                cell.appendChild(this._createUnitPiece(unit, 'board', i));
            }
        });
    },

    _updateEnemyBoard() {
        const cells = this.els.enemyBoard.querySelectorAll('.board-cell');
        // Show viewed player's board (spectate) or current opponent
        const displayPlayer = Game.viewingPlayer || Game.currentOpponent;

        cells.forEach((cell, i) => {
            const existing = cell.querySelector('.unit-piece');
            if (existing) existing.remove();

            if (displayPlayer) {
                const unit = displayPlayer.board[i];
                if (unit) {
                    const piece = this._createUnitPiece(unit, 'enemy', i);
                    piece.draggable = false;
                    piece.classList.add('enemy-unit');
                    cell.appendChild(piece);
                }
            }
        });
    },

    _createUnitPiece(unit, fromType, fromIdx) {
        const el = document.createElement('div');
        el.className = `unit-piece cost-${unit.cost} star-${unit.stars}`;
        el.draggable = true;
        el.dataset.uid = unit.uid;
        el.style.setProperty('--type-color', TYPE_COLORS[unit.types[0]] || '#fff');

        const stars = '★'.repeat(unit.stars);
        el.innerHTML = `
            <img src="${spriteURL(unit.id)}" 
                 onerror="this.src='${staticURL(unit.id)}'" 
                 class="unit-sprite" draggable="false">
            <span class="unit-stars">${stars}</span>
        `;

        el.addEventListener('dragstart', e => {
            // Block dragging from board during battle
            if (fromType === 'board' && Game.phase === 'battle') {
                e.preventDefault();
                return;
            }
            this.dragData = { uid: unit.uid, fromType, fromIdx };
            e.dataTransfer.effectAllowed = 'move';
            el.classList.add('dragging');
            this.els.sellZone.classList.add('show');
        });
        el.addEventListener('dragend', () => {
            el.classList.remove('dragging');
            this.els.sellZone.classList.remove('show');
            this.dragData = null;
        });

        // Track hovered unit for E-to-sell
        el.addEventListener('mouseenter', () => {
            this.hoveredUnitUid = unit.uid;
            el.classList.add('hovered');
        });
        el.addEventListener('mouseleave', () => {
            if (this.hoveredUnitUid === unit.uid) this.hoveredUnitUid = null;
            el.classList.remove('hovered');
        });

        // Right-click to view stats
        el.addEventListener('contextmenu', e => {
            e.preventDefault();
            this._showUnitTooltip(unit, e.clientX, e.clientY);
        });

        return el;
    },

    // ── Unit Stats Tooltip ──
    _showUnitTooltip(unit, mx, my) {
        // Remove existing tooltip
        const old = document.getElementById('unit-tooltip');
        if (old) old.remove();

        const stats = Game.getUnitStats(unit);
        const typeIcons = unit.types.map(t => `<span style="color:${TYPE_COLORS[t]}">${SYNERGIES[t]?.icon || ''} ${t}</span>`).join(' ');
        const sellVal = unit.cost * unit.stars;

        const tip = document.createElement('div');
        tip.id = 'unit-tooltip';
        tip.innerHTML = `
            <div class="tt-header">
                <img src="${spriteURL(unit.id)}" onerror="this.src='${staticURL(unit.id)}'" class="tt-sprite">
                <div>
                    <div class="tt-name">${unit.name} ${'★'.repeat(unit.stars)}</div>
                    <div class="tt-types">${typeIcons}</div>
                </div>
            </div>
            <div class="tt-stats">
                <div class="tt-stat"><span class="tt-label">❤ HP</span><span class="tt-val">${stats.hp}</span></div>
                <div class="tt-stat"><span class="tt-label">⚔ ATK</span><span class="tt-val">${stats.atk}</span></div>
                <div class="tt-stat"><span class="tt-label">🛡 DEF</span><span class="tt-val">${stats.def}</span></div>
                <div class="tt-stat"><span class="tt-label">💨 SPD</span><span class="tt-val">${stats.spd.toFixed(2)}</span></div>
                <div class="tt-stat"><span class="tt-label">🎯 Range</span><span class="tt-val">${unit.range}</span></div>
            </div>
            <div class="tt-footer">
                <span>Cost: ${unit.cost}💰</span>
                <span>Sell: ${sellVal}💰</span>
            </div>
        `;

        // Position near cursor
        tip.style.left = `${Math.min(mx, window.innerWidth - 220)}px`;
        tip.style.top = `${Math.min(my, window.innerHeight - 250)}px`;
        document.body.appendChild(tip);

        // Auto-close on click anywhere or after timeout
        const close = () => { tip.remove(); document.removeEventListener('click', close); };
        setTimeout(() => document.addEventListener('click', close), 50);
        setTimeout(close, 5000);
    },

    // ── Bench Rendering ──
    renderBench() {
        this.els.bench.innerHTML = '';
        for (let i = 0; i < BENCH_SIZE; i++) {
            const cell = this._createCell('bench', i);
            cell.classList.add('bench-cell');
            this.els.bench.appendChild(cell);
        }
        this._updateBenchUnits();
    },

    _updateBenchUnits() {
        const cells = this.els.bench.querySelectorAll('.bench-cell');
        cells.forEach((cell, i) => {
            const existing = cell.querySelector('.unit-piece');
            if (existing) existing.remove();

            const unit = Game.player.bench[i];
            if (unit) {
                cell.appendChild(this._createUnitPiece(unit, 'bench', i));
            }
        });
    },

    // ── Shop Rendering ──
    renderShop() {
        this.els.shopCards.innerHTML = '';

        // Pre-calculate owned copies for star-up detection
        const allUnits = Game._getAllPlayerUnits();
        const ownedCount = {}; // { pokemonId: { 1: count, 2: count, 3: count } }
        allUnits.forEach(u => {
            if (!ownedCount[u.id]) ownedCount[u.id] = { 1: 0, 2: 0, 3: 0 };
            ownedCount[u.id][u.stars]++;
        });

        Game.shop.forEach((template, i) => {
            const card = document.createElement('div');
            if (!template) {
                card.className = 'shop-card empty';
                this.els.shopCards.appendChild(card);
                return;
            }

            card.className = `shop-card cost-${template.cost}`;
            const typeIcons = template.types.map(t => SYNERGIES[t]?.icon || '').join(' ');
            const typeNames = template.types.join(' / ');

            // Check for star-up potential
            const counts = ownedCount[template.id] || { 1: 0, 2: 0, 3: 0 };
            let starBadge = '';
            let hasOwned = (counts[1] + counts[2] + counts[3]) > 0;

            if (counts[2] >= 2) {
                // Buying this would give 3x 2★ → upgrade to 3★
                starBadge = '<div class="shop-star-badge star3">★★★</div>';
                card.classList.add('shop-star-up', 'shop-star3');
            } else if (counts[1] >= 2) {
                // Buying this would give 3x 1★ → upgrade to 2★
                starBadge = '<div class="shop-star-badge star2">★★</div>';
                card.classList.add('shop-star-up', 'shop-star2');
            } else if (hasOwned) {
                // Player owns at least 1 copy — shimmer
                card.classList.add('shop-has-copy');
            }

            card.innerHTML = `
                ${starBadge}
                <div class="shop-cost">${template.cost}💰</div>
                <img src="${spriteURL(template.id)}" 
                     onerror="this.src='${staticURL(template.id)}'"
                     class="shop-sprite" draggable="false">
                <div class="shop-name">${template.name}</div>
                <div class="shop-types">${typeIcons} ${typeNames}</div>
                <div class="shop-stats">
                    <span>❤${template.hp}</span>
                    <span>⚔${template.atk}</span>
                    <span>🛡${template.def}</span>
                </div>
            `;

            card.addEventListener('click', () => {
                if (Game.phase !== 'planning' && Game.phase !== 'battle') return;
                if (Game.buyPokemon(i)) {
                    this.renderShop();
                    this._updateBenchUnits();
                    this._updateBoardUnits();
                    this.updateGold();
                    this.updateSynergies();
                    this.updateUnitCap();
                    this.playSound('buy');
                }
            });

            this.els.shopCards.appendChild(card);
        });
    },

    // ── Synergy Panel ──
    updateSynergies() {
        const synergies = Game.getActiveSynergies();
        this.els.synergyPanel.innerHTML = '<h3>Synergies</h3>';

        // Ensure tooltip container exists
        let synTip = document.getElementById('syn-tooltip');
        if (!synTip) {
            synTip = document.createElement('div');
            synTip.id = 'syn-tooltip';
            synTip.className = 'syn-tooltip';
            document.body.appendChild(synTip);
        }

        // Sort: active first, then by count
        const entries = Object.entries(synergies)
            .sort((a, b) => {
                if (a[1].tier >= 0 && b[1].tier < 0) return -1;
                if (a[1].tier < 0 && b[1].tier >= 0) return 1;
                return b[1].count - a[1].count;
            });

        if (entries.length === 0) {
            this.els.synergyPanel.innerHTML += '<p class="syn-empty">Place Pokémon to activate synergies</p>';
            return;
        }

        entries.forEach(([type, syn]) => {
            const active = syn.tier >= 0;
            const el = document.createElement('div');
            el.className = `syn-item ${active ? 'active' : 'inactive'}`;
            el.style.setProperty('--syn-color', TYPE_COLORS[type] || '#888');

            const bpText = syn.bp.map((bp, i) => {
                const reached = syn.count >= bp;
                return `<span class="${reached ? 'bp-reached' : 'bp-pending'}">${bp}</span>`;
            }).join('/');

            el.innerHTML = `
                <div class="syn-icon">${syn.icon}</div>
                <div class="syn-info">
                    <div class="syn-name">${syn.name}</div>
                    <div class="syn-count">${syn.count} ${bpText}</div>
                </div>
                ${active ? `<div class="syn-bonus">${syn.desc[syn.tier]}</div>` : ''}
            `;

            // Hover tooltip — show ALL Pokémon of this type (owned = bright, unowned = dimmed)
            el.addEventListener('mouseenter', (e) => {
                // Get all Pokémon from pool that have this type
                const allOfType = POKEMON_POOL
                    .filter(p => p.types.includes(type))
                    .sort((a, b) => a.cost - b.cost);

                // Set of IDs currently on the board for this type
                const ownedIds = new Set((syn.pokemons || []).map(p => p.id));
                // Map id → star for owned units
                const ownedStars = {};
                (syn.pokemons || []).forEach(p => { ownedStars[p.id] = p.star; });

                const pokesHtml = allOfType.map(p => {
                    const owned = ownedIds.has(p.id);
                    const spriteUrl = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${p.id}.png`;
                    const stars = owned ? '★'.repeat(ownedStars[p.id] || 1) : '';
                    const costBadge = !owned ? `<span class="syn-tip-cost">${p.cost}g</span>` : '';
                    return `<div class="syn-tip-poke ${owned ? 'owned' : 'unowned'}">
                        <img src="${spriteUrl}" alt="${p.name}" width="32" height="32">
                        <span class="syn-tip-name">${p.name}</span>
                        ${owned ? `<span class="syn-tip-star">${stars}</span>` : costBadge}
                    </div>`;
                }).join('');

                synTip.innerHTML = `
                    <div class="syn-tip-header" style="color:${TYPE_COLORS[type] || '#fff'}">
                        ${syn.icon} ${syn.name} — ${type}
                    </div>
                    <div class="syn-tip-list">${pokesHtml}</div>
                    ${active ? `<div class="syn-tip-bonus">${syn.desc[syn.tier]}</div>` : ''}
                `;

                // Position to the right of the item
                const rect = el.getBoundingClientRect();
                synTip.style.top = `${rect.top}px`;
                synTip.style.left = `${rect.right + 8}px`;
                synTip.classList.add('show');
            });

            el.addEventListener('mouseleave', () => {
                synTip.classList.remove('show');
            });

            this.els.synergyPanel.appendChild(el);
        });
    },

    // ── HUD Updates ──
    updateAll() {
        this.updateGold();
        this.updateLevel();
        this.updateHP();
        this.updateRound();
        this.updateUnitCap();
        this.updateSynergies();
        this._updateBoardUnits();
        this._updateBenchUnits();
        this._updateEnemyBoard();
        this.updateOpponentInfo();
        this.renderLeaderboard();
        // Update damage formula if panel is open
        if (this.els.dmgFormulaPanel && !this.els.dmgFormulaPanel.classList.contains('hidden')) {
            this.updateDamageFormula();
        }
    },

    updateGold() {
        this.els.gold.textContent = Game.player.gold;
        this.els.income.textContent = `+${Game.getIncome()}`;
        this.els.streak.textContent = Game.streak > 0 ? `🔥${Game.streak}W` :
                                      Game.streak < 0 ? `💀${Math.abs(Game.streak)}L` : '';
    },

    updateLevel() {
        this.els.level.textContent = Game.player.level;
        const entry = LEVEL_TABLE.find(l => l.level === Game.player.level);
        const xpNeeded = entry ? entry.xpNeeded : '∞';
        this.els.xp.textContent = `${Game.player.xp}/${xpNeeded}`;
    },

    updateHP() {
        this.els.hp.textContent = Game.player.hp;
        const pct = Game.player.hp / 100;
        this.els.hpFill.style.width = `${pct * 100}%`;
        this.els.hpFill.style.background =
            pct > 0.5 ? 'linear-gradient(90deg, #4CAF50, #66BB6A)' :
            pct > 0.25 ? 'linear-gradient(90deg, #FF9800, #FFA726)' :
            'linear-gradient(90deg, #F44336, #E53935)';
    },

    updateRound() {
        this.els.round.textContent = Game.getStageRoundLabel();
        const allAlive = [Game.player, ...Game.opponents].filter(p => p.alive).length;
        this.els.phase.textContent = `${allAlive}/8 alive`;
    },

    updateUnitCap() {
        const count = Game.getBoardUnitCount();
        const cap = Game.getUnitCap();
        this.els.unitCap.textContent = `${count}/${cap}`;
        this.els.unitCap.classList.toggle('cap-full', count >= cap);
    },

    updateOpponentInfo() {
        if (Game.currentOpponent) {
            this.els.opponentInfo.textContent = `VS ${Game.currentOpponent.name}`;
            this.els.opponentInfo.classList.add('show');
        }
    },

    // ── Leaderboard ──
    renderLeaderboard() {
        const list = this.els.leaderboardList;
        if (!list) return;
        list.innerHTML = '';

        // Build all-player list with refs to actual game objects
        const allPlayersRaw = [Game.player, ...Game.opponents];
        const allPlayers = allPlayersRaw.map(p => ({
            ref: p,
            isPlayer: p === Game.player,
            name: p.name,
            hp: p.hp,
            alive: p.alive,
            avatarId: p.avatarId,
            level: p.level || 1,
        }));

        // Sort by: alive first, then HP descending
        allPlayers.sort((a, b) => {
            if (a.alive !== b.alive) return a.alive ? -1 : 1;
            return b.hp - a.hp;
        });

        // Determine who we're fighting + viewing
        const fightingName = Game.currentOpponent?.name;
        const viewingName = Game.viewingPlayer?.name;

        // Find pairing info for each player
        const pairingMap = {};
        Game.currentPairings.forEach(pair => {
            if (pair.a) pairingMap[pair.a.name] = pair.b ? pair.b.name : 'BYE';
            if (pair.b) pairingMap[pair.b.name] = pair.a.name;
        });

        allPlayers.forEach((p, idx) => {
            const entry = document.createElement('div');
            entry.className = 'lb-entry';
            if (p.isPlayer) entry.classList.add('is-you');
            if (!p.alive) entry.classList.add('is-dead');
            if (p.name === viewingName) entry.classList.add('is-viewing');
            if (p.name === fightingName && Game.phase === 'battle') {
                entry.classList.add('is-fighting');
            }

            // Find opponent in pairing
            const opponent = pairingMap[p.name] || '';

            const hpPct = Math.max(0, p.hp);
            const hpColor = hpPct > 50 ? '#4CAF50' :
                           hpPct > 25 ? '#FF9800' : '#F44336';

            // Click to spectate
            if (!p.isPlayer && p.alive) {
                entry.style.cursor = 'pointer';
                entry.addEventListener('click', () => {
                    // If clicking current opponent, return to own battle view
                    if (Game.phase === 'battle' && p.ref === Game.currentOpponent) {
                        Game.viewingPlayer = null;
                        this._updateEnemyBoard();
                        this.renderLeaderboard();
                        this._stopSpectateBattle();
                        return;
                    }
                    Game.viewingPlayer = p.ref;
                    this._updateEnemyBoard();
                    this.renderLeaderboard();
                    if (Game.phase === 'battle') {
                        this._startSpectateBattle(p.ref);
                    }
                });
            } else if (p.isPlayer) {
                entry.style.cursor = 'pointer';
                entry.addEventListener('click', () => {
                    Game.viewingPlayer = null;
                    this._updateEnemyBoard();
                    this.renderLeaderboard();
                    if (Game.phase === 'battle') {
                        this._stopSpectateBattle();
                    }
                });
            }

            entry.innerHTML = `
                <img class="lb-avatar"
                     src="${spriteURL(p.avatarId)}"
                     onerror="this.src='${staticURL(p.avatarId)}'"
                     alt="${p.name}">
                <div class="lb-info">
                    <div class="lb-name-row">
                        <span class="lb-name">${p.isPlayer ? '⭐ ' + p.name : p.name}</span>
                        <span class="lb-level">Lv.${p.level}</span>
                        <span class="lb-hp-num" style="color:${hpColor}">${p.alive ? p.hp : '💀'}</span>
                    </div>
                    <div class="lb-hp-bar">
                        <div class="lb-hp-fill" style="width:${hpPct}%;background:${hpColor}"></div>
                    </div>
                    ${opponent ? `<div class="lb-vs">⚔ ${opponent}</div>` : ''}
                </div>
            `;

            list.appendChild(entry);
        });
    },

    // ── Timer ──
    startTimer() {
        Game.timer = PLANNING_TIME;
        this.els.timer.textContent = Game.timer;
        if (Game.timerInterval) clearInterval(Game.timerInterval);
        Game.timerInterval = setInterval(() => {
            Game.timer--;
            this.els.timer.textContent = Game.timer;
            if (Game.timer <= 0) {
                clearInterval(Game.timerInterval);
                this.startBattle();
            }
        }, 1000);
    },

    // ── Battle Cleanup Utility ──
    _cleanupBattle() {
        if (this._battleStartTimeout) {
            clearTimeout(this._battleStartTimeout);
            this._battleStartTimeout = null;
        }
        if (Game.battleEngine) {
            Game.battleEngine.stop();
            Game.battleEngine = null;
        }
        if (this.spectateEngine) {
            this.spectateEngine.stop();
            this.spectateEngine = null;
        }
        const bc = document.getElementById('board-container');
        if (bc) {
            bc.querySelectorAll('.battle-layer, .vs-banner, .result-banner, .spectate-label')
              .forEach(el => el.remove());
        }
    },

    // ── Battle (on-board, no overlay) ──
    startBattle() {
        if (Game.phase === 'battle') return;
        if (Game.timerInterval) clearInterval(Game.timerInterval);

        this._cleanupBattle();
        Game.startBattle();

        // Refresh UI after auto-fill from bench
        this._updateBoardUnits();
        this._updateBenchUnits();
        this.updateSynergies();
        this.updateUnitCap();

        // Handle BYE round (no opponent — odd number of alive players)
        if (!Game.currentOpponent) {
            this._showByeBanner();
            // Resolve other bot-vs-bot pairings
            Game._resolveOtherPairings();
            Game._advanceRound();
            Game.phase = 'result';
            setTimeout(() => {
                Game.startRound();
                this.renderAll();
                this.startTimer();
            }, 1500);
            return;
        }

        this._showVSBanner();
        SoundManager.playSFX('battle');

        this._battleStartTimeout = setTimeout(() => {
            this._battleStartTimeout = null;
            if (Game.phase !== 'battle') return;

            const boardContainer = document.getElementById('board-container');
            boardContainer.classList.add('battle-mode');

            const synergies = Game.getActiveSynergies();
            const engine = new BattleEngine(
                Game.player.board,
                Game.currentOpponent.board,
                synergies,
                () => {},
                (playerWon, remaining) => this._onBattleEnd(playerWon, remaining)
            );
            engine.start(boardContainer);
            Game.battleEngine = engine;
            this.renderLeaderboard();
        }, 1200);
    },

    _showByeBanner() {
        const boardContainer = document.getElementById('board-container');
        boardContainer.querySelectorAll('.vs-banner').forEach(el => el.remove());
        const banner = document.createElement('div');
        banner.className = 'vs-banner';
        banner.innerHTML = `
            <span class="vs-b-you">BYE</span>
            <span class="vs-b-text">🏖️</span>
            <span class="vs-b-enemy">Free Round!</span>
        `;
        boardContainer.appendChild(banner);
        setTimeout(() => banner.classList.add('show'), 50);
        setTimeout(() => { banner.classList.remove('show'); setTimeout(() => banner.remove(), 300); }, 1200);
    },

    _showVSBanner() {
        const boardContainer = document.getElementById('board-container');
        boardContainer.querySelectorAll('.vs-banner').forEach(el => el.remove());
        const banner = document.createElement('div');
        banner.className = 'vs-banner';
        banner.innerHTML = `
            <span class="vs-b-you">YOU</span>
            <span class="vs-b-text">⚔</span>
            <span class="vs-b-enemy">${Game.currentOpponent?.name || '???'}</span>
        `;
        boardContainer.appendChild(banner);
        setTimeout(() => banner.classList.add('show'), 50);
        setTimeout(() => { banner.classList.remove('show'); setTimeout(() => banner.remove(), 300); }, 1000);
    },

    // ── Spectate Battle ──
    _startSpectateBattle(playerRef) {
        const boardContainer = document.getElementById('board-container');
        const pair = Game.currentPairings.find(
            p => (p.a === playerRef || p.b === playerRef) && p.b !== null
        );
        if (!pair) return;

        // Don't spectate your own fight — the main engine handles it
        if (pair.a === Game.player || pair.b === Game.player) return;

        const spectatedBoard = playerRef.board;
        const opponentRef = pair.a === playerRef ? pair.b : pair.a;
        const opponentBoard = opponentRef.board;

        if (this.spectateEngine) {
            this.spectateEngine.stop();
            this.spectateEngine = null;
        }
        boardContainer.querySelectorAll('.spectate-label').forEach(el => el.remove());

        if (Game.battleEngine && Game.battleEngine.battleLayer) {
            Game.battleEngine.battleLayer.style.display = 'none';
        }

        const engine = new BattleEngine(
            spectatedBoard, opponentBoard,
            {}, () => {}, () => {}
        );
        engine.start(boardContainer);
        this.spectateEngine = engine;
        boardContainer.classList.add('battle-mode');

        const label = document.createElement('div');
        label.className = 'spectate-label';
        label.innerHTML = `👁 ${playerRef.name} <span class="vs-b-text">⚔</span> ${opponentRef.name}`;
        boardContainer.appendChild(label);
        setTimeout(() => label.classList.add('show'), 50);
    },

    _stopSpectateBattle() {
        const boardContainer = document.getElementById('board-container');
        if (this.spectateEngine) {
            this.spectateEngine.stop();
            this.spectateEngine = null;
        }
        boardContainer.querySelectorAll('.spectate-label').forEach(el => el.remove());

        if (Game.battleEngine && Game.battleEngine.battleLayer) {
            Game.battleEngine.battleLayer.style.display = '';
        }
        boardContainer.classList.add('battle-mode');
    },

    _onBattleEnd(playerWon, remaining) {
        this._cleanupBattle();
        const boardContainer = document.getElementById('board-container');

        // Calculate damage BEFORE endBattle modifies state
        // remaining = winner's surviving units
        const dmg = Game.calcDamage(remaining.length);
        const dmgDisplay = playerWon
            ? `dealt ${dmg} dmg`
            : `-${dmg} HP`;

        Game.endBattle(playerWon, remaining);
        SoundManager.playSFX(playerWon ? 'victory' : 'defeat');

        const resultBanner = document.createElement('div');
        resultBanner.className = `result-banner ${playerWon ? 'win' : 'lose'}`;
        resultBanner.innerHTML = playerWon
            ? `🏆 VICTORY! <small>${dmgDisplay}</small>`
            : `💀 DEFEAT! <small>${dmgDisplay}</small>`;
        boardContainer.appendChild(resultBanner);
        setTimeout(() => resultBanner.classList.add('show'), 50);

        this.updateHP();
        this.updateRound();
        this.renderLeaderboard();

        setTimeout(() => {
            resultBanner.remove();
            boardContainer.classList.remove('battle-mode');
            Game.viewingPlayer = null;

            // Final safety: nuke any leftover layers
            boardContainer.querySelectorAll('.battle-layer, .vs-banner, .spectate-label')
                .forEach(el => el.remove());

            if (Game.gameOver) {
                this.showGameOver();
                return;
            }

            Game.startRound();
            this.renderBoard();
            this.renderBench();
            this.updateAll();
            this.renderShop();
            this.startTimer();

            // Sync lock button with current state
            this.els.btnLock.classList.toggle('locked', Game.shopLocked);
            this.els.btnLock.textContent = Game.shopLocked ? '🔒 Locked' : '🔓 Lock';
        }, 2500);
    },

    showGameOver() {
        // Dead bots = eliminated before/alongside you
        const deadBots = Game.opponents.filter(o => !o.alive).length;
        // Total players = 8 (you + 7 bots). Your place = 8 - deadBots
        const place = 8 - deadBots;

        if (Game.player.alive && place <= 1) {
            // VICTORY — Top 1!
            this.els.gameOverText.innerHTML = `
                <span class="win">🏆 VICTORY — TOP 1!</span><br>
                You are the Champion!<br>
                <small>Round ${Game.getStageRoundLabel()} · Click to play again</small>
            `;
            SoundManager.stopBGM();
            SoundManager.playSFX('gameover');
        } else {
            this.els.gameOverText.innerHTML = `
                <span class="lose">GAME OVER</span><br>
                You placed #${place}<br>
                <small>Round ${Game.getStageRoundLabel()} · Click to play again</small>
            `;
            SoundManager.playSFX('defeat');
        }
        this.els.gameOverOverlay.classList.add('show');
    },

    // ── Sound (delegated to SoundManager) ──
    playSound(type) {
        SoundManager.playSFX(type);
    },

    // ── Info Panel Toggle ──
    _togglePanel(panelId, btnId) {
        const panel = document.getElementById(panelId);
        const btn = document.getElementById(btnId);
        const isHidden = panel.classList.contains('hidden');

        // Hide all info panels first
        document.querySelectorAll('.info-panel').forEach(p => p.classList.add('hidden'));
        document.querySelectorAll('.info-toggle-btn').forEach(b => b.classList.remove('active'));

        if (isHidden) {
            panel.classList.remove('hidden');
            btn.classList.add('active');
            // Update live calc when opening damage panel
            if (panelId === 'dmg-formula-panel') {
                this.updateDamageFormula();
            }
        }
    },

    // ── Build Type Effectiveness Chart ──
    _buildTypeChart() {
        const types = Object.keys(EFFECTIVENESS);
        const typeLabels = {
            fire: '🔥', water: '💧', grass: '🌿', electric: '⚡',
            psychic: '🔮', dark: '🌑', dragon: '🐉', ice: '❄️',
            ghost: '👻', fighting: '👊', fairy: '✨', normal: '⭐',
            rock: '🪨', bug: '🐛', flying: '🌪️', poison: '☠️',
            ground: '🌍', steel: '🛡️'
        };

        let html = '<table class="type-chart-table"><thead><tr>';
        html += '<th class="corner-cell">ATK↓ / DEF→</th>';
        types.forEach((t, ci) => {
            html += `<th data-col="${ci}" style="color:${TYPE_COLORS[t]}">${typeLabels[t] || ''}<br>${t.slice(0,3)}</th>`;
        });
        html += '</tr></thead><tbody>';

        types.forEach((atkType, ri) => {
            html += `<tr data-row="${ri}"><th class="row-header" data-row="${ri}" style="color:${TYPE_COLORS[atkType]}">${typeLabels[atkType] || ''} ${atkType}</th>`;
            types.forEach((defType, ci) => {
                const mult = EFFECTIVENESS[atkType]?.[defType];
                let cls = 'neutral';
                let text = '';
                if (mult !== undefined) {
                    if (mult >= 1.5) { cls = 'super-eff'; text = '1.5'; }
                    else if (mult === 0) { cls = 'immune'; text = '0'; }
                    else if (mult < 1) { cls = 'not-eff'; text = '0.7'; }
                    else { cls = 'neutral'; text = '1'; }
                }
                html += `<td class="${cls}" data-atk="${atkType}" data-def="${defType}" data-row="${ri}" data-col="${ci}" data-mult="${mult ?? 1}">${text}</td>`;
            });
            html += '</tr>';
        });

        html += '</tbody></table>';
        this.els.typeChartContent.innerHTML = html;

        // ── Hover tooltip + row/col highlight ──
        const table = this.els.typeChartContent.querySelector('.type-chart-table');
        let tooltip = document.createElement('div');
        tooltip.id = 'type-chart-tooltip';
        tooltip.className = 'tc-tooltip';
        document.body.appendChild(tooltip);

        table.addEventListener('mouseover', e => {
            const td = e.target.closest('td[data-atk]');
            if (!td) { tooltip.classList.remove('show'); this._clearChartHighlight(table); return; }

            const atk = td.dataset.atk;
            const def = td.dataset.def;
            const mult = parseFloat(td.dataset.mult);
            const row = td.dataset.row;
            const col = td.dataset.col;

            // Highlight row + col
            this._clearChartHighlight(table);
            table.querySelectorAll(`[data-row="${row}"]`).forEach(el => el.classList.add('tc-highlight-row'));
            table.querySelectorAll(`[data-col="${col}"]`).forEach(el => el.classList.add('tc-highlight-col'));
            td.classList.add('tc-highlight-cell');

            // Determine winner + colors
            let winText, winClass, atkColor, defColor;
            if (mult >= 1.5) {
                // ATK wins → ATK name is green, DEF name is red
                winText = `${typeLabels[atk]} ${atk} thắng!`;
                winClass = 'tc-win';
                atkColor = '#4ADE80';
                defColor = '#ff8a80';
            } else if (mult === 0) {
                // DEF is immune → DEF is green, ATK is red
                winText = `${typeLabels[def]} ${def} miễn nhiễm!`;
                winClass = 'tc-immune';
                atkColor = '#ff8a80';
                defColor = '#4ADE80';
            } else if (mult < 1) {
                // DEF resists → DEF is green, ATK is dimmed
                winText = `${typeLabels[def]} ${def} kháng!`;
                winClass = 'tc-resist';
                atkColor = '#ff8a80';
                defColor = '#4ADE80';
            } else {
                winText = 'Bình thường';
                winClass = 'tc-neutral';
                atkColor = TYPE_COLORS[atk];
                defColor = TYPE_COLORS[def];
            }

            tooltip.innerHTML = `
                <div class="tc-tip-matchup">
                    <span style="color:${atkColor}">${typeLabels[atk]} ${atk}</span>
                    <span class="tc-tip-arrow">→</span>
                    <span style="color:${defColor}">${typeLabels[def]} ${def}</span>
                </div>
                <div class="tc-tip-mult" style="color:${mult >= 1.5 ? '#4ADE80' : mult === 0 ? '#888' : mult < 1 ? '#ff8a80' : 'var(--text)'}">×${mult}</div>
                <div class="tc-tip-result ${winClass}">${winText}</div>
            `;
            tooltip.classList.add('show');
        });

        table.addEventListener('mousemove', e => {
            if (!tooltip.classList.contains('show')) return;
            tooltip.style.left = `${Math.min(e.clientX + 12, window.innerWidth - 220)}px`;
            tooltip.style.top = `${Math.min(e.clientY - 10, window.innerHeight - 100)}px`;
        });

        table.addEventListener('mouseleave', () => {
            tooltip.classList.remove('show');
            this._clearChartHighlight(table);
        });
    },

    _clearChartHighlight(table) {
        table.querySelectorAll('.tc-highlight-row, .tc-highlight-col, .tc-highlight-cell')
            .forEach(el => el.classList.remove('tc-highlight-row', 'tc-highlight-col', 'tc-highlight-cell'));
    },

    // ── Update Damage Formula Live Calc ──
    updateDamageFormula() {
        const round = Game.totalRound || 1;
        const playerUnits = Game.player.board.filter(u => u !== null);
        const playerStarSum = playerUnits.reduce((sum, u) => sum + u.stars, 0);
        const playerUnitCount = playerUnits.length;

        // Enemy info (current opponent)
        let enemyStarSum = 0;
        let enemyUnitCount = 0;
        if (Game.currentOpponent) {
            const enemyUnits = Game.currentOpponent.board.filter(u => u !== null);
            enemyStarSum = enemyUnits.reduce((sum, u) => sum + u.stars, 0);
            enemyUnitCount = enemyUnits.length;
        }

        // Player HP loss (if lose) — all enemy remaining survive worst-case
        const maxPlayerLoss = 2 + round + enemyStarSum;

        // Bot HP loss (if win)
        const maxBotLoss = 2 + round + playerStarSum;

        // Player HP loss calc
        this.els.dmgLiveCalc.innerHTML = `
            <div class="calc-row">
                <span class="calc-label">Base</span>
                <span class="calc-value">2</span>
            </div>
            <div class="calc-row">
                <span class="calc-label">Round (${Game.getStageRoundLabel()})</span>
                <span class="calc-value">+${round}</span>
            </div>
            <div class="calc-row">
                <span class="calc-label">Enemy Poke sống (${enemyUnitCount} con, Σ★)</span>
                <span class="calc-value">+${enemyStarSum}</span>
            </div>
            <div class="calc-row calc-total">
                <span class="calc-label">⚡ Max HP bị trừ</span>
                <span class="calc-value">-${maxPlayerLoss} HP</span>
            </div>
        `;

        // Bot HP loss calc
        this.els.dmgBotCalc.innerHTML = `
            <div class="calc-row">
                <span class="calc-label">Base</span>
                <span class="calc-value">2</span>
            </div>
            <div class="calc-row">
                <span class="calc-label">Round (${Game.getStageRoundLabel()})</span>
                <span class="calc-value">+${round}</span>
            </div>
            <div class="calc-row">
                <span class="calc-label">Your Poke sống (${playerUnitCount} con, Σ★)</span>
                <span class="calc-value">+${playerStarSum}</span>
            </div>
            <div class="calc-row calc-total win">
                <span class="calc-label">⚡ Bot bị trừ</span>
                <span class="calc-value">-${maxBotLoss} HP</span>
            </div>
        `;
    },
};
