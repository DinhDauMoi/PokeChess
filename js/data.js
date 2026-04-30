/* ═══════════════════════════════════════════════════════
   PokeChess — Data Layer
   Pokemon pool, types, synergies, stats
   ═══════════════════════════════════════════════════════ */

// ── Sprite URLs ──
const spriteURL = id =>
    `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/${id}.gif`;
const staticURL = id =>
    `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`;

// ── Type Colors ──
const TYPE_COLORS = {
    fire:     '#FF6B35', water:    '#4A90D9', grass:    '#4CAF50',
    electric: '#F7D02C', psychic:  '#F85888', dark:     '#705848',
    dragon:   '#7038F8', ice:      '#98D8D8', ghost:    '#705898',
    fighting: '#C03028', fairy:    '#EE99AC', normal:   '#A8A878',
    rock:     '#B8A038', bug:      '#A8B820', flying:   '#A890F0',
    poison:   '#A040A0', ground:   '#E0C068', steel:    '#B8B8D0',
};

// ── Synergy Definitions ──
const SYNERGIES = {
    fire:     { name:'Blaze',      icon:'🔥', bp:[2,4,6],     desc:['ATK +25%','ATK +50%, Burn on hit','ATK +80%, Burn all enemies'] },
    water:    { name:'Torrent',    icon:'💧', bp:[2,4,6],     desc:['HP +30%','HP +50%, Regen 3%/s','HP +80%, Regen 5%/s, Heal wave'] },
    grass:    { name:'Overgrow',   icon:'🌿', bp:[2,4,6],     desc:['Regen 2%/s','Regen 5%/s, Thorns','Regen 8%/s, Thorns, Root enemies'] },
    electric: { name:'Static',     icon:'⚡', bp:[2,4,6],     desc:['ATK SPD +20%','ATK SPD +40%','ATK SPD +70%, Chain Lightning'] },
    psychic:  { name:'Psych Up',   icon:'🔮', bp:[2,4,6,8],   desc:['Mana +30%','Mana +60%, Spell Pwr','Mana +100%, Spell Pwr +50%','Mana +100%, Spell Pwr +80%, Mind Break'] },
    dark:     { name:'Shadow',     icon:'🌑', bp:[2,4,6],     desc:['Crit +25%','Crit +50%, Lifesteal','Crit +75%, Lifesteal +30%, Execute'] },
    dragon:   { name:'Dragon Force',icon:'🐉',bp:[2,4,6],     desc:['All +15%','All +30%','All +50%, Dragon Rage'] },
    fairy:    { name:'Pixilate',   icon:'✨', bp:[2,4,6,8],   desc:['Shield 15%','Shield 30%, Heal','Shield 50%, Heal, Cleanse','Shield 70%, Full Team Regen'] },
    ghost:    { name:'Phantasm',   icon:'👻', bp:[2,4],       desc:['Dodge 25%','Dodge 40%, Phase shift'] },
    fighting: { name:'Iron Fist',  icon:'👊', bp:[2,4,6],     desc:['ATK +30%, Armor Pen','ATK +55%, Armor Crush','ATK +80%, True Damage'] },
    flying:   { name:'Aerilate',   icon:'🌪️',bp:[2,4,6,8], desc:['Dodge 15%','Dodge 25%, SPD +15%','Dodge 40%, SPD +30%','Dodge 60%, SPD +50%, Tornado'] },
    ice:      { name:'Permafrost', icon:'❄️', bp:[2,4],       desc:['Slow enemies 25%','Slow 40%, Freeze on crit'] },
    rock:     { name:'Sturdy',     icon:'🗿', bp:[2,4],       desc:['DEF +35%','DEF +60%, Reflect 15%'] },
    ground:   { name:'Sand Force', icon:'🌍', bp:[2,4,6],     desc:['DEF +25%','DEF +45%','DEF +70%, Earthquake'] },
    steel:    { name:'Iron Wall',  icon:'🛡️', bp:[2,4,6],     desc:['DEF +35%, Reflect 10%','DEF +55%, Reflect 20%','DEF +80%, Reflect 30%, Fortify'] },
    poison:   { name:'Toxic',      icon:'☠️', bp:[2,4,6],     desc:['Poison 3s','Poison + Anti-heal','Toxic Spikes, Venom DoT x2'] },
    bug:      { name:'Swarm',      icon:'🐛', bp:[2,4],       desc:['ATK SPD +30%','ATK SPD +55%, Swarm frenzy'] },
    normal:   { name:'Adaptable',  icon:'⭐', bp:[2,4,6],     desc:['All Stats +12%','All Stats +25%','All Stats +40%, Adaptability'] },

    // ── Exclusive Legendary Synergies (5-Cost) ──
    // bp:[1] → activates immediately when placed on board
    airlock:     { name:'Air Lock',      icon:'🌀', bp:[1], exclusive:true, desc:['Nullify weather, All +15%, ATK SPD +20%'] },
    multiscale:  { name:'Multiscale',    icon:'🛡️', bp:[1], exclusive:true, desc:['50% DMG Reduction when full HP, DEF +35%'] },
    sacredfire:  { name:'Sacred Fire',   icon:'🌈', bp:[1], exclusive:true, desc:['Burn all enemies on attack, ATK +30%, Team Heal 5%'] },
    synchronize: { name:'Synchronize',   icon:'🧬', bp:[1], exclusive:true, desc:['Copy buffs to team, ATK +35%, Dodge +15%'] },
    pressure:    { name:'Pressure',      icon:'💎', bp:[1], exclusive:true, desc:['Enemies -30% ATK SPD, DEF +30%, HP +20%'] },
    distortion:  { name:'Distortion',    icon:'🌌', bp:[1], exclusive:true, desc:['Ghost ATK +25%, Dodge +20%, SPD +15%'] },
    drought:     { name:'Drought',       icon:'☀️', bp:[1], exclusive:true, desc:['Fire ATK +35%, Ground DEF +30%, Burn on hit'] },
    temporal:    { name:'Temporal',      icon:'⏳', bp:[1], exclusive:true, desc:['Slow all enemies 20%, Steel DEF +35%, Team ATK +20%'] },
    nightmare:   { name:'Nightmare',     icon:'😈', bp:[1], exclusive:true, desc:['Dark Crit +30%, Lifesteal +20%, ATK +25%'] },
};

