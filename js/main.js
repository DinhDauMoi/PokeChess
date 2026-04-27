/* ═══════════════════════════════════════════════════════
   PokeChess — Main Entry Point
   ═══════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
    // Prevent accidental page reload/close
    window.onbeforeunload = () => true;
    // Initialize game state
    Game.init();
    Game.startRound();

    // Initialize UI
    UI.init();
    UI.renderShop();
    UI.startTimer();

    // Initialize Sound
    SoundManager.init();

    // Keyboard shortcuts
    document.addEventListener('keydown', e => {
        // Shop actions work during planning AND battle
        const canShop = Game.phase === 'planning' || Game.phase === 'battle';

        switch(e.key.toLowerCase()) {
            case 'd': // Refresh shop
                if (!canShop) return;
                if (Game.rollShop()) {
                    UI.renderShop();
                    UI.updateGold();
                    UI.playSound('roll');
                }
                break;
            case 'f': // Buy XP
                if (!canShop) return;
                if (Game.buyXP()) {
                    UI.updateLevel();
                    UI.updateGold();
                    UI.updateUnitCap();
                    UI.playSound('levelup');
                }
                break;
            case 'e': { // Sell hovered unit (bench only during battle)
                if (Game.phase !== 'planning' && Game.phase !== 'battle') return;
                if (UI.hoveredUnitUid) {
                    // During battle, only allow selling bench units
                    if (Game.phase === 'battle') {
                        const onBench = Game.player.bench.some(u => u && u.uid === UI.hoveredUnitUid);
                        if (!onBench) return; // block selling board units during battle
                    }
                    if (Game.sellUnit(UI.hoveredUnitUid)) {
                        UI.hoveredUnitUid = null;
                        UI.updateAll();
                        UI.playSound('sell');
                    }
                }
                break;
            }
            case 'w': { // Move hovered unit: bench↔board
                if (Game.phase !== 'planning') return;
                if (!UI.hoveredUnitUid) return; // must hover a unit

                // Check if hovered unit is on board → move to bench
                const brdIdx = Game.player.board.findIndex(u => u && u.uid === UI.hoveredUnitUid);
                if (brdIdx !== -1) {
                    const emptyBench = Game.player.bench.findIndex(u => u === null);
                    if (emptyBench === -1) return; // bench full
                    if (Game.moveUnit(UI.hoveredUnitUid, 'board', brdIdx, 'bench', emptyBench)) {
                        UI._updateBoardUnits();
                        UI._updateBenchUnits();
                        UI.updateSynergies();
                        UI.updateUnitCap();
                        UI.playSound('place');
                    }
                    break;
                }

                // Check if hovered unit is on bench → move to board
                const bnchIdx = Game.player.bench.findIndex(u => u && u.uid === UI.hoveredUnitUid);
                if (bnchIdx !== -1) {
                    if (Game.getBoardUnitCount() >= Game.getUnitCap()) return;
                    const emptyBoard = Game.player.board.findIndex(u => u === null);
                    if (emptyBoard === -1) return; // board full
                    if (Game.moveUnit(UI.hoveredUnitUid, 'bench', bnchIdx, 'board', emptyBoard)) {
                        UI._updateBoardUnits();
                        UI._updateBenchUnits();
                        UI.updateSynergies();
                        UI.updateUnitCap();
                        UI.playSound('place');
                    }
                }
                break;
            }
            case ' ': // Start battle
                if (Game.phase !== 'planning') return;
                e.preventDefault();
                UI.startBattle();
                break;
        }
    });

    console.log('%c⚔️ PokeChess loaded! %cGood luck, Trainer!',
        'color:#FFD700;font-size:18px;font-weight:bold',
        'color:#87CEEB;font-size:14px');
});
