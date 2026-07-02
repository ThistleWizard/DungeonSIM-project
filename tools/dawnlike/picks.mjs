/**
 * picks.mjs — the ONE file you hand-edit. Curation + tags for the DawnLike pack.
 *
 * Workflow (see README.md):
 *   1. `npm run dawnlike:contact` → open tools/dawnlike/contact/index.html
 *   2. add tiles below: per sheet set `archetype` (characters) once; per tile give col,row,
 *      tags (descriptors only), size, name
 *   3. `npm run build:dawnlike`  → src/packs/dawnlike.manifest.json + src/packs/dawnlike.ts
 *
 * Valid tag values are the controlled vocab in src/pack.ts (the build fails on anything else):
 *   ARCHETYPE (per sheet): humanoid beast undead construct ooze dragon insectoid demon
 *                          elemental plant vermin aberration fey
 *   SIZE (per tile):       tiny small medium large huge
 *   DESCRIPTORS (per tile, 0-3): armored winged horned robed skeletal fanged tentacled fiery
 *                          icy spectral aquatic clawed scaled furred multi_eyed
 *
 * Rules of thumb:
 *   - archetype carries the match (weight 10); descriptors only refine WITHIN an archetype;
 *     size is a weak tie-breaker. Don't over-tag.
 *   - pick >=2 tiles per archetype so same-type mobs get visual variety.
 *   - `name` is for the searchable manifest only (not used for matching).
 *
 * @typedef {{col:number,row:number,tags?:string[],size?:string,name?:string}} Tile
 * @typedef {{sheet:string,category:'character'|'item'|'object'|'portrait',archetype?:string,kind?:string,tiles:Tile[]}} Pick
 * @type {Pick[]}
 */
