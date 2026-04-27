/* ═══════════════════════════════════════════════════════
   PokeChess — Sound Manager
   BGM, SFX, Pokémon Cries with volume controls
   Uses real audio files from /sound/ folder
   ═══════════════════════════════════════════════════════ */

const SoundManager = {
    ctx: null,
    masterGain: null,
    bgmGain: null,
    sfxGain: null,
    cryGain: null,

    // Volume state (0-1)
    volumes: {
        master: 0.6,
        bgm: 0.3,
        sfx: 0.5,
        cry: 0.4,
    },

    muted: false,

    // ── BGM state ──
    bgmPlaying: false,
    bgmAudio: null,         // HTMLAudioElement for BGM
    bgmSource: null,        // MediaElementSourceNode

    // ── Preloaded SFX ──
    sfxBuffers: {},         // { name: AudioBuffer }
    sfxLoaded: false,

    // ── Audio file paths ──
    files: {
        bgm:         'Sound/Nhạc nền.mp3',
        battleStart: 'Sound/Bắt đầu round đấu.mp3',
        levelup:     'Sound/Up level.mp3',
        winRound:    'Sound/Win round.mp3',
        lossRound:   'Sound/Loss round.mp3',
        winTop1:     'Sound/Win top 1.mp3',
    },

    init() {
        // Load saved settings
        try {
            const saved = JSON.parse(localStorage.getItem('pokechess_sound'));
            if (saved && saved.volumes) Object.assign(this.volumes, saved.volumes);
            if (saved && saved.muted) this.muted = saved.muted;
        } catch(e) {}

        this._bindUI();
        this._preloadSFX();
    },

    _ensureContext() {
        if (!this.ctx) {
            this.ctx = new (window.AudioContext || window.webkitAudioContext)();

            this.masterGain = this.ctx.createGain();
            this.masterGain.connect(this.ctx.destination);

            this.bgmGain = this.ctx.createGain();
            this.bgmGain.connect(this.masterGain);

            this.sfxGain = this.ctx.createGain();
            this.sfxGain.connect(this.masterGain);

            this.cryGain = this.ctx.createGain();
            this.cryGain.connect(this.masterGain);

            this._applyVolumes();
        }
        if (this.ctx.state === 'suspended') this.ctx.resume();
    },

    _applyVolumes() {
        if (!this.masterGain) return;
        const m = this.muted ? 0 : this.volumes.master;
        this.masterGain.gain.setTargetAtTime(m, this.ctx.currentTime, 0.05);
        this.bgmGain.gain.setTargetAtTime(this.volumes.bgm, this.ctx.currentTime, 0.05);
        this.sfxGain.gain.setTargetAtTime(this.volumes.sfx, this.ctx.currentTime, 0.05);
        this.cryGain.gain.setTargetAtTime(this.volumes.cry, this.ctx.currentTime, 0.05);
    },

    _save() {
        try {
            localStorage.setItem('pokechess_sound', JSON.stringify({
                volumes: this.volumes,
                muted: this.muted,
            }));
        } catch(e) {}
    },

    // ── Preload SFX files into AudioBuffers ──
    _preloadSFX() {
        const filesToLoad = {
            battleStart: this.files.battleStart,
            levelup:     this.files.levelup,
            winRound:    this.files.winRound,
            lossRound:   this.files.lossRound,
            winTop1:     this.files.winTop1,
        };

        Object.entries(filesToLoad).forEach(([name, path]) => {
            fetch(path)
                .then(r => r.arrayBuffer())
                .then(buf => {
                    const ctx = new (window.AudioContext || window.webkitAudioContext)();
                    return ctx.decodeAudioData(buf);
                })
                .then(decoded => {
                    this.sfxBuffers[name] = decoded;
                })
                .catch(() => {});
        });
    },

    _bindUI() {
        // Sliders
        const sliders = [
            { id: 'vol-master', key: 'master', valId: 'vol-master-val' },
            { id: 'vol-bgm',    key: 'bgm',    valId: 'vol-bgm-val' },
            { id: 'vol-sfx',    key: 'sfx',    valId: 'vol-sfx-val' },
            { id: 'vol-cry',    key: 'cry',    valId: 'vol-cry-val' },
        ];

        sliders.forEach(s => {
            const slider = document.getElementById(s.id);
            const valEl = document.getElementById(s.valId);
            if (!slider) return;

            slider.value = Math.round(this.volumes[s.key] * 100);
            valEl.textContent = slider.value + '%';

            slider.addEventListener('input', () => {
                this._ensureContext();
                this.volumes[s.key] = slider.value / 100;
                valEl.textContent = slider.value + '%';
                this._applyVolumes();
                this._save();
            });
        });

        // BGM toggle
        const btnBgm = document.getElementById('btn-bgm-toggle');
        if (btnBgm) {
            btnBgm.addEventListener('click', () => {
                if (this.bgmPlaying) {
                    this.stopBGM();
                } else {
                    this.startBGM();
                }
            });
        }

        // Mute all
        const btnMute = document.getElementById('btn-mute-all');
        if (btnMute) {
            btnMute.addEventListener('click', () => {
                this.muted = !this.muted;
                btnMute.textContent = this.muted ? '🔊 Unmute' : '🔇 Mute All';
                btnMute.classList.toggle('muted', this.muted);
                this._ensureContext();
                this._applyVolumes();
                this._save();
            });
        }

        // Settings panel toggle
        const btnSettings = document.getElementById('btn-settings');
        if (btnSettings) {
            btnSettings.addEventListener('click', () => {
                const panel = document.getElementById('settings-panel');
                const isHidden = panel.classList.contains('hidden');

                document.querySelectorAll('.info-panel').forEach(p => p.classList.add('hidden'));
                document.querySelectorAll('.info-toggle-btn').forEach(b => b.classList.remove('active'));

                if (isHidden) {
                    panel.classList.remove('hidden');
                    btnSettings.classList.add('active');
                }
            });
        }

        // Close button
        document.querySelectorAll('.info-close-btn[data-target="settings-panel"]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.getElementById('settings-panel').classList.add('hidden');
                document.getElementById('btn-settings')?.classList.remove('active');
            });
        });
    },

    // ═══ SFX (synthesized UI sounds) ═══
    playSFX(type) {
        if (this.muted) return;
        try {
            this._ensureContext();

            // Map types to preloaded audio buffers
            const bufferMap = {
                battle:   'battleStart',
                levelup:  'levelup',
                victory:  'winRound',
                defeat:   'lossRound',
                gameover: 'winTop1',
            };

            const bufKey = bufferMap[type];
            if (bufKey && this.sfxBuffers[bufKey]) {
                this._playBuffer(this.sfxBuffers[bufKey], this.sfxGain);
                return;
            }

            // Fallback: synthesized tones for UI SFX
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sine';
            osc.connect(gain);
            gain.connect(this.sfxGain);

            const now = this.ctx.currentTime;
            const sounds = {
                buy:       { freq: 523, dur: 0.12 },
                sell:      { freq: 330, dur: 0.15 },
                roll:      { freq: 440, dur: 0.08 },
                place:     { freq: 392, dur: 0.06 },
                starup:    { freq: 1047, dur: 0.25 },
            };
            const s = sounds[type] || sounds.buy;

            osc.frequency.setValueAtTime(s.freq, now);
            gain.gain.setValueAtTime(0, now);
            gain.gain.linearRampToValueAtTime(0.15, now + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.001, now + s.dur);
            osc.start(now);
            osc.stop(now + s.dur + 0.05);

            // Multi-note for star-up
            if (type === 'starup') {
                this._playTone(1319, 0.15, 0.1);
                this._playTone(1568, 0.2, 0.2);
            }
        } catch(e) {}
    },

    _playTone(freq, vol, delay) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.connect(gain);
        gain.connect(this.sfxGain);
        const t = this.ctx.currentTime + delay;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(vol, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        osc.start(t);
        osc.stop(t + 0.25);
    },

    _playBuffer(buffer, destNode) {
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(destNode);
        source.start(0);
    },

    // ═══ Pokemon Cry ═══
    playCry(pokemonId) {
        if (this.muted) return;
        try {
            this._ensureContext();
            const url = `https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon/latest/${pokemonId}.ogg`;
            fetch(url)
                .then(r => r.arrayBuffer())
                .then(buf => this.ctx.decodeAudioData(buf))
                .then(decoded => {
                    const source = this.ctx.createBufferSource();
                    source.buffer = decoded;
                    source.connect(this.cryGain);
                    source.start(0);
                })
                .catch(() => {});
        } catch(e) {}
    },

    // ═══ BGM (real audio file, loop) ═══
    startBGM() {
        if (this.bgmPlaying) return;
        this._ensureContext();

        // Create or reuse Audio element
        if (!this.bgmAudio) {
            this.bgmAudio = new Audio(this.files.bgm);
            this.bgmAudio.loop = true;
            this.bgmAudio.crossOrigin = 'anonymous';

            // Connect through Web Audio API for volume control
            this.bgmSource = this.ctx.createMediaElementSource(this.bgmAudio);
            this.bgmSource.connect(this.bgmGain);
        }

        this.bgmAudio.currentTime = 0;
        this.bgmAudio.play().catch(() => {});
        this.bgmPlaying = true;

        const btn = document.getElementById('btn-bgm-toggle');
        if (btn) btn.textContent = '⏸ Stop';
    },

    stopBGM() {
        if (this.bgmAudio) {
            this.bgmAudio.pause();
            this.bgmAudio.currentTime = 0;
        }
        this.bgmPlaying = false;

        const btn = document.getElementById('btn-bgm-toggle');
        if (btn) btn.textContent = '▶ Play';
    },
};