// ── Pokemon Pool ──
// cost: shop cost & rarity tier
// hp/atk/def/spd: base stats at 1★
// range: attack range in cells (1=melee, 2-3=ranged)
// poolSize: copies in the shared pool
const POKEMON_POOL = [
    // ══════════ 1-Cost (30 unique, poolSize: 30) ══════════
    { id:1,   name:'Bulbasaur',  types:['grass','poison'],   cost:1, hp:550, atk:45, def:35, spd:0.9,  range:1, poolSize:30 },
    { id:4,   name:'Charmander', types:['fire'],             cost:1, hp:450, atk:52, def:25, spd:1.0,  range:1, poolSize:30 },
    { id:7,   name:'Squirtle',   types:['water'],            cost:1, hp:580, atk:38, def:45, spd:0.85, range:1, poolSize:30 },
    { id:172, name:'Pichu',      types:['electric'],         cost:1, hp:400, atk:48, def:20, spd:1.2,  range:2, poolSize:30 },
    { id:74,  name:'Geodude',    types:['rock','ground'],    cost:1, hp:620, atk:40, def:55, spd:0.7,  range:1, poolSize:30 },
    { id:92,  name:'Gastly',     types:['ghost','poison'],   cost:1, hp:350, atk:55, def:15, spd:1.1,  range:2, poolSize:30 },
    { id:41,  name:'Zubat',      types:['poison','flying'],  cost:1, hp:420, atk:42, def:22, spd:1.15, range:1, poolSize:30 },
    { id:39,  name:'Jigglypuff', types:['fairy','normal'],   cost:1, hp:560, atk:32, def:28, spd:0.8,  range:2, poolSize:30 },
    { id:179, name:'Mareep',     types:['electric'],         cost:1, hp:480, atk:42, def:32, spd:0.9,  range:2, poolSize:30 },
    { id:187, name:'Hoppip',     types:['grass','flying'],   cost:1, hp:400, atk:30, def:28, spd:1.1,  range:2, poolSize:30 },
    { id:104, name:'Cubone',     types:['ground'],           cost:1, hp:520, atk:48, def:40, spd:0.8,  range:1, poolSize:30 },
    { id:129, name:'Magikarp',   types:['water'],            cost:1, hp:300, atk:15, def:25, spd:0.6,  range:1, poolSize:30 },
    { id:10,  name:'Caterpie',   types:['bug'],              cost:1, hp:380, atk:28, def:30, spd:0.8,  range:1, poolSize:30 },
    { id:16,  name:'Pidgey',     types:['normal','flying'],  cost:1, hp:420, atk:38, def:25, spd:1.1,  range:1, poolSize:30 },
    { id:19,  name:'Rattata',    types:['normal'],           cost:1, hp:380, atk:50, def:18, spd:1.25, range:1, poolSize:30 },
    { id:27,  name:'Sandshrew',  types:['ground'],           cost:1, hp:500, atk:42, def:48, spd:0.75, range:1, poolSize:30 },
    { id:29,  name:'Nidoran♀',   types:['poison'],           cost:1, hp:460, atk:40, def:30, spd:0.9,  range:1, poolSize:30 },
    { id:66,  name:'Machop',     types:['fighting'],         cost:1, hp:550, atk:52, def:32, spd:0.85, range:1, poolSize:30 },
    { id:60,  name:'Poliwag',    types:['water'],            cost:1, hp:440, atk:35, def:28, spd:1.0,  range:2, poolSize:30 },
    { id:43,  name:'Oddish',     types:['grass','poison'],   cost:1, hp:470, atk:38, def:32, spd:0.8,  range:1, poolSize:30 },
    { id:307, name:'Meditite',   types:['fighting','psychic'],cost:1,hp:420, atk:45, def:28, spd:1.0,  range:1, poolSize:30 },
    { id:215, name:'Sneasel',    types:['dark','ice'],       cost:1, hp:400, atk:55, def:18, spd:1.3,  range:1, poolSize:30 },
    { id:81,  name:'Magnemite',  types:['electric','steel'], cost:1, hp:380, atk:48, def:42, spd:0.85, range:2, poolSize:30 },
    { id:220, name:'Swinub',     types:['ice','ground'],     cost:1, hp:500, atk:40, def:35, spd:0.7,  range:1, poolSize:30 },
    { id:270, name:'Lotad',      types:['water','grass'],    cost:1, hp:440, atk:32, def:30, spd:0.85, range:2, poolSize:30 },
    { id:273, name:'Seedot',     types:['grass'],            cost:1, hp:420, atk:35, def:30, spd:0.9,  range:1, poolSize:30 },
    { id:216, name:'Teddiursa',  types:['normal'],           cost:1, hp:520, atk:50, def:32, spd:0.85, range:1, poolSize:30 },
    { id:355, name:'Duskull',    types:['ghost'],            cost:1, hp:350, atk:35, def:45, spd:0.8,  range:2, poolSize:30 },
    { id:177, name:'Natu',       types:['psychic','flying'], cost:1, hp:380, atk:42, def:22, spd:1.1,  range:2, poolSize:30 },
    { id:173, name:'Cleffa',     types:['fairy'],            cost:1, hp:480, atk:30, def:32, spd:0.8,  range:2, poolSize:30 },

    // ══════════ 2-Cost (25 unique, poolSize: 25) ══════════
    { id:58,  name:'Growlithe',  types:['fire'],             cost:2, hp:620, atk:58, def:38, spd:1.0,  range:1, poolSize:25 },
    { id:54,  name:'Psyduck',    types:['water','psychic'],  cost:2, hp:560, atk:52, def:32, spd:0.9,  range:2, poolSize:25 },
    { id:63,  name:'Abra',       types:['psychic'],          cost:2, hp:380, atk:68, def:15, spd:1.3,  range:3, poolSize:25 },
    { id:198, name:'Murkrow',    types:['dark','flying'],    cost:2, hp:520, atk:58, def:28, spd:1.1,  range:1, poolSize:25 },
    { id:175, name:'Togepi',     types:['fairy'],            cost:2, hp:520, atk:38, def:40, spd:0.8,  range:2, poolSize:25 },
    { id:304, name:'Aron',       types:['steel','rock'],     cost:2, hp:680, atk:42, def:60, spd:0.6,  range:1, poolSize:25 },
    { id:147, name:'Dratini',    types:['dragon'],           cost:2, hp:560, atk:55, def:32, spd:1.0,  range:2, poolSize:25 },
    { id:133, name:'Eevee',      types:['normal'],           cost:2, hp:560, atk:48, def:38, spd:1.0,  range:1, poolSize:25 },
    { id:607, name:'Litwick',    types:['ghost','fire'],     cost:2, hp:440, atk:62, def:22, spd:1.0,  range:2, poolSize:25 },
    { id:280, name:'Ralts',      types:['psychic','fairy'],  cost:2, hp:450, atk:55, def:25, spd:1.0,  range:3, poolSize:25 },
    { id:37,  name:'Vulpix',     types:['fire'],             cost:2, hp:500, atk:48, def:32, spd:1.05, range:2, poolSize:25 },
    { id:90,  name:'Shellder',   types:['water','ice'],      cost:2, hp:540, atk:42, def:62, spd:0.6,  range:1, poolSize:25 },
    { id:30,  name:'Nidorina',   types:['poison'],           cost:2, hp:580, atk:48, def:42, spd:0.85, range:1, poolSize:25 },
    { id:207, name:'Gligar',     types:['ground','flying'],  cost:2, hp:560, atk:52, def:48, spd:1.0,  range:1, poolSize:25 },
    { id:200, name:'Misdreavus', types:['ghost'],            cost:2, hp:480, atk:55, def:28, spd:1.1,  range:2, poolSize:25 },
    { id:228, name:'Houndour',   types:['dark','fire'],      cost:2, hp:500, atk:58, def:22, spd:1.1,  range:2, poolSize:25 },
    { id:231, name:'Phanpy',     types:['ground'],           cost:2, hp:640, atk:48, def:48, spd:0.7,  range:1, poolSize:25 },
    { id:371, name:'Bagon',      types:['dragon'],           cost:2, hp:560, atk:58, def:35, spd:0.95, range:1, poolSize:25 },
    { id:453, name:'Croagunk',   types:['poison','fighting'],cost:2, hp:520, atk:55, def:30, spd:1.0,  range:1, poolSize:25 },
    { id:361, name:'Snorunt',    types:['ice'],              cost:2, hp:460, atk:42, def:32, spd:0.9,  range:2, poolSize:25 },
    { id:246, name:'Larvitar',   types:['rock','ground'],    cost:2, hp:600, atk:52, def:42, spd:0.75, range:1, poolSize:25 },
    { id:204, name:'Pineco',     types:['bug'],              cost:2, hp:580, atk:35, def:58, spd:0.5,  range:1, poolSize:25 },
    { id:56,  name:'Mankey',     types:['fighting'],         cost:2, hp:480, atk:62, def:22, spd:1.2,  range:1, poolSize:25 },
    { id:227, name:'Skarmory',   types:['steel','flying'],   cost:2, hp:560, atk:42, def:65, spd:0.8,  range:1, poolSize:25 },
    { id:333, name:'Swablu',     types:['normal','flying'],  cost:2, hp:500, atk:35, def:38, spd:1.0,  range:2, poolSize:25 },

    // ══════════ 3-Cost (18 unique, poolSize: 18) ══════════
    { id:123, name:'Scyther',    types:['bug','flying'],     cost:3, hp:700, atk:72, def:38, spd:1.3,  range:1, poolSize:18 },
    { id:131, name:'Lapras',     types:['water','ice'],      cost:3, hp:950, atk:55, def:52, spd:0.7,  range:2, poolSize:18 },
    { id:330, name:'Flygon',     types:['ground','dragon'],  cost:3, hp:750, atk:68, def:42, spd:1.1,  range:1, poolSize:18 },
    { id:403, name:'Shinx',      types:['electric'],         cost:3, hp:620, atk:68, def:38, spd:1.2,  range:1, poolSize:18 },
    { id:570, name:'Zorua',      types:['dark'],             cost:3, hp:560, atk:78, def:28, spd:1.2,  range:1, poolSize:18 },
    { id:143, name:'Snorlax',    types:['normal'],           cost:3, hp:1200,atk:52, def:58, spd:0.5,  range:1, poolSize:18 },
    { id:176, name:'Togetic',    types:['fairy','flying'],   cost:3, hp:640, atk:55, def:42, spd:1.0,  range:2, poolSize:18 },
    { id:447, name:'Riolu',      types:['fighting'],         cost:3, hp:680, atk:72, def:35, spd:1.15, range:1, poolSize:18 },
    { id:59,  name:'Arcanine',   types:['fire'],             cost:3, hp:800, atk:72, def:42, spd:1.1,  range:1, poolSize:18 },
    { id:121, name:'Starmie',    types:['water','psychic'],  cost:3, hp:650, atk:68, def:38, spd:1.2,  range:3, poolSize:18 },
    { id:94,  name:'Gengar',     types:['ghost','poison'],   cost:3, hp:580, atk:82, def:25, spd:1.3,  range:2, poolSize:18 },
    { id:82,  name:'Magneton',   types:['electric','steel'], cost:3, hp:600, atk:68, def:48, spd:0.9,  range:2, poolSize:18 },
    { id:221, name:'Piloswine',  types:['ice','ground'],     cost:3, hp:850, atk:62, def:48, spd:0.65, range:1, poolSize:18 },
    { id:247, name:'Pupitar',    types:['rock','ground'],    cost:3, hp:720, atk:62, def:52, spd:0.8,  range:1, poolSize:18 },
    { id:375, name:'Metang',     types:['steel','psychic'],  cost:3, hp:680, atk:58, def:55, spd:0.8,  range:1, poolSize:18 },
    { id:282, name:'Gardevoir',  types:['psychic','fairy'],  cost:3, hp:600, atk:75, def:32, spd:1.1,  range:3, poolSize:18 },
    { id:407, name:'Roserade',   types:['grass','poison'],   cost:3, hp:580, atk:72, def:28, spd:1.15, range:3, poolSize:18 },
    { id:107, name:'Hitmonchan', types:['fighting'],         cost:3, hp:700, atk:70, def:42, spd:1.1,  range:1, poolSize:18 },

    // ══════════ 4-Cost (10 unique, poolSize: 10) ══════════
    { id:149, name:'Dragonite',  types:['dragon','flying'],  cost:4, hp:1000,atk:85, def:52, spd:1.0,  range:1, poolSize:10 },
    { id:150, name:'Mewtwo',     types:['psychic'],          cost:4, hp:800, atk:105,def:32, spd:1.3,  range:3, poolSize:10 },
    { id:6,   name:'Charizard',  types:['fire','flying'],    cost:4, hp:880, atk:90, def:42, spd:1.1,  range:2, poolSize:10 },
    { id:635, name:'Hydreigon',  types:['dark','dragon'],    cost:4, hp:920, atk:92, def:42, spd:1.0,  range:2, poolSize:10 },
    { id:472, name:'Gliscor',    types:['ground','flying'],  cost:4, hp:820, atk:78, def:58, spd:1.1,  range:1, poolSize:10 },
    { id:468, name:'Togekiss',   types:['fairy','flying'],   cost:4, hp:780, atk:72, def:48, spd:1.0,  range:3, poolSize:10 },
    { id:248, name:'Tyranitar',  types:['rock','dark'],      cost:4, hp:1000,atk:88, def:58, spd:0.7,  range:1, poolSize:10 },
    { id:445, name:'Garchomp',   types:['dragon','ground'],  cost:4, hp:950, atk:92, def:48, spd:1.1,  range:1, poolSize:10 },
    { id:376, name:'Metagross',  types:['steel','psychic'],  cost:4, hp:900, atk:88, def:62, spd:0.8,  range:1, poolSize:10 },
    { id:448, name:'Lucario',    types:['fighting','steel'], cost:4, hp:750, atk:95, def:42, spd:1.2,  range:1, poolSize:10 },
    { id:609, name:'Chandelure',  types:['ghost','fire'],     cost:4, hp:720, atk:95, def:32, spd:1.1,  range:3, poolSize:10 },

    // ══════════ 5-Cost (9 unique, poolSize: 9) — Exclusive Synergies ══════════
    { id:384, name:'Rayquaza',   types:['dragon','flying','airlock'],      cost:5, hp:1050,atk:105,def:52, spd:1.2, range:2, poolSize:9 },
    { id:249, name:'Lugia',      types:['psychic','flying','multiscale'],  cost:5, hp:1150,atk:82, def:68, spd:1.0, range:3, poolSize:9 },
    { id:250, name:'Ho-Oh',      types:['fire','flying','sacredfire'],     cost:5, hp:1050,atk:95, def:58, spd:1.0, range:2, poolSize:9 },
    { id:151, name:'Mew',        types:['psychic','synchronize'],          cost:5, hp:900, atk:88, def:52, spd:1.2, range:3, poolSize:9 },
    { id:144, name:'Articuno',   types:['ice','flying','pressure'],        cost:5, hp:980, atk:88, def:58, spd:1.0, range:3, poolSize:9 },
    { id:487, name:'Giratina',   types:['ghost','dragon','distortion'],    cost:5, hp:1100,atk:90, def:62, spd:0.9, range:2, poolSize:9 },
    { id:383, name:'Groudon',    types:['ground','fire','drought'],        cost:5, hp:1150,atk:95, def:65, spd:0.8, range:1, poolSize:9 },
    { id:483, name:'Dialga',     types:['steel','dragon','temporal'],      cost:5, hp:1100,atk:92, def:62, spd:0.9, range:2, poolSize:9 },
    { id:491, name:'Darkrai',    types:['dark','nightmare'],               cost:5, hp:880, atk:100,def:42, spd:1.3, range:3, poolSize:9 },
];