export default [
  // ── Characters → mob sprites (wired to the runtime resolver) ──────────────────────────────
  // Each archetype needs >=2 tiles. Fill these from the contact sheet. Examples seeded below;
  // VERIFY coordinates against contact/index.html and expand.
  //
  // NOTE: the picks below were drafted by reading the rendered contact sheets. The col/row
  // values are best-effort — OPEN contact/index.html and confirm each one points at the
  // creature named. The build fails on blank/off-vocab tiles but will slice a WRONG creature
  // if a coordinate is off by one.

  // Humanoid0 is a tall sheet: warriors/barbarians up top, robed mages mid, plate knights below.
  { sheet: 'Characters/Humanoid0.png', category: 'character', archetype: 'humanoid', tiles: [
    { col: 0, row: 0, tags: ['human', 'armored'], size: 'medium', name: 'warrior' },
    { col: 0, row: 2, tags: ['human', 'robed'], size: 'medium', name: 'mage' },
    { col: 0, row: 4, tags: ['human', 'armored'], size: 'medium', name: 'plate knight' },
    // Humanoid0 rows 5-6 — elves. Row 5 cols 4-6 armored; [5,6] is the elven king.
    { col: 0, row: 5, tags: ['elf'], size: 'medium', name: 'elf' },
    { col: 1, row: 5, tags: ['elf'], size: 'medium', name: 'elf' },
    { col: 2, row: 5, tags: ['elf'], size: 'medium', name: 'elf' },
    { col: 3, row: 5, tags: ['elf'], size: 'medium', name: 'elf' },
    { col: 4, row: 5, tags: ['elf', 'armored'], size: 'medium', name: 'elf' },
    { col: 5, row: 5, tags: ['elf', 'armored'], size: 'medium', name: 'elf' },
    { col: 6, row: 5, tags: ['elf', 'armored'], size: 'medium', name: 'elf' },
    { col: 0, row: 6, tags: ['elf'], size: 'medium', name: 'elf' },
    { col: 1, row: 6, tags: ['elf'], size: 'medium', name: 'elf' },
    { col: 2, row: 6, tags: ['elf'], size: 'medium', name: 'elf' },
    { col: 3, row: 6, tags: ['elf'], size: 'medium', name: 'elf' },
    { col: 4, row: 6, tags: ['elf'], size: 'medium', name: 'elf' },
    { col: 5, row: 6, tags: ['elf'], size: 'medium', name: 'elven king' },
  ] },

  // Player0 mined for humanoid ENEMIES (goblins/orcs up top of the bottom block, kobolds below).
  // VERIFY rows against index.html — Player0 has blank rows, so the labels are the source of truth.
  { sheet: 'Characters/Player0.png', category: 'character', archetype: 'humanoid', tiles: [
    // Player0 rows 0-1 — halflings / small delvers (adventurers, bandits). [4,0] armored, [7,0] robed.
    { col: 0, row: 0, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 1, row: 0, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 2, row: 0, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 3, row: 0, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 4, row: 0, tags: ['halfling', 'armored'], size: 'small', name: 'halfling' },
    { col: 5, row: 0, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 6, row: 0, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 7, row: 0, tags: ['halfling', 'robed'], size: 'small', name: 'halfling' },
    { col: 0, row: 1, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 1, row: 1, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 2, row: 1, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 3, row: 1, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 4, row: 1, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 5, row: 1, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 6, row: 1, tags: ['halfling'], size: 'small', name: 'halfling' },
    { col: 7, row: 1, tags: ['halfling'], size: 'small', name: 'halfling' },
    // Player0 row 11 — dwarves (gnomish-mines faction roster). Armored except [0,11] and [7,11].
    { col: 0, row: 11, tags: ['dwarf'], size: 'medium', name: 'dwarf' },
    { col: 1, row: 11, tags: ['dwarf', 'armored'], size: 'medium', name: 'dwarf' },
    { col: 2, row: 11, tags: ['dwarf', 'armored'], size: 'medium', name: 'dwarf king' },
    { col: 3, row: 11, tags: ['dwarf', 'armored'], size: 'medium', name: 'dwarf miner' },
    { col: 4, row: 11, tags: ['dwarf', 'armored'], size: 'medium', name: 'dwarf' },
    { col: 5, row: 11, tags: ['dwarf', 'armored'], size: 'medium', name: 'dwarf' },
    { col: 6, row: 11, tags: ['dwarf', 'robed'], size: 'medium', name: 'dwarf shaman' },
    { col: 7, row: 11, tags: ['dwarf'], size: 'medium', name: 'dwarf blacksmith' },
    { col: 0, row: 12, tags: ['orc'], size: 'medium', name: 'orc' },
    { col: 1, row: 12, tags: ['orc', 'armored'], size: 'medium', name: 'orc' },
    { col: 2, row: 12, tags: ['orc', 'fanged'], size: 'large', name: 'orc warrior' },
    { col: 0, row: 14, tags: ['kobold', 'scaled'], size: 'small', name: 'kobold' },
    { col: 1, row: 14, tags: ['kobold', 'armored'], size: 'small', name: 'kobold' },
  ] },

  // Undead0 — the real undead live in rows 1-8 (row 0 is goblinoids, split out below).
  // Skeletons (row 1), wraiths/lich (row 2), death knights (row 3), ghosts/shadow (row 4),
  // reaper (~row 8). VERIFY rows against index.html.
  { sheet: 'Characters/Undead0.png', category: 'character', archetype: 'undead', tiles: [
    { col: 0, row: 1, tags: ['skeleton', 'skeletal'], size: 'medium', name: 'skeleton' },
    { col: 4, row: 1, tags: ['zombie'], size: 'medium', name: 'zombie' },
    // Undead0 [0,3] removed — unreadable at sprite scale, couldn't ID. See REVISIT.md (wanted an armored undead / death-knight here).
    { col: 0, row: 2, tags: ['skeleton', 'skeletal'], size: 'medium', name: 'skeleton' },
    { col: 6, row: 2, tags: ['lich', 'robed'], size: 'medium', name: 'lich king' },
    { col: 0, row: 4, tags: ['ghost', 'spectral'], size: 'medium', name: 'ghost' },
    { col: 3, row: 4, tags: ['ghost', 'spectral'], size: 'medium', name: 'shadow' },
    { col: 1, row: 8, tags: ['spectral', 'robed'], size: 'medium', name: 'reaper' },
  ] },

  // Undead0 row 0 is actually green goblinoids (the bigger brutes at cols 6-7 read as orcs/ogres).
  // NOTE: a `tags` entry may be a SPECIES (goblin/orc/...) as well as a descriptor — the species
  // tag is what pins identity (weight 5, above descriptors), so the model emitting tags:['humanoid',
  // 'goblin'] reliably lands on a goblin instead of an orc. Add the species first, then descriptors.
  { sheet: 'Characters/Undead0.png', category: 'character', archetype: 'humanoid', tiles: [
    { col: 2, row: 0, tags: ['goblin'], size: 'small', name: 'goblin' },
    { col: 1, row: 0, tags: ['goblin'], size: 'small', name: 'goblin' },
    { col: 3, row: 0, tags: ['goblin'], size: 'small', name: 'goblin' },
    { col: 5, row: 0, tags: ['goblin'], size: 'small', name: 'goblin' },
    { col: 4, row: 0, tags: ['hobgoblin', 'armored'], size: 'medium', name: 'hobgoblin' },
    { col: 6, row: 0, tags: ['ogre', 'fanged'], size: 'large', name: 'ogre' },
    // Undead0 row 9 — gnolls.
    { col: 0, row: 9, tags: ['gnoll'], size: 'medium', name: 'gnoll' },
    { col: 1, row: 9, tags: ['gnoll'], size: 'small', name: 'gnoll' },
  ] },
  // Undead0 [0,0] reads as a small demon, not a goblin.
  { sheet: 'Characters/Undead0.png', category: 'character', archetype: 'demon', tiles: [
    { col: 0, row: 0, tags: ['imp'], size: 'small', name: 'imp' },
  ] },

  // Demon0 [0,0] reads as a lizardman (Warhammer-style saurus), not a demon → humanoid/lizardfolk.
  { sheet: 'Characters/Demon0.png', category: 'character', archetype: 'humanoid', tiles: [
    { col: 0, row: 0, tags: ['lizardfolk', 'scaled', 'clawed'], size: 'large', name: 'lizardman' },
  ] },
  { sheet: 'Characters/Demon0.png', category: 'character', archetype: 'demon', tiles: [
    { col: 0, row: 1, tags: ['horned'], size: 'large', name: 'red demon' },
    { col: 0, row: 2, tags: ['armored', 'horned'], size: 'large', name: 'armored demon' },
    { col: 0, row: 4, tags: [], size: 'small', name: 'imp' },
    { col: 0, row: 5, tags: ['winged'], size: 'medium', name: 'winged demon' },
  ] },

  // Reptile0 → dragon. Avoid the "Platino" easter-egg sprite near the bottom of the sheet.
  // Reptile0 [0,0] doesn't read as a dragon — looks like a fiery cat / hellcat (TENTATIVE; shelve if unsure).
  { sheet: 'Characters/Reptile0.png', category: 'character', archetype: 'beast', tiles: [
    { col: 0, row: 0, tags: ['cat', 'fiery'], size: 'medium', name: 'hellcat' },
  ] },
  { sheet: 'Characters/Reptile0.png', category: 'character', archetype: 'dragon', tiles: [
    { col: 4, row: 0, tags: ['winged', 'scaled'], size: 'large', name: 'green dragon' },
    { col: 0, row: 2, tags: ['scaled'], size: 'large', name: 'black dragon' },
    { col: 3, row: 3, tags: ['winged', 'scaled', 'fiery'], size: 'large', name: 'red dragon' },
    { col: 0, row: 4, tags: ['serpent', 'scaled'], size: 'medium', name: 'serpent' },
    { col: 0, row: 8, tags: ['lizard', 'scaled', 'clawed'], size: 'medium', name: 'lizard' },
  ] },

  { sheet: 'Characters/Quadraped0.png', category: 'character', archetype: 'beast', tiles: [
    { col: 0, row: 0, tags: ['bear', 'furred'], size: 'medium', name: 'bear' },
    { col: 0, row: 1, tags: ['furred'], size: 'large', name: 'cow' },
    { col: 0, row: 2, tags: ['wolf', 'furred', 'fanged'], size: 'medium', name: 'wolf' },
    { col: 6, row: 1, tags: ['horse', 'furred'], size: 'medium', name: 'horse' },
  ] },

  // SEEDED EXAMPLE: vermin from Rodent0.
  { sheet: 'Characters/Rodent0.png', category: 'character', archetype: 'vermin', tiles: [
    { col: 0, row: 0, tags: ['furred'], size: 'small', name: 'squirrel' },
    { col: 4, row: 0, tags: ['furred'], size: 'small', name: 'rat' },
    { col: 3, row: 0, tags: ['furred'], size: 'small', name: 'rabbit' },
    // Rodent0 row 1 — rats (and a mouse).
    { col: 0, row: 1, tags: ['furred'], size: 'tiny', name: 'mouse' },
    { col: 1, row: 1, tags: ['rat', 'furred'], size: 'small', name: 'rat' },
    { col: 2, row: 1, tags: ['rat', 'furred'], size: 'small', name: 'rat' },
    { col: 3, row: 1, tags: ['rat', 'furred'], size: 'small', name: 'rat' },
  ] },

  { sheet: 'Characters/Pest0.png', category: 'character', archetype: 'insectoid', tiles: [
    { col: 0, row: 0, tags: [], size: 'tiny', name: 'worm' },
    { col: 0, row: 2, tags: ['spider'], size: 'small', name: 'spider' },
    { col: 0, row: 4, tags: ['ant'], size: 'small', name: 'ant' },
    { col: 1, row: 4, tags: ['ant'], size: 'small', name: 'black ant' },
  ] },

  // SEEDED EXAMPLE: ooze from Slime0.
  { sheet: 'Characters/Slime0.png', category: 'character', archetype: 'ooze', tiles: [
    { col: 0, row: 0, tags: [], size: 'medium', name: 'green ooze' },
    { col: 3, row: 0, tags: [], size: 'medium', name: 'ooze' },
    { col: 4, row: 0, tags: ['fiery'], size: 'medium', name: 'magma ooze' },
    { col: 0, row: 3, tags: ['slime'], size: 'small', name: 'slime' },
    { col: 2, row: 3, tags: ['slime', 'fiery'], size: 'small', name: 'fire slime' },
  ] },
  { sheet: 'Characters/Elemental0.png', category: 'character', archetype: 'elemental', tiles: [
    { col: 4, row: 1, tags: ['icy'], size: 'medium', name: 'ice elemental' },
    { col: 1, row: 2, tags: ['fiery'], size: 'medium', name: 'fire vortex' },
    { col: 3, row: 2, tags: ['spectral'], size: 'medium', name: 'shadow vortex' },
    { col: 0, row: 3, tags: ['icy'], size: 'medium', name: 'ice spirit' },
  ] },
  // Elemental0 golems → construct (fills the previously-empty construct archetype). [4,0] was
  // tagged 'fire elemental' but reads as a golem; elemental keeps its vortexes/spirit + ice elemental.
  { sheet: 'Characters/Elemental0.png', category: 'character', archetype: 'construct', tiles: [
    { col: 1, row: 1, tags: ['golem'], size: 'large', name: 'golem' },
    { col: 4, row: 0, tags: ['golem'], size: 'large', name: 'golem' },
    { col: 6, row: 0, tags: ['golem'], size: 'large', name: 'golem' },
    { col: 3, row: 1, tags: ['golem'], size: 'large', name: 'golem' },
  ] },

  { sheet: 'Characters/Plant0.png', category: 'character', archetype: 'plant', tiles: [
    { col: 0, row: 0, tags: ['treant'], size: 'large', name: 'treant' },
    { col: 0, row: 1, tags: ['treant'], size: 'large', name: 'pine treant' },
    { col: 1, row: 6, tags: ['shambler', 'clawed'], size: 'medium', name: 'shambler' },
    { col: 2, row: 6, tags: ['shambler', 'clawed'], size: 'medium', name: 'plant creature' },
  ] },

  // Misc0's "golems" were misreads (see REVISIT.md — construct now has NO tile, needs a real golem).
  // [0,5]/[1,5] are umber hulks (D&D classes these as aberrations), [2,1] is a winged demon, and
  // [0,1] is a bug creature — reassigned to their true archetypes below.
  { sheet: 'Characters/Misc0.png', category: 'character', archetype: 'aberration', tiles: [
    { col: 0, row: 5, tags: ['clawed', 'multi_eyed'], size: 'large', name: 'umber hulk' },
    { col: 1, row: 5, tags: ['clawed', 'multi_eyed'], size: 'large', name: 'umber hulk' },
  ] },
  { sheet: 'Characters/Misc0.png', category: 'character', archetype: 'demon', tiles: [
    { col: 2, row: 1, tags: ['winged'], size: 'large', name: 'winged demon' },
  ] },
  { sheet: 'Characters/Misc0.png', category: 'character', archetype: 'insectoid', tiles: [
    { col: 0, row: 1, tags: ['armored'], size: 'large', name: 'bug creature' },
  ] },

  // Aquatic0 split: the genuinely alien tentacled sea-things are aberrations; fish/sharks/eels
  // are plain beasts (below). Same sheet, two archetype blocks (like Humanoid0 → humanoid+fey).
  { sheet: 'Characters/Aquatic0.png', category: 'character', archetype: 'aberration', tiles: [
    { col: 6, row: 0, tags: ['tentacled', 'aquatic'], size: 'medium', name: 'jellyfish' },
    { col: 7, row: 0, tags: ['tentacled', 'aquatic'], size: 'medium', name: 'jellyfish' },
  ] },
  // More aberrations mined from other sheets: Elemental0's floating eyes (beholder/gazer) and
  // Humanoid0's medusa. VERIFY rows/cols — you flagged Elemental0 rows 5/6/10 as eye-things;
  // the standout aberrations are the floating eyeballs (seeded here as row 5), confirm the rest.
  { sheet: 'Characters/Elemental0.png', category: 'character', archetype: 'aberration', tiles: [
    { col: 0, row: 5, tags: ['multi_eyed'], size: 'medium', name: 'gazer' },
    { col: 1, row: 5, tags: ['multi_eyed'], size: 'medium', name: 'floating eye' },
    { col: 2, row: 5, tags: ['beholder', 'multi_eyed'], size: 'medium', name: 'beholder' },
  ] },
  { sheet: 'Characters/Humanoid0.png', category: 'character', archetype: 'aberration', tiles: [
    { col: 0, row: 26, tags: ['medusa', 'scaled'], size: 'medium', name: 'medusa' },
  ] },
  { sheet: 'Characters/Aquatic0.png', category: 'character', archetype: 'beast', tiles: [
    { col: 0, row: 0, tags: ['fish', 'aquatic'], size: 'small', name: 'fish' },
    { col: 0, row: 1, tags: ['shark', 'aquatic', 'fanged'], size: 'medium', name: 'shark' },
    { col: 1, row: 1, tags: ['shark', 'aquatic', 'fanged'], size: 'medium', name: 'shark' },
    { col: 0, row: 2, tags: ['aquatic', 'scaled'], size: 'medium', name: 'eel' },
    { col: 0, row: 3, tags: ['aquatic'], size: 'medium', name: 'seal' },
    { col: 2, row: 3, tags: ['aquatic'], size: 'medium', name: 'sea lion' },
  ] },

  // `fey` has no dedicated sheet — borrow slender, recolour-friendly humanoid tiles for it.
  { sheet: 'Characters/Humanoid0.png', category: 'character', archetype: 'fey', tiles: [
    { col: 0, row: 3, tags: ['sprite'], size: 'small', name: 'sprite' },
    { col: 2, row: 3, tags: ['pixie'], size: 'small', name: 'pixie' },
  ] },

  // ── Items / Objects / Portraits → tagged catalogue only (not matched yet). Fill later. ────
];