// ── Type Effectiveness ──
const EFFECTIVENESS = {
    fire:     { grass:1.5, ice:1.5, bug:1.5, steel:1.5, water:0.7, rock:0.7, fire:0.7, dragon:0.7 },
    water:    { fire:1.5, ground:1.5, rock:1.5, water:0.7, grass:0.7, dragon:0.7 },
    electric: { water:1.5, flying:1.5, electric:0.7, grass:0.7, ground:0, dragon:0.7 },
    grass:    { water:1.5, ground:1.5, rock:1.5, fire:0.7, grass:0.7, flying:0.7, poison:0.7, bug:0.7 },
    ice:      { grass:1.5, ground:1.5, flying:1.5, dragon:1.5, fire:0.7, water:0.7, ice:0.7, steel:0.7 },
    fighting: { normal:1.5, ice:1.5, rock:1.5, dark:1.5, steel:1.5, poison:0.7, flying:0.7, psychic:0.7, ghost:0 },
    poison:   { grass:1.5, fairy:1.5, poison:0.7, ground:0.7, rock:0.7, ghost:0.7, steel:0 },
    ground:   { fire:1.5, electric:1.5, poison:1.5, rock:1.5, steel:1.5, grass:0.7, bug:0.7, flying:0 },
    flying:   { grass:1.5, fighting:1.5, bug:1.5, electric:0.7, rock:0.7, steel:0.7 },
    psychic:  { fighting:1.5, poison:1.5, psychic:0.7, steel:0.7, dark:0 },
    bug:      { grass:1.5, psychic:1.5, dark:1.5, fire:0.7, fighting:0.7, poison:0.7, flying:0.7 },
    rock:     { fire:1.5, ice:1.5, flying:1.5, bug:1.5, fighting:0.7, ground:0.7, steel:0.7 },
    ghost:    { psychic:1.5, ghost:1.5, dark:0.7, normal:0 },
    dragon:   { dragon:1.5, steel:0.7, fairy:0 },
    dark:     { psychic:1.5, ghost:1.5, fighting:0.7, dark:0.7, fairy:0.7 },
    steel:    { ice:1.5, rock:1.5, fairy:1.5, fire:0.7, water:0.7, electric:0.7, steel:0.7 },
    fairy:    { fighting:1.5, dragon:1.5, dark:1.5, fire:0.7, poison:0.7, steel:0.7 },
    normal:   { rock:0.7, steel:0.7, ghost:0 },
};

// ── Level / XP Table ──
const LEVEL_TABLE = [
    { level:1,  xpNeeded:2,   unitCap:1 },
    { level:2,  xpNeeded:2,   unitCap:2 },
    { level:3,  xpNeeded:6,   unitCap:3 },
    { level:4,  xpNeeded:10,  unitCap:4 },
    { level:5,  xpNeeded:20,  unitCap:5 },
    { level:6,  xpNeeded:36,  unitCap:6 },
    { level:7,  xpNeeded:56,  unitCap:7 },
    { level:8,  xpNeeded:80,  unitCap:8 },
    { level:9,  xpNeeded:100, unitCap:9 },
    { level:10, xpNeeded:120, unitCap:10 },
];

// ── Shop Odds by Level (% chance per cost tier 1g/2g/3g/4g/5g) ──
const SHOP_ODDS = {
    1:  [100, 0,  0,  0,  0],
    2:  [100, 0,  0,  0,  0],
    3:  [75, 25,  0,  0,  0],
    4:  [55, 30, 15,  0,  0],
    5:  [45, 33, 20,  2,  0],   // ← best for 1-cost
    6:  [25, 40, 30,  5,  0],   // ← best for 2-cost
    7:  [19, 30, 35, 15,  1],   // ← 4g ~15%, 5g 1%
    8:  [16, 20, 34, 25,  5],   // ← 4g ~25%, 5g ~5%
    9:  [10, 15, 25, 35, 15],   // ← 4g ~35%, 5g ~15%
    10: [5,  10, 15, 40, 30],   // ← 4g ~40%, 5g ~30%  (late game)
};

// ── Cost tier colors ──
const COST_COLORS = {
    1: '#9e9e9e', // gray
    2: '#4CAF50', // green
    3: '#2196F3', // blue
    4: '#9C27B0', // purple
    5: '#FF9800', // orange/legendary
};

// ── Star multipliers ──
const STAR_MULT = {
    1: { hp:1,   atk:1,   def:1   },
    2: { hp:1.8, atk:1.8, def:1.6 },
    3: { hp:3.2, atk:3.2, def:2.8 },
};

// ── Stage System (TFT-style) ──
// Stage 1: 3 rounds (warmup), Stage 2+: 7 rounds each
const STAGE_ROUNDS = { 1: 3 };  // default 7 for all other stages
function getStageMaxRounds(stage) { return STAGE_ROUNDS[stage] || 7; }

// ── Utility ──
function rand(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function uuid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

function calcTypeDamage(baseDmg, atkTypes, defTypes) {
    let mult = 1;
    for (const at of atkTypes) {
        for (const dt of defTypes) {
            mult *= (EFFECTIVENESS[at]?.[dt] ?? 1);
        }
    }
    return Math.max(1, Math.round(baseDmg * mult));
}
