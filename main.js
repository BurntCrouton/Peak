// main.js
import { createPlayerMovementController } from "./playerMovement.js";
import { createAIMovementController } from "./aiMovement.js";

/* --------------------------- Storage keys --------------------------- */
const STORAGE = {
  SETTINGS: "uw_settings_v1",
  SAVE: "uw_save_v1",
};

const DEFAULT_PLAYER_DECK_LINK =
  "https://www.underworldsdb.com/shared.php?deck=0,EK1,EK4,EK5,EK6,EK7,EK8,EK10,EK13,EK14,EK16,EK17,EK19,EK20,EK21,EK23,EK26,EK28,EK29,EK30,HG4,HG5,HG6,HG8,HG11,HG14,HG17,HG19,HG20,HG25,HG26,HG27,HG28,HG29,HG31&warband=KainansReapers&format=nemesis";
const DEFAULT_AI_DECK_LINK =
  "https://www.underworldsdb.com/shared.php?deck=0,BL1,BL2,BL5,BL4,BL7,BL8,BL13,BL14,BL15,BL16,BL20,BL22,BL24,BL25,BL26,BL28,BL29,BL32,CC32,CC31,CC30,CC28,CC24,CC22,CC20,CC19,CC18,CC16,CC11,CC7,CC6,CC4,CC3,CC1,CC2&warband=GrinkraksLooncourt&format=nemesis";

const DEFAULT_SETTINGS = {
  playerDeckLink: DEFAULT_PLAYER_DECK_LINK,
  aiDeckMode: "default",
  aiDeckLink: DEFAULT_AI_DECK_LINK,
  aiDifficulty: "medium",
};

/* --------------------------- Settings state --------------------------- */
function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE.SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  localStorage.setItem(STORAGE.SETTINGS, JSON.stringify(settings));
}

/* --------------------------- UnderworldsDB parsing --------------------------- */
function parseUnderworldsDbDeckIds(link) {
  if (!link || typeof link !== "string") return [];
  let url;
  try {
    url = new URL(link);
  } catch {
    // try to coerce
    try {
      url = new URL(link.trim());
    } catch {
      return [];
    }
  }

  const deckParam = url.searchParams.get("deck");
  if (!deckParam) return [];
  const parts = deckParam.split(",").map((s) => s.trim()).filter(Boolean);

  // UnderworldsDB often starts with "0" in deck=0,EK1,...
  const ids = parts
    .filter((p) => p !== "0")
    .map((p) => p.toUpperCase())
    .filter((p) => /^[A-Z]{1,4}\d{1,4}$/.test(p));

  return ids;
}

/* --------------------------- Library CSV loader --------------------------- */
let LIBRARY_MAP = null; // Map: Number -> row object
let LIBRARY_ROWS = null;

async function loadLibraryCsv() {
  if (LIBRARY_MAP) return LIBRARY_MAP;

  const res = await fetch("./library.csv", { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load library.csv");
  const text = await res.text();

  // Simple CSV parse (supports quoted fields)
  const rows = [];
  let cur = "";
  let inQuotes = false;
  const lines = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      const next = text[i + 1];
      if (inQuotes && next === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "\n" && !inQuotes) {
      lines.push(cur.replace(/\r$/, ""));
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur) lines.push(cur.replace(/\r$/, ""));

  const header = (lines.shift() || "").split(",").map((h) => h.trim());
  for (const line of lines) {
    if (!line.trim()) continue;

    // Parse line CSV respecting quotes
    const cols = [];
    let buf = "";
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        const next = line[i + 1];
        if (q && next === '"') {
          buf += '"';
          i++;
        } else {
          q = !q;
        }
      } else if (ch === "," && !q) {
        cols.push(buf);
        buf = "";
      } else {
        buf += ch;
      }
    }
    cols.push(buf);

    const obj = {};
    for (let i = 0; i < header.length; i++) {
      obj[header[i]] = cols[i] ?? "";
    }
    rows.push(obj);
  }

  LIBRARY_ROWS = rows;
  const map = new Map();
  for (const r of rows) {
    const num = String(r["Number"] || "").trim().toUpperCase();
    if (num) map.set(num, r);
  }
  LIBRARY_MAP = map;
  return map;
}

function buildDeckListFromIds(ids, libraryMap) {
  const out = [];
  for (const id of ids) {
    const row = libraryMap.get(id);
    if (!row) {
      out.push({
        id,
        name: "[Unknown]",
        type: "Unknown",
        deck: "",
        description: "",
        glory: "",
        objType: "",
      });
      continue;
    }
    out.push({
      id,
      name: String(row["Name"] || "").trim() || "[Unnamed]",
      type: String(row["Type"] || "").trim() || "Unknown",
      deck: String(row["Deck"] || "").trim(),
      description: String(row["Description"] || "").trim(),
      glory: String(row["Glory/Cost"] || "").trim(),
      objType: String(row["ObjType"] || "").trim(),
    });
  }
  return out;
}

function formatDeckListForText(deckList) {
  const byType = new Map();
  for (const c of deckList) {
    const t = c.type || "Unknown";
    if (!byType.has(t)) byType.set(t, []);
    byType.get(t).push(c);
  }
  const order = ["Objective", "Gambit", "Ploy", "Upgrade", "Spell", "Unknown"];
  const keys = Array.from(byType.keys()).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  const lines = [];
  for (const k of keys) {
    lines.push(`== ${k} (${byType.get(k).length}) ==`);
    for (const c of byType.get(k)) {
      lines.push(`${c.id} - ${c.name}`);
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

/* --------------------------- UI: Home + Settings --------------------------- */
const homeOverlay = document.getElementById("homeOverlay");
const settingsOverlay = document.getElementById("settingsOverlay");

const btnStartGame = document.getElementById("btnStartGame");
const btnContinueGame = document.getElementById("btnContinueGame");
const btnSettings = document.getElementById("btnSettings");

const playerDeckLinkInput = document.getElementById("playerDeckLinkInput");
const aiDifficultySelect   = document.getElementById("aiDifficultySelect");
const aiDeckModeSelect = document.getElementById("aiDeckModeSelect");
const aiDeckLinkField = document.getElementById("aiDeckLinkField");
const aiDeckLinkInput = document.getElementById("aiDeckLinkInput");
const settingsPreview = document.getElementById("settingsPreview");

const btnSaveSettings = document.getElementById("btnSaveSettings");
const btnCloseSettings = document.getElementById("btnCloseSettings");

const deckPanel = document.getElementById("deckPanel");
const deckPanelBody = document.getElementById("deckPanelBody");

let SETTINGS = loadSettings();

function hasSave() {
  return !!localStorage.getItem(STORAGE.SAVE);
}

function showHome() {
  if (homeOverlay) homeOverlay.style.display = "block";
  if (settingsOverlay) settingsOverlay.style.display = "none";
  if (btnContinueGame) btnContinueGame.disabled = !hasSave();
}

function hideHome() {
  if (homeOverlay) homeOverlay.style.display = "none";
}

function showSettings() {
  if (settingsOverlay) settingsOverlay.style.display = "block";
  if (homeOverlay) homeOverlay.style.display = "none";

  if (playerDeckLinkInput) playerDeckLinkInput.value = SETTINGS.playerDeckLink || DEFAULT_PLAYER_DECK_LINK;
  if (aiDeckModeSelect) aiDeckModeSelect.value = SETTINGS.aiDeckMode || "default";
  if (aiDeckLinkInput) aiDeckLinkInput.value = SETTINGS.aiDeckLink || DEFAULT_AI_DECK_LINK;
  if (aiDifficultySelect) aiDifficultySelect.value = SETTINGS.aiDifficulty || "medium";
  syncAiDeckLinkFieldVisibility();
  refreshSettingsPreview().catch(() => {});
}

function hideSettings() {
  if (settingsOverlay) settingsOverlay.style.display = "none";
  showHome();
}

function syncAiDeckLinkFieldVisibility() {
  const mode = aiDeckModeSelect?.value || "default";
  if (!aiDeckLinkField) return;
  aiDeckLinkField.style.display = mode === "preset" ? "block" : "none";
}

async function refreshSettingsPreview() {
  if (!settingsPreview) return;
  settingsPreview.value = "Loading library.csv...\n";
  const lib = await loadLibraryCsv();

  const rawPLink = playerDeckLinkInput?.value || DEFAULT_PLAYER_DECK_LINK;
  const pIds = parseUnderworldsDbDeckIds(rawPLink);
  const pDeck = buildDeckListFromIds(pIds, lib);
  const pText =
    pIds.length === 0
      ? "(No valid Player deck link / no deck= parameter found.)"
      : formatDeckListForText(pDeck);

  const mode = aiDeckModeSelect?.value || "default";
  let aText = "";
  if (mode === "preset") {
    const rawALink = aiDeckLinkInput?.value || DEFAULT_AI_DECK_LINK;
    const aIds = parseUnderworldsDbDeckIds(rawALink);
    const aDeck = buildDeckListFromIds(aIds, lib);
    aText =
      aIds.length === 0
        ? "(AI preset selected, but no valid AI deck link / no deck= found.)"
        : formatDeckListForText(aDeck);
  } else if (mode === "random") {
    aText = "(AI random selected. A random 32-card list will be generated on Start Game.)";
  } else {
    // Preview the default AI deck
    const aIds = parseUnderworldsDbDeckIds(DEFAULT_AI_DECK_LINK);
    const aDeck = buildDeckListFromIds(aIds, lib);
    aText = aIds.length > 0 ? formatDeckListForText(aDeck) : "(Default AI deck could not be loaded.)";
  }

  settingsPreview.value =
    `PLAYER DECK PREVIEW\n` +
    `-------------------\n` +
    `${pText}\n\n` +
    `AI DECK PREVIEW (${mode.toUpperCase()})\n` +
    `-------------------\n` +
    `${aText}\n`;
}

if (aiDeckModeSelect) {
  aiDeckModeSelect.addEventListener("change", () => {
    syncAiDeckLinkFieldVisibility();
    refreshSettingsPreview().catch(() => {});
  });
}
if (playerDeckLinkInput) {
  playerDeckLinkInput.addEventListener("input", () => refreshSettingsPreview().catch(() => {}));
}
if (aiDeckLinkInput) {
  aiDeckLinkInput.addEventListener("input", () => refreshSettingsPreview().catch(() => {}));
}

if (btnSettings) btnSettings.addEventListener("click", () => showSettings());
if (btnCloseSettings) btnCloseSettings.addEventListener("click", () => hideSettings());

if (btnSaveSettings) {
  btnSaveSettings.addEventListener("click", async () => {
    SETTINGS = {
      playerDeckLink: String(playerDeckLinkInput?.value || "").trim(),
      aiDeckMode: String(aiDeckModeSelect?.value || "default"),
      aiDeckLink: String(aiDeckLinkInput?.value || "").trim(),
      aiDifficulty: String(aiDifficultySelect?.value || "medium"),
    };
    saveSettings(SETTINGS);
    await refreshSettingsPreview().catch(() => {});
    if (typeof Swal !== "undefined") {
      await Swal.fire({ title: "Saved", text: "Settings saved.", icon: "success", timer: 900, showConfirmButton: false });
    }
  });
}

/* --------------------------- Three.js setup (existing) --------------------------- */
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);

camera.position.set(0, 80, 90);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const light = new THREE.DirectionalLight(0xffffff, 0.8);
light.position.set(10, 20, 10);
scene.add(light);

const minY = 30;
const maxY = 200;
const minZ = 40;
const maxZ = 260;
const scrollSpeed = 0.15;

function onWheel(event) {
  const delta = event.deltaY * scrollSpeed;

  camera.position.y += delta;
  camera.position.y = THREE.MathUtils.clamp(camera.position.y, minY, maxY);

  camera.position.z += delta;
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, minZ, maxZ);

  camera.lookAt(0, 0, 0);
}
window.addEventListener("wheel", onWheel, { passive: true });

const boardPresets = [
  [
    [0, 0, 0, 0, 1, 1, 1, 1],
    [0, 0, 0, 1, 1, "S", 1, 1, 0],
    [0, 0, 0, 1, "S", 1, 1, "S", 1, 0],
    [0, 0, 1, 1, 1, "S", "S", 1, 1],
    [0, 0, 1, 1, "S", 1, 1, 1, "S", 1],
    [0, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [0, 0, 1, 1, "S", 1, 1, 1, "S", 1],
    [0, 0, 1, 1, 1, "S", "S", 1, 1],
    [0, 0, 0, 1, "S", 1, 1, "S", 1],
    [0, 0, 0, 1, 1, "S", 1, 1],
    [0, 0, 0, 0, 1, 1, 1, 1],
  ],
];
const hexMap = boardPresets[0];

const hexRadius = 4;
const hexWidth = Math.sqrt(3) * hexRadius;
const hexHeight = 1.5 * hexRadius;
const rowCount = hexMap.length;
const colCount = Math.max(...hexMap.map((r) => r.length));
const boardPixelWidth = colCount * hexWidth + hexWidth / 2;
const boardPixelHeight = rowCount * hexHeight;
const offsetX = -boardPixelWidth / 2 + hexWidth / 2;
const offsetY = -boardPixelHeight / 2 + hexHeight / 2;

// convert hex coordinates (row, col) to pixel position
function hexToPixel(row, col) {
  const x = col * hexWidth + (row % 2) * (hexWidth / 2);
  const y = row * hexHeight;
  return { x: x + offsetX, y: y + offsetY };
}

function axialToCube(row, col) {
  const q = col - (row - (row & 1)) / 2;
  const r = row;
  const x = q;
  const z = r;
  const y = -x - z;
  return [x, y, z];
}
function hexDistance(r1, c1, r2, c2) {
  const [x1, y1, z1] = axialToCube(r1, c1);
  const [x2, y2, z2] = axialToCube(r2, c2);
  return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2), Math.abs(z1 - z2));
}

function createHexGeometry(radius) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 6;
    const x = radius * Math.cos(angle);
    const y = radius * Math.sin(angle);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
}
const hexGeometry = createHexGeometry(hexRadius);

// spawn hex markers
function createTextLabel(text, size = 64, color = "white") {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.font = `bold ${size * 0.8}px Arial`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, size / 2, size / 2);
  const texture = new THREE.CanvasTexture(canvas);
  const spriteMaterial = new THREE.SpriteMaterial({ map: texture });
  const sprite = new THREE.Sprite(spriteMaterial);
  const scaleFactor = 0.1 * hexRadius * 10;
  sprite.scale.set(scaleFactor, scaleFactor, scaleFactor);
  return sprite;
}

// Unit arrays and stats
const units = [];
const playerUnits = [];
const aiUnits = [];

// Player fighters (Kainan's Reapers)
const playerStatPresets = [
  {
    name: "Kainan",
    defend: "1 Shield",
    wounds: 6,
    move: 2,
    glory: 3,
    attack1: { range: 1, toHit: "2 Hammers", damage: 3 },
    attack2: { range: 2, toHit: "2 Hammers", damage: 2 },
  },
  {
    name: "Khentu",
    defend: "1 Shield",
    wounds: 2,
    move: 2,
    glory: 1,
    attack1: { range: 1, toHit: "2 Hammers", damage: 2 },
    attack2: { range: 2, toHit: "2 Hammers", damage: 1 },
  },
  {
    name: "Senha",
    defend: "1 Shield",
    wounds: 2,
    move: 2,
    glory: 1,
    attack1: { range: 1, toHit: "3 Swords", damage: 1 },
    attack2: null,
  },
  {
    name: "Karu",
    defend: "1 Shield",
    wounds: 2,
    move: 2,
    glory: 1,
    attack1: { range: 1, toHit: "2 Hammers", damage: 1 },
    attack2: null,
  },
  {
    name: "Hakor",
    defend: "1 Dodge",
    wounds: 2,
    move: 2,
    glory: 1,
    attack1: { range: 1, toHit: "2 Hammers", damage: 2 },
    attack2: null,
  },
  {
    name: "Nohem",
    defend: "1 Dodge",
    wounds: 2,
    move: 2,
    glory: 0,
    attack1: { range: 3, toHit: "2 Hammers", damage: 1 },
    attack2: null,
  },
];

// AI fighters (Grinkrak's Looncourt)
const aiStatPresets = [
  {
    name: "Grinkrak",
    defend: "1 Shield",
    wounds: 3,
    move: 3,
    glory: 1,
    attack1: { range: 1, toHit: "2 Hammers", damage: 2 },
    attack2: null,
  },
  {
    name: "Grib",
    defend: "1 Shield",
    wounds: 3,
    move: 4,
    glory: 1,
    attack1: { range: 2, toHit: "2 Hammers", damage: 2 },
    attack2: null,
  },
  {
    name: "Skolko & Pronk",
    defend: "1 Shield",
    wounds: 3,
    move: 2,
    glory: 1,
    attack1: { range: 4, toHit: "2 Hammers", damage: 1 },
    attack2: null,
  },
  {
    name: "Snark",
    defend: "1 Shield",
    wounds: 2,
    move: 3,
    glory: 1,
    attack1: { range: 1, toHit: "2 Hammers", damage: 2 },
    attack2: null,
  },
  {
    name: "Snorbo",
    defend: "1 Dodge",
    wounds: 2,
    move: 3,
    glory: 1,
    attack1: { range: 3, toHit: "3 Hammers", damage: 1 },
    attack2: null,
  },
  {
    name: "Burk",
    defend: "1 Shield",
    wounds: 2,
    move: 3,
    glory: 1,
    attack1: { range: 1, toHit: "2 Swords", damage: 1 },
    attack2: null,
  },
  {
    name: "Nagz",
    defend: "1 Shield",
    wounds: 2,
    move: 3,
    glory: 1,
    attack1: { range: 1, toHit: "2 Swords", damage: 1 },
    attack2: null,
  },
];

// healthbars
function addHealthBarToUnit(unit) {
  const stats = unit.userData.stats || {};
  const maxWounds = stats.wounds ?? 1;

  if (typeof stats.currentWounds !== "number") {
    stats.currentWounds = maxWounds;
  }

  const barWidth = 1.8;
  const barHeight = 0.25;

  const bgGeometry = new THREE.PlaneGeometry(barWidth, barHeight);
  const fgGeometry = new THREE.PlaneGeometry(barWidth, barHeight);

  const bgMaterial = new THREE.MeshBasicMaterial({
    color: 0x550000,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.8,
  });

  const fgMaterial = new THREE.MeshBasicMaterial({
    color: 0x00ff00,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
  });

  const bgMesh = new THREE.Mesh(bgGeometry, bgMaterial);
  const fgMesh = new THREE.Mesh(fgGeometry, fgMaterial);

  const group = new THREE.Group();
  group.position.set(0, 1.5, 0);
  bgMesh.position.set(0, 0, 0);
  fgMesh.position.set(0, 0, 0.01);

  group.add(bgMesh);
  group.add(fgMesh);

  unit.add(group);

  unit.userData.healthBar = {
    group,
    bgMesh,
    fgMesh,
    maxWounds,
  };

  updateHealthBar(unit);
}

function updateHealthBar(unit) {
  const stats = unit.userData.stats || {};
  const barData = unit.userData.healthBar;
  if (!barData) return;

  const current = Math.max(0, Math.min(barData.maxWounds, stats.currentWounds));
  const ratio = current / barData.maxWounds;

  barData.fgMesh.scale.x = ratio;
  barData.fgMesh.position.x = -(1 - ratio) * (barData.fgMesh.geometry.parameters.width / 2);
}

// Spawn unit on S-hex, assigning it the next fighter profile for that warband
function spawnUnit(row, col, isTopHalf) {
  if (isTopHalf && aiUnits.length >= aiStatPresets.length) return;
  if (!isTopHalf && playerUnits.length >= playerStatPresets.length) return;

  const geo = new THREE.BoxGeometry(1.5, 1.5, 1.5);
  const color = isTopHalf ? 0x0000ff : 0x00ff00;
  const mat = new THREE.MeshPhongMaterial({ color });
  const mesh = new THREE.Mesh(geo, mat);
  const pos = hexToPixel(row, col);
  mesh.position.set(pos.x, 1, pos.y);
  mesh.userData.row = row;
  mesh.userData.col = col;
  mesh.userData.team = isTopHalf ? "ai" : "player";

  let baseStats;
  if (isTopHalf) {
    const presetIndex = aiUnits.length;
    baseStats = { ...aiStatPresets[presetIndex] };
  } else {
    const presetIndex = playerUnits.length;
    baseStats = { ...playerStatPresets[presetIndex] };
  }

  mesh.userData.stats = baseStats;
  mesh.userData.hasChargedThisCycle = false;

  addHealthBarToUnit(mesh);

  scene.add(mesh);
  units.push(mesh);
  if (isTopHalf) aiUnits.push(mesh);
  else playerUnits.push(mesh);
}

// Board
const hexes = [];
function addHexAt(row, col, cellType) {
  const { x, y } = hexToPixel(row, col);
  let material;
  if (cellType === "S") {
    material = new THREE.MeshPhongMaterial({ color: 0xffd700 });
  } else if (cellType === 1) {
    material = new THREE.MeshPhongMaterial({ color: 0x808080 });
  }
  const hexMesh = new THREE.Mesh(hexGeometry, material);
  hexMesh.rotation.x = -Math.PI / 2;
  hexMesh.position.set(x, 0, y);
  hexMesh.userData.row = row;
  hexMesh.userData.col = col;
  scene.add(hexMesh);

  const edges = new THREE.EdgesGeometry(hexGeometry);
  const lineMaterial = new THREE.LineBasicMaterial({ color: 0x000000 });
  const borderMesh = new THREE.LineSegments(edges, lineMaterial);
  borderMesh.rotation.x = -Math.PI / 2;
  borderMesh.position.set(x, 0.01, y);
  scene.add(borderMesh);

  if (cellType === "S") {
    const label = createTextLabel("X", 128, "red");
    label.position.set(x, 0.3, y);
    scene.add(label);

    const isTopHalf = row < rowCount / 2;
    spawnUnit(row, col, isTopHalf);
  }

  hexes.push({ row, col, mesh: hexMesh, border: borderMesh, x, y });
}

for (let row = 0; row < rowCount; row++) {
  for (let col = 0; col < hexMap[row].length; col++) {
    const cell = hexMap[row][col];
    if (cell) addHexAt(row, col, cell);
  }
}

/* --------------------------- Player deck from Settings --------------------------- */
let playerDeckList = [];
let aiDeckList = [];

// Separated stacks for each side
let playerObjectiveDeck = [];  // shuffled objective cards
let playerPowerDeck     = [];  // shuffled power cards (gambits, upgrades, etc.)
let aiObjectiveDeck     = [];
let aiPowerDeck         = [];

// Opening hands drawn at game start
let playerObjectiveHand = [];  // 3 objectives
let playerPowerHand     = [];  // 5 power cards
let aiObjectiveHand     = [];
let aiPowerHand         = [];

/* Utility: Fisher-Yates shuffle (returns a new array) */
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function drawOpeningHands() {
  // Draw 3 objectives + 5 power cards for each side at game start
  playerObjectiveHand = playerObjectiveDeck.splice(0, 3);
  playerPowerHand     = playerPowerDeck.splice(0, 5);
  aiObjectiveHand     = aiObjectiveDeck.splice(0, 3);
  aiPowerHand         = aiPowerDeck.splice(0, 5);

  // Update HTML panels (spawnHandCards called separately after scene is ready)
  renderHandPanels();
  if (typeof spawnHandCards === "function") spawnHandCards();
}

// Called at the start of rounds 2 and 3.
// Discards played cards, then refills each side back to 5 power + 3 objectives.
function drawNewRoundCards() {
  // ── Player: remove played meshes from scene, keep unplayed ones ────────────
  playerPowHandMeshes = playerPowHandMeshes.filter((m) => {
    if (m.userData.played) { scene.remove(m); return false; }
    return true;
  });
  playerObjHandMeshes = playerObjHandMeshes.filter((m) => {
    if (m.userData.played) { scene.remove(m); return false; }
    return true;
  });
  playerPowerHand     = playerPowHandMeshes.map((m) => m.userData.card);
  playerObjectiveHand = playerObjHandMeshes.map((m) => m.userData.card);

  // ── AI: same ────────────────────────────────────────────────────────────────
  aiPowHandMeshes = aiPowHandMeshes.filter((m) => {
    if (m.userData.played) { scene.remove(m); return false; }
    return true;
  });
  aiObjHandMeshes = aiObjHandMeshes.filter((m) => {
    if (m.userData.played) { scene.remove(m); return false; }
    return true;
  });
  aiPowerHand     = aiPowHandMeshes.map((m) => m.userData.card);
  aiObjectiveHand = aiObjHandMeshes.map((m) => m.userData.card);

  // ── Refill to targets: 5 power + 3 objectives each ─────────────────────────
  const pPowNew = playerPowerDeck.splice(0, Math.max(0, 5 - playerPowerHand.length));
  const pObjNew = playerObjectiveDeck.splice(0, Math.max(0, 3 - playerObjectiveHand.length));
  const aiPowNew = aiPowerDeck.splice(0, Math.max(0, 5 - aiPowerHand.length));
  const aiObjNew = aiObjectiveDeck.splice(0, Math.max(0, 3 - aiObjectiveHand.length));

  playerPowerHand.push(...pPowNew);
  playerObjectiveHand.push(...pObjNew);
  aiPowerHand.push(...aiPowNew);
  aiObjectiveHand.push(...aiObjNew);

  // Re-render panels and rebuild 3D meshes
  renderHandPanels();
  if (typeof spawnHandCards === "function") spawnHandCards();
}

function pickRandomCardsFromLibrary(n = 32) {
  if (!LIBRARY_ROWS || LIBRARY_ROWS.length === 0) return [];
  const indices = Array.from({ length: LIBRARY_ROWS.length }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const chosen = indices.slice(0, Math.min(n, indices.length)).map((i) => LIBRARY_ROWS[i]);
  return chosen.map((r) => ({
    id: String(r["Number"] || "").trim().toUpperCase(),
    name: String(r["Name"] || "").trim() || "[Unnamed]",
    type: String(r["Type"] || "").trim() || "Unknown",
    deck: String(r["Deck"] || "").trim(),
  }));
}

function buildDefaultAiDeck() {
  // Prefer a real rivals deck if present, otherwise just take first 32
  if (!LIBRARY_ROWS || LIBRARY_ROWS.length === 0) return [];
  const preferredDeckNames = [
    "Edge of the Knife Rivals Deck",
    "Tooth and Claw Rivals Deck",
    "Force of Frost Rivals Deck",
  ];
  for (const dn of preferredDeckNames) {
    const filtered = LIBRARY_ROWS.filter((r) => String(r["Deck"] || "") === dn);
    if (filtered.length >= 24) {
      const take = filtered.slice(0, Math.min(32, filtered.length));
      return take.map((r) => ({
        id: String(r["Number"] || "").trim().toUpperCase(),
        name: String(r["Name"] || "").trim() || "[Unnamed]",
        type: String(r["Type"] || "").trim() || "Unknown",
        deck: String(r["Deck"] || "").trim(),
      }));
    }
  }
  const take = LIBRARY_ROWS.slice(0, Math.min(32, LIBRARY_ROWS.length));
  return take.map((r) => ({
    id: String(r["Number"] || "").trim().toUpperCase(),
    name: String(r["Name"] || "").trim() || "[Unnamed]",
    type: String(r["Type"] || "").trim() || "Unknown",
    deck: String(r["Deck"] || "").trim(),
  }));
}

function renderDeckPanel() {
  if (!deckPanel || !deckPanelBody) return;

  if (!playerDeckList || playerDeckList.length === 0) {
    deckPanel.style.display = "none";
    return;
  }

  deckPanel.style.display = "block";
  const byType = new Map();
  for (const c of playerDeckList) {
    const t = c.type || "Unknown";
    if (!byType.has(t)) byType.set(t, []);
    byType.get(t).push(c);
  }

  const order = ["Objective", "Gambit", "Ploy", "Upgrade", "Spell", "Unknown"];
  const keys = Array.from(byType.keys()).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  const lines = [];
  for (const k of keys) {
    lines.push(`<div class="sectionTitle">${k} (${byType.get(k).length})</div>`);
    for (const c of byType.get(k)) {
      lines.push(`<div class="cardLine">${c.id} - ${escapeHtml(c.name)}</div>`);
    }
  }

  deckPanelBody.innerHTML = lines.join("");
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/* ─── Hand display panels ─── */
function renderHandPanels() {
  renderPlayerHandPanel();
  renderAiHandPanel();
}

function makeCardLines(hand, emptyMsg) {
  if (!hand || hand.length === 0) return `<div style="opacity:0.6">${emptyMsg}</div>`;
  return hand
    .map(
      (c) =>
        `<div class="cardLine" title="${escapeHtml(c.description || "")}">` +
        `<b>${c.id}</b> – ${escapeHtml(c.name)}` +
        (c.glory ? ` <span style="color:#ffd700">[${escapeHtml(c.glory)}]</span>` : "") +
        (c.objType ? ` <span style="opacity:0.7">(${escapeHtml(c.objType)})</span>` : "") +
        `</div>`
    )
    .join("");
}

function renderPlayerHandPanel() {
  const el = document.getElementById("playerHandPanel");
  if (!el) return;
  el.style.display = "block";

  const objCount  = playerObjectiveDeck.length;
  const powCount  = playerPowerDeck.length;

  el.innerHTML =
    `<h3>Your Hand</h3>` +
    `<div class="sectionTitle">Objectives (${playerObjectiveHand.length} in hand, ${objCount} in deck)</div>` +
    makeCardLines(playerObjectiveHand, "No objectives drawn") +
    `<div class="sectionTitle" style="margin-top:8px">Power Cards (${playerPowerHand.length} in hand, ${powCount} in deck)</div>` +
    makeCardLines(playerPowerHand, "No power cards drawn");
}

function renderAiHandPanel() {
  const el = document.getElementById("aiHandPanel");
  if (!el) return;
  el.style.display = "block";

  const objCount  = aiObjectiveDeck.length;
  const powCount  = aiPowerDeck.length;

  // AI hand is shown face-down count only (no peeking!)
  el.innerHTML =
    `<h3>AI Hand</h3>` +
    `<div class="sectionTitle">Objectives: ${aiObjectiveHand.length} in hand, ${objCount} in deck</div>` +
    `<div class="sectionTitle" style="margin-top:4px">Power Cards: ${aiPowerHand.length} in hand, ${powCount} in deck</div>`;
}

async function initDecksFromSettingsForNewGame() {
  const lib = await loadLibraryCsv();

  // Player deck — fall back to default link if settings are empty
  const rawPlayerLink = SETTINGS.playerDeckLink || DEFAULT_PLAYER_DECK_LINK;
  const pIds = parseUnderworldsDbDeckIds(rawPlayerLink);
  playerDeckList = pIds.length > 0 ? buildDeckListFromIds(pIds, lib) : [];

  // Split player deck into objectives vs power cards
  playerObjectiveDeck = shuffle(playerDeckList.filter((c) => c.type === "Objective"));
  playerPowerDeck = shuffle(playerDeckList.filter((c) => c.type !== "Objective"));

  renderDeckPanel();

  // AI deck — use default link when mode is "default"
  const mode = SETTINGS.aiDeckMode || "default";
  if (mode === "preset") {
    const rawAiLink = SETTINGS.aiDeckLink || DEFAULT_AI_DECK_LINK;
    const aIds = parseUnderworldsDbDeckIds(rawAiLink);
    aiDeckList = aIds.length > 0 ? buildDeckListFromIds(aIds, lib) : [];
  } else if (mode === "random") {
    aiDeckList = pickRandomCardsFromLibrary(32);
  } else {
    // "default" now uses the hardcoded default AI deck link
    const aIds = parseUnderworldsDbDeckIds(DEFAULT_AI_DECK_LINK);
    aiDeckList = aIds.length > 0 ? buildDeckListFromIds(aIds, lib) : buildDefaultAiDeck();
  }

  // Split AI deck into objectives vs power cards
  aiObjectiveDeck = shuffle(aiDeckList.filter((c) => c.type === "Objective"));
  aiPowerDeck = shuffle(aiDeckList.filter((c) => c.type !== "Objective"));

  // Draw opening hands
  drawOpeningHands();

  // Append AI deck list into AI panel as a collapsed preview
  const aiLog = document.getElementById("aiLog");
  if (aiLog) {
    const preview = aiDeckList.slice(0, 8).map((c) => `${c.id} - ${escapeHtml(c.name)}`).join("<br>");
    const more = aiDeckList.length > 8 ? `<br>... (+${aiDeckList.length - 8} more)` : "";
    aiLog.innerHTML =
      `Waiting for AI activation.<br><br>` +
      `<b>AI Deck (${escapeHtml(mode)}):</b><br>` +
      `${preview}${more}`;
  }
}

/* --------------------------- Card deck visuals (existing) --------------------------- */
// Card deck – each card = one player's mini's stats
const deckCards = [];
const drawnCards = [];
const cardWidth = 5;
const cardHeight = 7;
const cardDepth = 0.2;
const cardGeometry = new THREE.BoxGeometry(cardWidth, cardHeight, cardDepth);

function createUnitCardTexture(unit, index) {
  const stats = unit.userData.stats;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#444";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#fff";
  ctx.font = "30px Arial";

  const title = stats.name || `Unit #${index + 1}`;
  ctx.fillText(title, 30, 40);

  ctx.font = "22px Arial";
  ctx.fillText(`Defend: ${stats.defend}`, 30, 80);
  ctx.fillText(`Wounds: ${stats.wounds}`, 30, 110);
  ctx.fillText(`Move: ${stats.move}`, 30, 140);
  ctx.fillText(`Glory: ${stats.glory}`, 30, 170);

  let y = 205;
  if (stats.attack1) {
    ctx.fillText(
      `Atk 1: R${stats.attack1.range}, ${stats.attack1.toHit}, ${stats.attack1.damage} dmg`,
      30,
      y
    );
    y += 30;
  }
  if (stats.attack2) {
    ctx.fillText(
      `Atk 2: R${stats.attack2.range}, ${stats.attack2.toHit}, ${stats.attack2.damage} dmg`,
      30,
      y
    );
  }

  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

// Deck stacked on the right
const deckX = boardPixelWidth / 2 + 10;
const deckZ = 0;
const deckY = cardHeight / 2;

playerUnits.forEach((unit, idx) => {
  const texture = createUnitCardTexture(unit, idx);
  const mat = new THREE.MeshBasicMaterial({ map: texture });
  const card = new THREE.Mesh(cardGeometry, mat);
  card.position.set(deckX, deckY + idx * 0.05, deckZ);
  card.userData.inDeck = true;
  card.userData.unit = unit;
  scene.add(card);
  deckCards.push(card);
});

/* ─────────────────────── Objective / Power-step card system ─────────────────────── *
 *  After initDecksFromSettingsForNewGame() draws the opening hands we call
 *  spawnHandCards() which:
 *    • spawns a face-down "deck stack" mesh for each of the 4 stacks
 *    • spawns one face-up mesh per card in each hand
 *  Clicking a hand card during a power step calls the appropriate play* function.
 * ──────────────────────────────────────────────────────────────────────────────────── */

// ── card colours ──────────────────────────────────────────────────────────────
const TYPE_COLORS = {
  Objective : "#7a4800",
  Gambit    : "#003a00",
  Ploy      : "#003a00",
  Spell     : "#1a003a",
  Upgrade   : "#00003a",
  Unknown   : "#333333",
};

// ── card-mesh registries ───────────────────────────────────────────────────────
// Each entry: { mesh, card (data), played }
let playerObjHandMeshes  = [];   // up to 3 objective hand cards
let playerPowHandMeshes  = [];   // up to 5 power-card hand cards
let aiObjHandMeshes      = [];
let aiPowHandMeshes      = [];

// Deck-stack placeholder meshes (face-down piles)
let playerObjDeckMesh    = null;
let playerPowDeckMesh    = null;
let aiObjDeckMesh        = null;
let aiPowDeckMesh        = null;

// ── texture helpers ────────────────────────────────────────────────────────────
function makeCardBackTexture(label, color) {
  const cv = document.createElement("canvas");
  cv.width = 512; cv.height = 256;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = color || "#222";
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.strokeStyle = "rgba(255,255,255,0.25)";
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, cv.width - 8, cv.height - 8);
  ctx.fillStyle = "#fff";
  ctx.font = "bold 28px Arial";
  ctx.textAlign = "center";
  ctx.fillText(label, cv.width / 2, cv.height / 2 - 14);
  ctx.font = "18px Arial";
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.fillText("(face down)", cv.width / 2, cv.height / 2 + 18);
  ctx.textAlign = "left";
  return new THREE.CanvasTexture(cv);
}

function makeCardFaceTexture(card) {
  const cv = document.createElement("canvas");
  cv.width = 512; cv.height = 256;
  const ctx = cv.getContext("2d");

  // background colour by type
  const bg = TYPE_COLORS[card.type] || TYPE_COLORS.Unknown;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, cv.width - 6, cv.height - 6);

  // type badge
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.fillRect(0, 0, cv.width, 36);
  ctx.fillStyle = "#ffd700";
  ctx.font = "bold 20px Arial";
  ctx.fillText(card.type.toUpperCase(), 14, 26);

  // glory / cost badge (top-right)
  if (card.glory) {
    ctx.fillStyle = "#ffd700";
    ctx.font = "bold 22px Arial";
    ctx.textAlign = "right";
    ctx.fillText(`[${card.glory}]`, cv.width - 10, 26);
    ctx.textAlign = "left";
  }

  // name
  ctx.fillStyle = "#fff";
  ctx.font = "bold 24px Arial";
  const name = card.name || card.id;
  ctx.fillText(name.length > 28 ? name.slice(0, 26) + "…" : name, 14, 60);

  // card id
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = "16px Arial";
  ctx.fillText(card.id, 14, 82);

  // description (word-wrapped)
  ctx.fillStyle = "#ddd";
  ctx.font = "15px Arial";
  const desc = card.description || "";
  const words = desc.split(" ");
  let line = "";
  let y = 108;
  const maxW = cv.width - 28;
  for (const w of words) {
    const test = line ? line + " " + w : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, 14, y);
      y += 20;
      line = w;
      if (y > cv.height - 10) { ctx.fillText("…", 14, y); break; }
    } else {
      line = test;
    }
  }
  if (y <= cv.height - 10) ctx.fillText(line, 14, y);

  return new THREE.CanvasTexture(cv);
}

// ── spawn helpers ──────────────────────────────────────────────────────────────
const HAND_CARD_W = cardWidth;
const HAND_CARD_H = cardHeight;

// Board layout constants for hand positions
//   Player hand: bottom of board (positive Z)
//   AI hand:     top of board (negative Z)
const PLAYER_HAND_Z  = boardPixelHeight / 2 + 9;   // just beyond board edge
const PLAYER_OBJ_X0  = -(cardWidth * 4);             // objectives: left cluster
const PLAYER_POW_X0  =  (cardWidth * 0.5);            // power cards: right cluster

const AI_HAND_Z      = -(boardPixelHeight / 2 + 9);
const AI_OBJ_X0      = -(cardWidth * 4);
const AI_POW_X0      =  (cardWidth * 0.5);

const STACK_Y        = cardDepth / 2 + 0.1;

function spawnDeckStack(label, color, x, z) {
  // Slightly thicker box to represent a face-down pile, standing upright like unit cards
  const geo = new THREE.BoxGeometry(cardWidth, cardHeight, cardDepth * 6);
  const mat = new THREE.MeshBasicMaterial({ map: makeCardBackTexture(label, color), side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  // Stand upright (same as unit cards — no rotation needed)
  mesh.position.set(x, cardHeight / 2, z);
  mesh.userData.isDeckStack = true;
  scene.add(mesh);
  return mesh;
}

function spawnHandCard(card, x, z, faceUp) {
  const tex = faceUp ? makeCardFaceTexture(card) : makeCardBackTexture(card.type, TYPE_COLORS[card.type]);
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(cardGeometry, mat);
  // Stand upright like the existing unit stat cards — no rotation
  mesh.position.set(x, cardHeight / 2, z);
  mesh.userData.isHandCard = true;
  mesh.userData.card = card;
  mesh.userData.played = false;
  scene.add(mesh);
  return mesh;
}

function removeHandMeshes(arr) {
  arr.forEach((m) => scene.remove(m));
  arr.length = 0;
}

// ── main spawn function (called from drawOpeningHands) ────────────────────────
function spawnHandCards() {
  // Remove any existing meshes (e.g. on restart)
  removeHandMeshes(playerObjHandMeshes);
  removeHandMeshes(playerPowHandMeshes);
  removeHandMeshes(aiObjHandMeshes);
  removeHandMeshes(aiPowHandMeshes);
  if (playerObjDeckMesh) { scene.remove(playerObjDeckMesh); playerObjDeckMesh = null; }
  if (playerPowDeckMesh) { scene.remove(playerPowDeckMesh); playerPowDeckMesh = null; }
  if (aiObjDeckMesh)     { scene.remove(aiObjDeckMesh);     aiObjDeckMesh     = null; }
  if (aiPowDeckMesh)     { scene.remove(aiPowDeckMesh);     aiPowDeckMesh     = null; }

  const spacing = cardWidth + 1.2;
  // Stack sits at same Z as the hand but offset to the far left
  const stackZ   = PLAYER_HAND_Z;
  const aiStackZ = AI_HAND_Z;
  const STACK_X_OFFSET = -(cardWidth * 6);  // place stack well to the left of hand cards

  // ── Player objective stack & hand ──────────────────────────────────────────
  if (playerObjectiveDeck.length > 0) {
    playerObjDeckMesh = spawnDeckStack(
      `Obj Deck (${playerObjectiveDeck.length})`, "#5c3000",
      PLAYER_OBJ_X0 + STACK_X_OFFSET, stackZ
    );
  }
  playerObjectiveHand.forEach((card, i) => {
    const mesh = spawnHandCard(card, PLAYER_OBJ_X0 + i * spacing, PLAYER_HAND_Z, true);
    playerObjHandMeshes.push(mesh);
  });

  // ── Player power stack & hand ──────────────────────────────────────────────
  if (playerPowerDeck.length > 0) {
    playerPowDeckMesh = spawnDeckStack(
      `Power Deck (${playerPowerDeck.length})`, "#00300a",
      PLAYER_POW_X0 + STACK_X_OFFSET, stackZ
    );
  }
  playerPowerHand.forEach((card, i) => {
    const mesh = spawnHandCard(card, PLAYER_POW_X0 + i * spacing, PLAYER_HAND_Z, true);
    playerPowHandMeshes.push(mesh);
  });

  // ── AI objective stack & hand (face-down) ─────────────────────────────────
  if (aiObjectiveDeck.length > 0) {
    aiObjDeckMesh = spawnDeckStack(
      `AI Obj Deck (${aiObjectiveDeck.length})`, "#5c0000",
      AI_OBJ_X0 + STACK_X_OFFSET, aiStackZ
    );
  }
  aiObjectiveHand.forEach((card, i) => {
    const mesh = spawnHandCard(card, AI_OBJ_X0 + i * spacing, AI_HAND_Z, false);
    aiObjHandMeshes.push(mesh);
  });

  // ── AI power stack & hand (face-down) ─────────────────────────────────────
  if (aiPowerDeck.length > 0) {
    aiPowDeckMesh = spawnDeckStack(
      `AI Power Deck (${aiPowerDeck.length})`, "#00003a",
      AI_POW_X0 + STACK_X_OFFSET, aiStackZ
    );
  }
  aiPowerHand.forEach((card, i) => {
    const mesh = spawnHandCard(card, AI_POW_X0 + i * spacing, AI_HAND_Z, false);
    aiPowHandMeshes.push(mesh);
  });
}

// ── click-handler helpers ──────────────────────────────────────────────────────
function allPlayerCardMeshes() {
  return [...playerObjHandMeshes, ...playerPowHandMeshes];
}

async function onPlayerCardClicked(mesh) {
  if (!mesh || !mesh.userData.card) return;
  const card = mesh.userData.card;
  if (mesh.userData.played) {
    if (typeof Swal !== "undefined") {
      await Swal.fire({ title: card.name, html: escapeHtml(card.description || ""), icon: "info" });
    }
    return;
  }

  // Objectives are scored when conditions are met — just show info on click
  if (card.type === "Objective") {
    if (typeof Swal !== "undefined") {
      await Swal.fire({
        title: `Objective: ${card.name}`,
        html: escapeHtml(card.description || ""),
        icon: "info",
      });
    }
    return;
  }

  // Power cards can only be played during Power Step
  if (!isPowerStep) {
    if (typeof Swal !== "undefined") {
      await Swal.fire({
        title: "Not power step",
        text: `You can only play ${card.type} cards during a power step.`,
        icon: "info",
      });
    }
    return;
  }

  if (card.type === "Upgrade") {
    await playUpgradeCard(mesh, card);
  } else {
    await playPloyCard(mesh, card);
  }
}

/* --------------------------- Activation counters (existing) --------------------------- */
/* --------------------------- Activation counters (existing) --------------------------- */
const playerCounters = [];
const aiCounters = [];
const counterCount = 4;
const counterRadius = 1;
const counterGeometry = new THREE.CircleGeometry(counterRadius, 32);
const counterZStart = -boardPixelHeight / 2;
const playerCounterX = -boardPixelWidth / 2 - 5;
const aiCounterX = boardPixelWidth / 2 + 5;

function createCounter(x, index) {
  const mat = new THREE.MeshBasicMaterial({ color: 0x808080 });
  const counter = new THREE.Mesh(counterGeometry, mat);
  counter.rotation.x = -Math.PI / 2;
  counter.position.set(x, 0.1, counterZStart + index * 3.5);
  counter.userData.index = index;
  scene.add(counter);
  return counter;
}

for (let i = 0; i < counterCount; i++) {
  playerCounters.push(createCounter(playerCounterX, i));
  aiCounters.push(createCounter(aiCounterX, i));
}

/* --------------------------- Game state (existing) --------------------------- */
let currentRound = 1;
const maxRounds = 3;
const maxActivationsPerRound = 4;
let currentSide = "player"; // "player" | "ai"
let playerActivationsThisRound = 0;
let aiActivationsThisRound = 0;
let playerGlory = 0;
let aiGlory = 0;
let gameOver = false;

// Power step state
let isPowerStep = false;
let pendingPowerStep = null; // { lastActingSide }
let pendingRoundData = null; // { playerDone, aiDone, side }

// DOM hooks
const roundInfoEl = document.getElementById("roundInfo");
const turnInfoEl = document.getElementById("turnInfo");
const gloryInfoEl = document.getElementById("gloryInfo");
const powerStepPanelEl = document.getElementById("powerStepPanel");
const endPowerStepBtn = document.getElementById("endPowerStepBtn");
const aiLogEl = document.getElementById("aiLog");

function updateHUD() {
  if (roundInfoEl) {
    roundInfoEl.textContent = `Round ${currentRound} / ${maxRounds}`;
  }
  if (turnInfoEl) {
    const sideName = currentSide === "player" ? "Player" : "AI";
    const pLeft = maxActivationsPerRound - playerActivationsThisRound;
    const aLeft = maxActivationsPerRound - aiActivationsThisRound;
    const powerText = isPowerStep ? " (Power Step)" : "";
    turnInfoEl.textContent = `Turn: ${sideName}${powerText} (P activations left: ${pLeft}, AI activations left: ${aLeft})`;
  }
  if (gloryInfoEl) {
    gloryInfoEl.textContent = `Glory – Player: ${playerGlory} | AI: ${aiGlory}`;
  }
}
updateHUD();

function resetCountersForNewRound() {
  playerCounters.forEach((c) => c.material.color.set(0x808080));
  aiCounters.forEach((c) => c.material.color.set(0x808080));
}

function canSideAct(side) {
  if (gameOver) return false;
  if (side === "player") {
    return playerActivationsThisRound < maxActivationsPerRound;
  }
  return aiActivationsThisRound < maxActivationsPerRound;
}

function declareGameEndByGlory() {
  if (gameOver) return;
  gameOver = true;

  let title;
  if (playerGlory > aiGlory) {
    title = `Game over: Player wins on glory (${playerGlory} vs ${aiGlory})`;
  } else if (aiGlory > playerGlory) {
    title = `Game over: AI wins on glory (${aiGlory} vs ${playerGlory})`;
  } else {
    title = `Game over: Draw on glory (${playerGlory} vs ${aiGlory})`;
  }

  if (typeof Swal !== "undefined") {
    Swal.fire({
      title,
      icon: "info",
    });
  } else {
    alert(title);
  }
}

function checkLastSideStanding() {
  if (gameOver) return;

  const playerAlive = playerUnits.length > 0;
  const aiAlive = aiUnits.length > 0;

  if (playerAlive && aiAlive) return;

  gameOver = true;

  let title;
  if (playerAlive && !aiAlive) {
    title = "Game over: Player wins (last side standing)!";
  } else if (!playerAlive && aiAlive) {
    title = "Game over: AI wins (last side standing)!";
  } else {
    title = "Game over: Both warbands are wiped out (draw)!";
  }

  if (typeof Swal !== "undefined") {
    Swal.fire({
      title,
      icon: "info",
    });
  } else {
    alert(title);
  }
}

// forward declaration so triggerAITurn can call it
let aiMovement = null;

// --- Power step handling ----------------------------------------------------
function setAIRemarks(html) {
  if (aiLogEl) {
    aiLogEl.innerHTML = html;
  }
}

function enterPowerStep(lastActingSide) {
  if (gameOver) return;
  isPowerStep = true;
  pendingPowerStep = { lastActingSide: lastActingSide };
  if (powerStepPanelEl) {
    powerStepPanelEl.style.display = "block";
  }
  updateHUD();

  // AI automatically evaluates and plays its cards every power step
  setTimeout(() => { aiPlayPowerStepCards().catch(() => {}); }, 200);

  if (typeof Swal !== "undefined") {
    Swal.fire({
      title: "Power Step",
      html:
        `Last activation: <b>${lastActingSide === "player" ? "Player" : "AI"}</b>.<br><br>` +
        `Click your ploy/upgrade cards to play them, then press "End Power Step".`,
      icon: "info",
      confirmButtonText: "OK",
      allowOutsideClick: true,
      allowEscapeKey: true,
    });
  }
}

async function proceedAfterPowerStep() {
  if (!pendingRoundData) {
    isPowerStep = false;
    if (powerStepPanelEl) powerStepPanelEl.style.display = "none";
    updateHUD();
    return;
  }

  const { playerDone, aiDone, side } = pendingRoundData;
  pendingRoundData = null;

  isPowerStep = false;
  if (powerStepPanelEl) powerStepPanelEl.style.display = "none";

  if (playerDone && aiDone) {
    if (currentRound >= maxRounds) {
      declareGameEndByGlory();
    } else {
      currentRound++;
      playerActivationsThisRound = 0;
      aiActivationsThisRound = 0;
      resetCountersForNewRound();
      currentSide = "player";

      // Refill both hands at the top of the new round
      drawNewRoundCards();

      if (typeof Swal !== "undefined") {
        await Swal.fire({
          title: `Round ${currentRound} begins`,
          html: "Player has the first activation.<br><small style='opacity:.7'>Both sides drew new cards.</small>",
          icon: "info",
        });
      } else {
        alert(`Round ${currentRound} begins. Player goes first. New cards drawn.`);
      }
    }
  } else {
    currentSide = side === "player" ? "ai" : "player";
  }

  updateHUD();

  if (!gameOver && currentSide === "ai") {
    await triggerAITurn();
  }
}

async function endPowerStep() {
  if (!isPowerStep || gameOver) return;
  await proceedAfterPowerStep();
}

if (endPowerStepBtn) {
  endPowerStepBtn.addEventListener("click", () => {
    endPowerStep();
  });
}

function checkLastRoundGloryEnd() {
  if (
    currentRound >= maxRounds &&
    playerActivationsThisRound >= maxActivationsPerRound &&
    aiActivationsThisRound >= maxActivationsPerRound &&
    !gameOver
  ) {
    declareGameEndByGlory();
  }
}

async function consumeActivation(side) {
  if (!canSideAct(side)) {
    if (typeof Swal !== "undefined") {
      await Swal.fire({
        title: "No activations left",
        text: `${side === "player" ? "Player" : "AI"} has used all activations this round.`,
        icon: "warning",
      });
    } else {
      alert("No activations left for this side.");
    }
    return;
  }

  if (side === "player") {
    const idx = playerActivationsThisRound;
    if (playerCounters[idx]) {
      playerCounters[idx].material.color.set(0xff0000);
    }
    playerActivationsThisRound++;
  } else {
    const idx = aiActivationsThisRound;
    if (aiCounters[idx]) {
      aiCounters[idx].material.color.set(0xff0000);
    }
    aiActivationsThisRound++;
  }

  const playerDone = playerActivationsThisRound >= maxActivationsPerRound;
  const aiDone = aiActivationsThisRound >= maxActivationsPerRound;

  pendingRoundData = { playerDone, aiDone, side };
  enterPowerStep(side);
}

// AI auto-turn, but only when it is AI's activation and not in a power step
async function triggerAITurn() {
  if (gameOver || isPowerStep) return;
  if (currentSide !== "ai") return;
  if (!canSideAct("ai")) {
    checkLastRoundGloryEnd();
    return;
  }
  if (!aiMovement) return;
  if (aiUnits.length === 0) return;

  await aiTakeActivation();
}

// ── Objective kill tracking ───────────────────────────────────────────────────
let _playerKillCount = 0;

// Called whenever the player kills an enemy fighter.
// Checks each objective card in the player's hand for a "kill" surge condition
// and auto-scores any that are satisfied.
function tryScoreKillObjectives() {
  _playerKillCount++;

  playerObjHandMeshes.forEach((mesh) => {
    if (mesh.userData.played) return;          // already scored
    const card = mesh.userData.card;
    if (!card) return;
    const desc = (card.description || "").toLowerCase();
    const tags = (card.tags || "").toLowerCase();
    const isKillSurge =
      card.objType === "Surge" &&
      (desc.includes("slain") || desc.includes("taken out") || tags.includes("kill"));

    if (!isKillSurge) return;

    // Score it immediately
    mesh.userData.played = true;
    mesh.rotation.z = Math.PI / 8;

    const glory = parseInt(card.glory, 10) || 1;
    playerGlory += glory;
    updateHUD();
    renderHandPanels();

    if (typeof Swal !== "undefined") {
      Swal.fire({
        title: "Objective scored! ⚔️",
        html: `<b>${escapeHtml(card.name)}</b><br>${escapeHtml(card.description || "")}<br><br>Player gains <b>${glory} Glory</b>.`,
        icon: "success",
        timer: 3000,
        showConfirmButton: false,
      });
    }
  });
}

// Legacy alias so existing combat code still compiles
function tryScoreObjective() { tryScoreKillObjectives(); }

/* --------------------------- Movement controllers --------------------------- */
const playerMovement = createPlayerMovementController({
  scene,
  hexes,
  hexGeometry,
  hexToPixel,
  hexDistance,
});

aiMovement = createAIMovementController({
  scene,
  hexes,
  hexToPixel,
  hexDistance,
  playerUnits,
});

/* --------------------------- Hover-only fighter info --------------------------- */
const unitPopup = document.getElementById("unitPopup");
const unitPopupContent = document.getElementById("unitPopupContent");

let hoverUnit = null;
let hoverLastHitAt = 0;

function formatStatsText(unit) {
  const stats = unit.userData.stats || {};
  const teamLabel = unit.userData.team === "player" ? "Kainan's Reapers" : "Grinkrak's Looncourt";
  const currentWounds = typeof stats.currentWounds === "number" ? stats.currentWounds : stats.wounds;

  let text = "";
  text += `Team: ${teamLabel}\n`;
  text += `Defence: ${stats.defend}\n`;
  text += `Wounds: ${currentWounds} / ${stats.wounds}\n`;
  text += `Move: ${stats.move}\n`;
  text += `Glory: ${stats.glory}\n`;

  if (stats.attack1) {
    text += `Attack 1: Range ${stats.attack1.range}, ${stats.attack1.toHit}, ${stats.attack1.damage} dmg\n`;
  }
  if (stats.attack2) {
    text += `Attack 2: Range ${stats.attack2.range}, ${stats.attack2.toHit}, ${stats.attack2.damage} dmg\n`;
  }

  return text;
}

function showHoverPopup(unit) {
  if (!unitPopup || !unitPopupContent) return;
  const stats = unit.userData.stats || {};
  const statsText = formatStatsText(unit);

  unitPopupContent.innerHTML = `
    <h2>${escapeHtml(stats.name || "Unknown Fighter")}</h2>
    <div class="stats">${escapeHtml(statsText)}</div>
  `;
  unitPopup.style.display = "block";
}

function hideHoverPopup() {
  if (!unitPopup) return;
  unitPopup.style.display = "none";
  hoverUnit = null;
}

const hoverRaycaster = new THREE.Raycaster();
const hoverPointer = new THREE.Vector2();

renderer.domElement.addEventListener("pointermove", (event) => {
  hoverPointer.x = (event.clientX / window.innerWidth) * 2 - 1;
  hoverPointer.y = -(event.clientY / window.innerHeight) * 2 + 1;
  hoverRaycaster.setFromCamera(hoverPointer, camera);

  const hits = hoverRaycaster.intersectObjects(units);
  if (hits.length > 0) {
    const u = hits[0].object;
    hoverLastHitAt = performance.now();
    if (hoverUnit !== u) {
      hoverUnit = u;
      showHoverPopup(u);
    }
  } else {
    // small debounce to prevent flicker
    const now = performance.now();
    if (hoverUnit && now - hoverLastHitAt > 80) {
      hideHoverPopup();
    }
  }
});

/* --------------------------- Click actions (now via Swal) --------------------------- */
// pending attack / charge state
// { type: 'attack' | 'charge', attacker, attackProfileIndex, hasMoved }
let pendingAttack = null;

// ESC cancels pending selection
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    pendingAttack = null;
    playerMovement.onEmptyClick();
  }
});

// helpers for adjacency (supports on dice)
function countAdjacentFriendlies(unit) {
  const teamArray = unit.userData.team === "player" ? playerUnits : aiUnits;
  let count = 0;
  for (const other of teamArray) {
    if (other === unit) continue;
    const d = hexDistance(unit.userData.row, unit.userData.col, other.userData.row, other.userData.col);
    if (d === 1) count++;
  }
  return count;
}

// Charge logic: once fighter Charges, can't Charge again until all allies have Charged.
function handleCharge(unit) {
  const teamArray = unit.userData.team === "player" ? playerUnits : aiUnits;

  if (unit.userData.hasChargedThisCycle) {
    alert(`${unit.userData.stats.name} has already Charged this round!`);
    return false;
  }

  unit.userData.hasChargedThisCycle = true;
  alert(`${unit.userData.stats.name} declares a Charge!`);

  const allCharged = teamArray.every((u) => u.userData.hasChargedThisCycle);
  if (allCharged) {
    teamArray.forEach((u) => {
      u.userData.hasChargedThisCycle = false;
    });
    alert("All fighters in this warband have Charged. Charge actions are now available again for everyone.");
  }
  return true;
}

// Select attack1/attack2
async function selectAttackProfile(unit, actionName) {
  const stats = unit.userData.stats;
  const attacks = [];
  if (stats.attack1) attacks.push({ id: 1, profile: stats.attack1 });
  if (stats.attack2) attacks.push({ id: 2, profile: stats.attack2 });

  if (attacks.length === 0) return null;
  if (attacks.length === 1 || typeof Swal === "undefined") return attacks[0].id;

  const inputOptions = {};
  attacks.forEach((att) => {
    inputOptions[String(att.id)] = `Attack ${att.id}: Range ${att.profile.range}, ${att.profile.toHit}, ${att.profile.damage} dmg`;
  });

  const result = await Swal.fire({
    title: `${stats.name}: choose attack for ${actionName}`,
    input: "radio",
    inputOptions,
    inputValidator: (value) => (!value ? "You need to pick an attack profile!" : undefined),
    confirmButtonText: "Confirm",
  });

  if (result.isConfirmed && result.value) return parseInt(result.value, 10);
  return null;
}

async function openUnitActionMenu(unit) {
  if (gameOver) return;

  const isCurrentSideUnit = unit.userData.team === currentSide;
  if (!isCurrentSideUnit) {
    if (typeof Swal !== "undefined") {
      await Swal.fire({ title: "Not your activation", text: "It's not this side's turn.", icon: "info" });
    } else {
      alert("It's not this side's turn.");
    }
    return;
  }
  if (!canSideAct(currentSide)) {
    if (typeof Swal !== "undefined") {
      await Swal.fire({ title: "No activations left", text: "No activations left for this side.", icon: "warning" });
    } else {
      alert("No activations left for this side.");
    }
    return;
  }

  if (typeof Swal === "undefined") {
    // basic fallback: default to move
    playerMovement.onUnitClicked(unit);
    return;
  }

  const stats = unit.userData.stats || {};
  const result = await Swal.fire({
    title: stats.name || "Fighter",
    html: `<pre style="text-align:left; white-space:pre-wrap; margin:0;">${escapeHtml(formatStatsText(unit))}</pre>`,
    showCancelButton: true,
    showDenyButton: true,
    confirmButtonText: "Move",
    denyButtonText: "Attack",
    cancelButtonText: "Charge",
    reverseButtons: true,
  });

  // SweetAlert button mapping:
  // confirm => Move
  // deny => Attack
  // dismiss(cancel) => Charge
  if (result.isConfirmed) {
    playerMovement.onUnitClicked(unit);
    return;
  }
  if (result.isDenied) {
    const attackIndex = await selectAttackProfile(unit, "Attack");
    if (attackIndex == null) return;
    pendingAttack = { type: "attack", attacker: unit, attackProfileIndex: attackIndex, hasMoved: false };
    if (typeof Swal !== "undefined") {
      await Swal.fire({ title: "Attack declared", text: "Click an enemy fighter to resolve the attack.", icon: "info" });
    }
    return;
  }

  // Charge
  const ok = handleCharge(unit);
  if (!ok) return;

  const attackIndex = await selectAttackProfile(unit, "Charge");
  if (attackIndex == null) return;

  pendingAttack = { type: "charge", attacker: unit, attackProfileIndex: attackIndex, hasMoved: false };
  playerMovement.onUnitClicked(unit);

  if (typeof Swal !== "undefined") {
    await Swal.fire({
      title: "Charge declared",
      html: "Click a highlighted hex to move (optional), then click an enemy fighter to resolve the charge attack.",
      icon: "info",
    });
  } else {
    alert("Charge declared! Click a highlighted hex to move (optional), then click an enemy fighter to resolve the charge attack.");
  }
}

/* --------------------------- Dice / Combat logic (existing) --------------------------- */
const ATTACK_DIE_FACES = ["hammer", "hammer", "sword", "single support", "double support", "crit"];
const DEFENCE_DIE_FACES = ["shield", "shield", "dodge", "single support", "double support", "crit"];

function rollDie(faces) {
  const idx = Math.floor(Math.random() * faces.length);
  return faces[idx];
}

function parseAttackToHit(toHit) {
  if (!toHit) return { dice: 1, hitSymbol: "hammer" };
  const parts = toHit.split(" ");
  const dice = parseInt(parts[0], 10) || 1;
  const symbolWord = (parts[1] || "").toLowerCase();
  const hitSymbol = symbolWord.startsWith("hammer") ? "hammer" : "sword";
  return { dice, hitSymbol };
}

function parseDefend(defend) {
  if (!defend) return { dice: 1, type: "Shield" };
  const parts = defend.split(" ");
  const dice = parseInt(parts[0], 10) || 1;
  const typeWord = (parts[1] || "").toLowerCase();
  const type = typeWord.startsWith("dodge") ? "Dodge" : "Shield";
  return { dice, type };
}

function computeSuccesses(results, options) {
  const { isAttack, mainSymbol, adjacentFriends } = options;
  let successes = 0;
  const breakdown = { crit: 0, main: 0, singleSupport: 0, doubleSupport: 0 };

  results.forEach((face) => {
    if (face === "crit") {
      successes++;
      breakdown.crit++;
    }

    if (isAttack) {
      if (face === mainSymbol) {
        successes++;
        breakdown.main++;
      }
    } else {
      if (face === mainSymbol) {
        successes++;
        breakdown.main++;
      }
    }

    if (face === "single support" && adjacentFriends >= 1) {
      successes++;
      breakdown.singleSupport++;
    }
    if (face === "double support" && adjacentFriends >= 2) {
      successes++;
      breakdown.doubleSupport++;
    }
  });

  return { successes, breakdown };
}

function removeUnit(unit) {
  scene.remove(unit);

  const idx = units.indexOf(unit);
  if (idx !== -1) units.splice(idx, 1);

  const teamArray = unit.userData.team === "player" ? playerUnits : aiUnits;
  const idxTeam = teamArray.indexOf(unit);
  if (idxTeam !== -1) teamArray.splice(idxTeam, 1);

  checkLastSideStanding();
}

async function performCombat(attacker, defender, isCharge, attackProfileIndex) {
  if (gameOver) return;

  const baseStats = attacker.userData.stats;
  let atkStats = baseStats.attack1;
  if (attackProfileIndex === 2 && baseStats.attack2) atkStats = baseStats.attack2;

  if (!atkStats) {
    alert(`${baseStats.name} has no attack profile implemented.`);
    return;
  }

  // range check
  const dist = hexDistance(attacker.userData.row, attacker.userData.col, defender.userData.row, defender.userData.col);
  if (dist > atkStats.range) {
    if (typeof Swal !== "undefined") {
      await Swal.fire({
        title: "Target out of range",
        html: `${baseStats.name} cannot reach ${defender.userData.stats.name} (range ${atkStats.range}, distance ${dist}).`,
        icon: "warning",
      });
    } else {
      alert(`Target out of range: distance ${dist}, attack range ${atkStats.range}.`);
    }
    return;
  }

  const attackerName = baseStats.name;
  const defStats = defender.userData.stats;
  const defenderName = defStats.name;
  const title = isCharge ? `${attackerName} makes a CHARGE!` : `${attackerName} attacks!`;

  const involvesPlayer = attacker.userData.team === "player" || defender.userData.team === "player";
  const attackerSide  = attacker.userData.team; // "player" or "ai"
  const defenderSide  = defender.userData.team;

  // Pre-roll popup: player presses "Roll Dice"
  if (typeof Swal !== "undefined" && involvesPlayer) {
    const preHtml = `
      <b>Attacker:</b> ${escapeHtml(attackerName)}<br>
      Attack: Range ${atkStats.range}, ${escapeHtml(atkStats.toHit)}, ${atkStats.damage} dmg<br><br>
      <b>Defender:</b> ${escapeHtml(defenderName)}<br>
      Defence: ${escapeHtml(defStats.defend || "1 Shield")}<br><br>
      Watch the dice roll on the board!
    `;
    const result = await Swal.fire({
      title,
      html: preHtml,
      icon: "question",
      confirmButtonText: "Roll Dice!",
      showCancelButton: true,
    });
    if (!result.isConfirmed) return;
  }

  // ── Roll the dice ────────────────────────────────────────────────────────
  const { dice: atkDice, hitSymbol } = parseAttackToHit(atkStats.toHit);
  const attackRolls = [];
  for (let i = 0; i < atkDice; i++) attackRolls.push(rollDie(ATTACK_DIE_FACES));
  const atkAdj = countAdjacentFriendlies(attacker);
  const atkResult = computeSuccesses(attackRolls, { isAttack: true, mainSymbol: hitSymbol, adjacentFriends: atkAdj });

  const { dice: defDice, type: defType } = parseDefend(defStats.defend);
  const defenceRolls = [];
  for (let i = 0; i < defDice; i++) defenceRolls.push(rollDie(DEFENCE_DIE_FACES));
  const defAdj = countAdjacentFriendlies(defender);
  const defMainSymbol = defType === "Dodge" ? "dodge" : "shield";
  const defResult = computeSuccesses(defenceRolls, { isAttack: false, mainSymbol: defMainSymbol, adjacentFriends: defAdj });

  // ── 3-D dice animation ───────────────────────────────────────────────────
  // Attack dice appear on the attacker's side; defence dice on the defender's side.
  await Promise.all([
    animateDiceRoll(attackRolls,  true,  attackerSide),
    animateDiceRoll(defenceRolls, false, defenderSide),
  ]);

  let outcomeText = "";

  if (atkResult.successes > defResult.successes) {
    const damage = atkStats.damage;
    const oldWounds = typeof defStats.currentWounds === "number" ? defStats.currentWounds : defStats.wounds;
    const newWounds = oldWounds - damage;
    defStats.currentWounds = newWounds;
    updateHealthBar(defender);

    if (newWounds <= 0) {
      outcomeText = `${attackerName} hits and takes ${defenderName} out of action!`;

      // Glory for kill
      const gained = defStats.glory || 0;
      if (gained > 0) {
        if (attacker.userData.team === "player") playerGlory += gained;
        else aiGlory += gained;
      }

      // Objective: kill two opponents (Player)
      if (attacker.userData.team === "player") {
        // (kill tracked in tryScoreKillObjectives)
        tryScoreObjective();
      }

      updateHUD();
      removeUnit(defender);
    } else {
      outcomeText = `${attackerName} hits ${defenderName} for ${damage} damage (${newWounds} wounds remaining).`;
    }
  } else if (atkResult.successes === defResult.successes) {
    outcomeText = `The attack is fought to a standstill: ${defenderName} takes no damage.`;
  } else {
    outcomeText = `${defenderName} defends successfully and takes no damage.`;
  }

  const attackRollStr = attackRolls.join(" | ");
  const defenceRollStr = defenceRolls.join(" | ");

  const html = `
    <b>Attacker:</b> ${escapeHtml(attackerName)}<br>
    Attack profile: Range ${atkStats.range}, ${escapeHtml(atkStats.toHit)}, ${atkStats.damage} dmg<br>
    Dice: ${atkDice}, hits on <b>${escapeHtml(hitSymbol.toUpperCase())}</b><br>
    Rolls: <code>${escapeHtml(attackRollStr)}</code><br>
    Successes: ${atkResult.successes}<br><br>
    <b>Defender:</b> ${escapeHtml(defenderName)}<br>
    Dice: ${defDice}, defends on <b>${escapeHtml(defMainSymbol.toUpperCase())}</b><br>
    Rolls: <code>${escapeHtml(defenceRollStr)}</code><br>
    Successes: ${defResult.successes}<br><br>
    <b>Outcome:</b> ${escapeHtml(outcomeText)}
  `;

  if (typeof Swal !== "undefined") {
    await Swal.fire({ title, html, icon: "info" });
  } else {
    alert(
      `${title}\n\nAttacker: ${attackerName}\nDice: ${atkDice}\nRolls: ${attackRollStr}\nSuccesses: ${atkResult.successes}\n\nDefender: ${defenderName}\nDice: ${defDice}\nRolls: ${defenceRollStr}\nSuccesses: ${defResult.successes}\n\n${outcomeText}`
    );
  }

  await consumeActivation(attackerSide);

  // autosave after any activation resolution
  saveGameState();
}

/* ═══════════════════════════════════════════════════════════════════════════════
   AI DECISION-MAKING  –  difficulty-aware
   ─────────────────────────────────────────────────────────────────────────────
   easy   → picks a random legal action; never plays power cards
   medium → greedy best-value heuristic (original behaviour); plays healing ploys
   hard   → greedy + lethal-priority + threat awareness; plays buffs & heals
   max    → full strategic scorer: multi-unit lookahead, card-synergy bonuses,
             positional pressure, target-health weighting; plays all good cards
   ═══════════════════════════════════════════════════════════════════════════════ */

function getAIDifficulty() {
  return (SETTINGS && SETTINGS.aiDifficulty) || "medium";
}

// ── shared unit helpers ───────────────────────────────────────────────────────

function moveUnitToHex(unit, row, col) {
  const pos = hexToPixel(row, col);
  unit.userData.row = row;
  unit.userData.col = col;
  unit.position.set(pos.x, 1, pos.y);
}

function getReachableHexesForUnit(unit) {
  const originRow = unit.userData.row;
  const originCol = unit.userData.col;
  const moveRange = unit.userData.stats.move ?? 2;
  const reachable = [];
  hexes.forEach((hex) => {
    const d = hexDistance(originRow, originCol, hex.row, hex.col);
    if (d <= moveRange && !(hex.row === originRow && hex.col === originCol)) {
      const occupied = units.some((u) => u.userData.row === hex.row && u.userData.col === hex.col);
      if (!occupied) reachable.push(hex);
    }
  });
  return reachable;
}

function getUnitHP(unit) {
  const s = unit.userData.stats;
  return typeof s.currentWounds === "number" ? s.currentWounds : s.wounds;
}

function countAdjEnemiesAt(row, col, enemyArray) {
  return enemyArray.filter(
    (e) => hexDistance(row, col, e.userData.row, e.userData.col) === 1
  ).length;
}

// ── shared action builder (used by all difficulty levels) ─────────────────────

function buildAllAIActions() {
  const actions = [];
  if (aiUnits.length === 0 || playerUnits.length === 0) return actions;

  aiUnits.forEach((aiUnit) => {
    const stats    = aiUnit.userData.stats;
    const atks     = [];
    if (stats.attack1) atks.push({ index: 1, profile: stats.attack1 });
    if (stats.attack2) atks.push({ index: 2, profile: stats.attack2 });

    const originRow  = aiUnit.userData.row;
    const originCol  = aiUnit.userData.col;
    const reachable  = getReachableHexesForUnit(aiUnit);

    // Direct attacks from current position
    atks.forEach((att) => {
      playerUnits.forEach((target) => {
        const dist = hexDistance(originRow, originCol, target.userData.row, target.userData.col);
        if (dist <= att.profile.range) {
          const tHP     = getUnitHP(target);
          const dmg     = att.profile.damage;
          const willKill = dmg >= tHP;
          const glory   = willKill ? (target.userData.stats.glory || 1) : 0;
          const value   = dmg + glory * 2;
          actions.push({
            type: "attack", unit: aiUnit, target, attackIndex: att.index,
            willKill, value,
            description: `${stats.name} attacks ${target.userData.stats.name} for ${dmg} dmg (range ${dist})${willKill ? " [LETHAL]" : ""}`,
          });
        }
      });
    });

    // Charges: move to a reachable hex, then attack
    reachable.forEach((hex) => {
      atks.forEach((att) => {
        playerUnits.forEach((target) => {
          const distAfter = hexDistance(hex.row, hex.col, target.userData.row, target.userData.col);
          if (distAfter <= att.profile.range) {
            const distBefore = hexDistance(originRow, originCol, target.userData.row, target.userData.col);
            const tHP      = getUnitHP(target);
            const dmg      = att.profile.damage;
            const willKill = dmg >= tHP;
            const glory    = willKill ? (target.userData.stats.glory || 1) : 0;
            const value    = (dmg + glory * 2) * 1.1 + 0.4 * (distBefore - distAfter);
            actions.push({
              type: "charge", unit: aiUnit, target, attackIndex: att.index, hex,
              willKill, value,
              description: `${stats.name} charges → (${hex.row},${hex.col}) → attacks ${target.userData.stats.name} for ${dmg} dmg${willKill ? " [LETHAL]" : ""}`,
            });
          }
        });
      });
    });

    // Move only
    if (reachable.length > 0 && playerUnits.length > 0) {
      let minBefore = Infinity;
      playerUnits.forEach((p) => {
        const d = hexDistance(originRow, originCol, p.userData.row, p.userData.col);
        if (d < minBefore) minBefore = d;
      });
      reachable.forEach((hex) => {
        let minAfter = Infinity;
        playerUnits.forEach((p) => {
          const d = hexDistance(hex.row, hex.col, p.userData.row, p.userData.col);
          if (d < minAfter) minAfter = d;
        });
        const value = 0.2 * (minBefore - minAfter);
        actions.push({
          type: "move", unit: aiUnit, hex, willKill: false, value,
          description: `${stats.name} moves (${originRow},${originCol})→(${hex.row},${hex.col}), closes gap ${minBefore}→${minAfter}`,
        });
      });
    }
  });

  return actions;
}

// ── EASY ──────────────────────────────────────────────────────────────────────
function chooseBestAIAction_easy() {
  const actions = buildAllAIActions();
  if (actions.length === 0) {
    setAIRemarks("[Easy] No actions available – AI passes.");
    return null;
  }
  // Pick randomly, weighted very slightly toward attacks so the game stays fun
  const attacks = actions.filter((a) => a.type === "attack" || a.type === "charge");
  const pool    = attacks.length > 0 && Math.random() < 0.5 ? attacks : actions;
  const chosen  = pool[Math.floor(Math.random() * pool.length)];
  setAIRemarks(`[Easy] Random pick from ${actions.length} options.<br><b>Chosen:</b> ${chosen.description}`);
  return chosen;
}

// ── MEDIUM (original greedy) ──────────────────────────────────────────────────
function chooseBestAIAction_medium() {
  const actions = buildAllAIActions();
  if (actions.length === 0) {
    setAIRemarks("No valid actions – AI passes.");
    return null;
  }
  actions.sort((a, b) => b.value - a.value);
  const best = actions[0];
  const log  = [
    `[Medium] Evaluated <b>${actions.length}</b> actions.`,
    "<u>Top 4:</u>",
    ...actions.slice(0, 4).map((a, i) =>
      `${i + 1}. [${a.type.toUpperCase()}] ${a.value.toFixed(2)} – ${a.description}`
    ),
    `<br><b>Chosen:</b> [${best.type.toUpperCase()}] – ${best.description}`,
  ];
  setAIRemarks(log.join("<br>"));
  return best;
}

// ── HARD ──────────────────────────────────────────────────────────────────────
function chooseBestAIAction_hard() {
  const actions = buildAllAIActions();
  if (actions.length === 0) {
    setAIRemarks("[Hard] No valid actions – AI passes.");
    return null;
  }

  // Score adjustments on top of base value
  actions.forEach((a) => {
    // Strongly prefer lethal kills
    if (a.willKill) a.value += 6;

    // Prefer finishing wounded targets
    if (a.target) {
      const hp = getUnitHP(a.target);
      if (hp <= 2) a.value += 2;
    }

    // Penalise charges that leave our unit surrounded
    if (a.type === "charge" && a.hex) {
      const exposed = countAdjEnemiesAt(a.hex.row, a.hex.col, playerUnits);
      if (exposed > 1 && !a.willKill) a.value -= exposed * 1.2;
    }
  });

  actions.sort((a, b) => b.value - a.value);
  const best = actions[0];
  const log  = [
    `[Hard] Threat-aware evaluation of <b>${actions.length}</b> actions.`,
    ...actions.slice(0, 5).map((a, i) =>
      `${i + 1}. [${a.type.toUpperCase()}] ${a.value.toFixed(2)} – ${a.description}`
    ),
    `<br><b>Chosen:</b> [${best.type.toUpperCase()}] – ${best.description}`,
  ];
  setAIRemarks(log.join("<br>"));
  return best;
}

// ── MAX ───────────────────────────────────────────────────────────────────────
function chooseBestAIAction_max() {
  const actions = buildAllAIActions();
  if (actions.length === 0) {
    setAIRemarks("[Max] No valid actions – AI passes.");
    return null;
  }

  // Does AI have any kill-synergy surge objectives in hand?
  const hasKillSurge = aiObjectiveHand.some(
    (c) => c.objType === "Surge" && (c.description || "").toLowerCase().includes("slain")
  );
  // Does AI have attack-buff power cards unplayed?
  const hasAttackBuff = aiPowerHand.some((c) => {
    const d = (c.description || "").toLowerCase();
    return d.includes("+1 attack") || d.includes("attack dice") || d.includes("grievous");
  });

  const strategicScore = (a) => {
    let v = a.value;

    // Lethal is top priority
    if (a.willKill) v += 10;

    // Kill synergy bonus
    if (a.willKill && hasKillSurge) v += 4;

    // Finish off low-HP targets
    if (a.target) {
      const hp = getUnitHP(a.target);
      v += Math.max(0, 3 - hp) * 1.5;
    }

    // Protect our most valuable fighter (highest max HP = likely leader)
    const unitMaxHP = a.unit.userData.stats.wounds;
    v += unitMaxHP * 0.15;

    // Penalise moving into a crossfire without killing
    if ((a.type === "charge" || a.type === "move") && a.hex) {
      const exposed = countAdjEnemiesAt(a.hex.row, a.hex.col, playerUnits);
      if (exposed > 1 && !a.willKill) v -= exposed * 1.5;
    }

    // Prefer positions that threaten multiple enemies (apply pressure)
    if (a.hex) {
      let totalDist = 0;
      playerUnits.forEach((p) => {
        totalDist += hexDistance(a.hex.row, a.hex.col, p.userData.row, p.userData.col);
      });
      const avgDist = totalDist / (playerUnits.length || 1);
      v += Math.max(0, 4 - avgDist) * 0.6;
    }

    // If we have attack buffs in hand, value attack actions more (we can amplify them next power step)
    if (hasAttackBuff && (a.type === "attack" || a.type === "charge")) v += 1.5;

    return v;
  };

  actions.sort((a, b) => strategicScore(b) - strategicScore(a));
  const best = actions[0];
  const log  = [
    `[Max] Strategic evaluation of <b>${actions.length}</b> actions.`,
    ...actions.slice(0, 6).map((a, i) =>
      `${i + 1}. [${a.type.toUpperCase()}] strat=${strategicScore(a).toFixed(2)} base=${a.value.toFixed(2)} – ${a.description}`
    ),
    `<br><b>Chosen:</b> [${best.type.toUpperCase()}] – ${best.description}`,
  ];
  setAIRemarks(log.join("<br>"));
  return best;
}

// ── Dispatcher ────────────────────────────────────────────────────────────────
function chooseBestAIAction() {
  const diff = getAIDifficulty();
  if (diff === "easy") return chooseBestAIAction_easy();
  if (diff === "hard") return chooseBestAIAction_hard();
  if (diff === "max")  return chooseBestAIAction_max();
  return chooseBestAIAction_medium(); // default
}

// ── AI power-step card play ───────────────────────────────────────────────────
// Called automatically whenever the power step begins.
// Easy: never plays cards.
// Medium: plays healing ploys on damaged fighters.
// Hard: plays heals + attack/save upgrades + push ploys.
// Max: plays every card that gives a net benefit, prioritised strategically.
async function aiPlayPowerStepCards() {
  const diff = getAIDifficulty();
  if (diff === "easy") return; // easy AI never uses cards

  const played   = [];
  const MAX_PLAY = diff === "max" ? 5 : 2; // max AI is more aggressive

  for (const mesh of [...aiPowHandMeshes]) {
    if (played.length >= MAX_PLAY) break;
    if (mesh.userData.played) continue;
    const card = mesh.userData.card;
    if (!card) continue;

    const desc     = (card.description || "").toLowerCase();
    const isHeal   = desc.includes("heal");
    const isBuff   = desc.includes("+1") || desc.includes("grievous") || desc.includes("cleave") ||
                     desc.includes("attack dice");
    const isGuard  = desc.includes("guard");
    const isPush   = desc.includes("push") && playerUnits.length > 0;
    const isUpgrade = card.type === "Upgrade";
    const isPloy    = card.type === "Ploy" || card.type === "Gambit";

    const anyDamaged = aiUnits.some((u) => getUnitHP(u) < u.userData.stats.wounds);

    let shouldPlay = false;
    if (diff === "medium") {
      shouldPlay = isHeal && anyDamaged;
    } else if (diff === "hard") {
      shouldPlay = (isHeal && anyDamaged) || (isUpgrade && isBuff) || isGuard;
    } else if (diff === "max") {
      // Play anything with a clear positive effect
      shouldPlay = (isHeal && anyDamaged) || (isUpgrade && (isBuff || isGuard)) ||
                   (isPloy && (isPush || isGuard));
    }

    if (!shouldPlay) continue;

    // Apply the effect
    let effectMsg = `plays <b>${escapeHtml(card.name)}</b>`;

    if (isHeal) {
      // Heal the most-damaged AI unit
      let target = null; let most = 0;
      aiUnits.forEach((u) => {
        const missing = u.userData.stats.wounds - getUnitHP(u);
        if (missing > most) { most = missing; target = u; }
      });
      if (target) {
        const s = target.userData.stats;
        s.currentWounds = Math.min(s.wounds, getUnitHP(target) + 1);
        updateHealthBar(target);
        effectMsg += ` → heals ${escapeHtml(s.name)}`;
      }
    } else if (isUpgrade && isBuff) {
      // Buff the AI unit with the highest base wounds (likely the leader)
      const candidate = aiUnits
        .filter((u) => u.userData.stats.attack1)
        .sort((a, b) => b.userData.stats.wounds - a.userData.stats.wounds)[0];
      if (candidate) {
        candidate.userData.stats.attack1.damage += 1;
        effectMsg += ` → ${escapeHtml(candidate.userData.stats.name)} +1 attack dmg`;
      }
    } else if (isUpgrade && isGuard) {
      effectMsg += ` → guard token applied (tracked manually)`;
    } else {
      effectMsg += ` → effect noted`;
    }

    mesh.userData.played = true;
    mesh.rotation.z = Math.PI / 8;
    played.push(effectMsg);
  }

  if (played.length > 0) {
    renderHandPanels();
    const existing = aiLogEl ? aiLogEl.innerHTML : "";
    setAIRemarks(
      (existing ? existing + "<hr style='margin:4px 0;opacity:.3'>" : "") +
      `<b>AI Power Step:</b><br>` + played.join("<br>")
    );
    if (typeof Swal !== "undefined") {
      await Swal.fire({
        title: "AI plays cards",
        html: played.join("<br>"),
        icon: "info",
        timer: 2500,
        showConfirmButton: false,
        allowOutsideClick: true,
      });
    }
  }
}

async function aiTakeActivation() {
  if (gameOver) return;

  const best = chooseBestAIAction();
  if (!best) {
    await consumeActivation("ai");
    saveGameState();
    return;
  }

  if (best.type === "attack") {
    await performCombat(best.unit, best.target, false, best.attackIndex);
    return;
  }

  if (best.type === "charge") {
    handleCharge(best.unit);
    moveUnitToHex(best.unit, best.hex.row, best.hex.col);
    await performCombat(best.unit, best.target, true, best.attackIndex);
    return;
  }

  if (best.type === "move") {
    moveUnitToHex(best.unit, best.hex.row, best.hex.col);
    if (typeof Swal !== "undefined") {
      await Swal.fire({
        title: "AI moves",
        html: `${escapeHtml(best.unit.userData.stats.name)} moves to hex (${best.hex.row}, ${best.hex.col}).`,
        icon: "info",
      });
    }
    await consumeActivation("ai");
    saveGameState();
    return;
  }

  await consumeActivation("ai");
  saveGameState();
}

/* --------------------------- Power step card effects (existing) --------------------------- */
// ── Generic card-play dispatch (called from onPlayerCardClicked) ──────────────
async function playPloyCard(mesh, card) {
  if (!mesh || mesh.userData.played) return;

  if (playerUnits.length === 0) {
    if (typeof Swal !== "undefined") {
      await Swal.fire({ title: "No fighters available", text: "You have no fighters.", icon: "warning" });
    }
    return;
  }

  // Generic ploy/gambit/spell handler ─ heal if the card mentions heal/wound, else just show info
  const desc = (card.description || "").toLowerCase();
  const isHeal = desc.includes("heal") || desc.includes("wound");

  if (isHeal) {
    const inputOptions = {};
    playerUnits.forEach((u, idx) => {
      const st = u.userData.stats;
      const current = typeof st.currentWounds === "number" ? st.currentWounds : st.wounds;
      inputOptions[String(idx)] = `${st.name} (${current}/${st.wounds} wounds)`;
    });

    const result = typeof Swal !== "undefined"
      ? await Swal.fire({
          title: `Play ${card.type}: ${card.name}`,
          html: escapeHtml(card.description || ""),
          input: "select",
          inputOptions,
          showCancelButton: true,
          confirmButtonText: "Heal 1 wound",
        })
      : { isConfirmed: false };

    if (!result.isConfirmed || result.value == null) return;

    const unit = playerUnits[parseInt(result.value, 10)];
    const stats = unit.userData.stats;
    const hb = unit.userData.healthBar;
    const maxWounds = hb ? hb.maxWounds : stats.wounds;
    const current = typeof stats.currentWounds === "number" ? stats.currentWounds : stats.wounds;
    const newWounds = Math.min(maxWounds, current + 1);
    stats.currentWounds = newWounds;
    updateHealthBar(unit);
  } else {
    if (typeof Swal !== "undefined") {
      await Swal.fire({
        title: `${card.type}: ${card.name}`,
        html: escapeHtml(card.description || "(No effect implemented yet.)"),
        icon: "info",
      });
    }
  }

  mesh.userData.played = true;
  mesh.rotation.z = Math.PI / 8;   // tilt to show it's been played
  saveGameState();
}

async function playUpgradeCard(mesh, card) {
  if (!mesh || mesh.userData.played) return;

  const candidates = playerUnits.filter((u) => u.userData.stats.attack1);
  if (candidates.length === 0) {
    if (typeof Swal !== "undefined") {
      await Swal.fire({ title: "No valid target", text: "No fighters with Attack 1.", icon: "warning" });
    }
    return;
  }

  const inputOptions = {};
  candidates.forEach((u, idx) => {
    const st = u.userData.stats;
    inputOptions[String(idx)] = `${st.name} (Attack 1: ${st.attack1.damage} dmg)`;
  });

  const result = typeof Swal !== "undefined"
    ? await Swal.fire({
        title: `Play Upgrade: ${card.name}`,
        html: escapeHtml(card.description || ""),
        input: "select",
        inputOptions,
        showCancelButton: true,
        confirmButtonText: "Apply upgrade",
      })
    : { isConfirmed: false };

  if (!result.isConfirmed || result.value == null) return;

  const unit = candidates[parseInt(result.value, 10)];
  if (!unit.userData.stats.attack1) return;
  unit.userData.stats.attack1.damage += 1;

  if (typeof Swal !== "undefined") {
    await Swal.fire({
      title: "Upgrade applied",
      text: `${unit.userData.stats.name}'s Attack 1 now deals ${unit.userData.stats.attack1.damage} damage.`,
      icon: "success",
    });
  }

  mesh.userData.played = true;
  mesh.rotation.z = -Math.PI / 8;
  saveGameState();
}

/* --------------------------- Raycasting click handler (modified) --------------------------- */
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

renderer.domElement.addEventListener("click", onClick, false);

async function onClick(event) {
  if (gameOver) return;
  // Block interactions while Home/Settings overlays are open
  if (homeOverlay && homeOverlay.style.display === "block") return;
  if (settingsOverlay && settingsOverlay.style.display === "block") return;

  pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(event.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  // Draw stat cards
  const cardIntersections = raycaster.intersectObjects(deckCards);
  if (cardIntersections.length > 0) {
    const clickedCard = cardIntersections[0].object;
    const idx = deckCards.indexOf(clickedCard);
    if (idx > -1) deckCards.splice(idx, 1);
    clickedCard.userData.inDeck = false;
    drawnCards.push(clickedCard);

    const drawnAreaCenterX = 0;
    const drawnAreaZ = boardPixelHeight / 2 + 17;
    const spacing = cardWidth + 1;
    const totalWidth = drawnCards.length * spacing;
    const baseX = drawnAreaCenterX - totalWidth / 2 + spacing / 2;

    drawnCards.forEach((card, i) => {
      card.position.set(baseX + i * spacing, cardHeight / 2, drawnAreaZ);
      card.rotation.set(Math.PI / 2, 0, 0);
    });

    saveGameState();
    return;
  }

  // ── Click on a player hand card ────────────────────────────────────────────
  const playerHandMeshes = allPlayerCardMeshes();
  if (playerHandMeshes.length > 0) {
    const handHits = raycaster.intersectObjects(playerHandMeshes);
    if (handHits.length > 0) {
      await onPlayerCardClicked(handHits[0].object);
      return;
    }
  }

  const movableHighlights = playerMovement.movementHighlights;
  const hexMeshes = hexes.map((h) => h.mesh);
  const clickable = units.concat(movableHighlights).concat(hexMeshes);
  const intersects = raycaster.intersectObjects(clickable);

  if (intersects.length > 0) {
    const obj = intersects[0].object;

    // If an attack or charge is pending and player clicked a unit on the opposite team, resolve combat
    if (pendingAttack && units.includes(obj)) {
      const defender = obj;
      const { attacker, type, attackProfileIndex } = pendingAttack;
      if (attacker && defender.userData.team && attacker.userData.team && defender.userData.team !== attacker.userData.team) {
        const isCharge = type === "charge";
        await performCombat(attacker, defender, isCharge, attackProfileIndex);
        pendingAttack = null;
        return;
      }
    }

    // Clicking movement highlights
    if (movableHighlights.includes(obj)) {
      const moved = playerMovement.onHighlightClicked(obj);
      // If this was a Charge move, keep pendingAttack; otherwise, consume activation for Move action
      // NOTE: original game consumed activation elsewhere only after attack. Here we treat plain move as an activation.
      if (!pendingAttack) {
        await consumeActivation("player");
        saveGameState();
      }
      return;
    }

    // Clicking a unit => action menu (NOT a sticky popup)
    if (units.includes(obj)) {
      await openUnitActionMenu(obj);
      return;
    }

    // Clicking empty hex: clear movement highlights
    playerMovement.onEmptyClick();
  } else {
    playerMovement.onEmptyClick();
  }
}

/* --------------------------- Save / Continue --------------------------- */
function snapshotUnits(arr) {
  return arr.map((u) => ({
    team: u.userData.team,
    row: u.userData.row,
    col: u.userData.col,
    hasChargedThisCycle: !!u.userData.hasChargedThisCycle,
    stats: {
      ...u.userData.stats,
      currentWounds:
        typeof u.userData.stats?.currentWounds === "number" ? u.userData.stats.currentWounds : u.userData.stats?.wounds,
    },
  }));
}

function applySnapshotUnits(snapshot) {
  // snapshot assumes same roster order; we map by name+team if possible, else index
  const byKey = new Map();
  snapshot.forEach((s, idx) => {
    const key = `${s.team}::${(s.stats?.name || "noname").toLowerCase()}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ ...s, __idx: idx });
  });

  const applyTo = (unit) => {
    const key = `${unit.userData.team}::${(unit.userData.stats?.name || "noname").toLowerCase()}`;
    const list = byKey.get(key);
    const snap = list && list.length ? list.shift() : null;
    if (!snap) return;

    unit.userData.row = snap.row;
    unit.userData.col = snap.col;
    unit.userData.hasChargedThisCycle = !!snap.hasChargedThisCycle;

    if (unit.userData.stats) {
      unit.userData.stats.currentWounds = snap.stats?.currentWounds ?? unit.userData.stats.wounds;
      updateHealthBar(unit);
    }

    const pos = hexToPixel(snap.row, snap.col);
    unit.position.set(pos.x, 1, pos.y);
  };

  // Apply to all current units
  units.forEach(applyTo);
}

function saveGameState() {
  const payload = {
    version: 1,
    time: Date.now(),
    state: {
      currentRound,
      currentSide,
      playerActivationsThisRound,
      aiActivationsThisRound,
      playerGlory,
      aiGlory,
      gameOver,
      isPowerStep,
    },
    units: snapshotUnits(units),
    // settings are NOT overwritten here; settings saved separately
  };

  try {
    localStorage.setItem(STORAGE.SAVE, JSON.stringify(payload));
    if (btnContinueGame) btnContinueGame.disabled = false;
  } catch {
    // ignore
  }
}

function loadGameState() {
  const raw = localStorage.getItem(STORAGE.SAVE);
  if (!raw) return false;
  try {
    const payload = JSON.parse(raw);
    if (!payload || payload.version !== 1) return false;

    const s = payload.state || {};
    currentRound = s.currentRound ?? 1;
    currentSide = s.currentSide ?? "player";
    playerActivationsThisRound = s.playerActivationsThisRound ?? 0;
    aiActivationsThisRound = s.aiActivationsThisRound ?? 0;
    playerGlory = s.playerGlory ?? 0;
    aiGlory = s.aiGlory ?? 0;
    gameOver = !!s.gameOver;
    isPowerStep = !!s.isPowerStep;

    // Apply counters colors
    resetCountersForNewRound();
    for (let i = 0; i < playerActivationsThisRound && i < playerCounters.length; i++) {
      playerCounters[i].material.color.set(0xff0000);
    }
    for (let i = 0; i < aiActivationsThisRound && i < aiCounters.length; i++) {
      aiCounters[i].material.color.set(0xff0000);
    }

    // Apply units
    if (Array.isArray(payload.units)) applySnapshotUnits(payload.units);

    // Power step panel visibility
    if (powerStepPanelEl) powerStepPanelEl.style.display = isPowerStep ? "block" : "none";

    updateHUD();
    return true;
  } catch {
    return false;
  }
}

/* --------------------------- Home: Start / Continue --------------------------- */
async function startNewGameFlow() {
  // Start a new game should NOT overwrite an in-progress game’s deck; it only applies here.
  SETTINGS = loadSettings();
  await initDecksFromSettingsForNewGame().catch(() => {});
  saveGameState(); // create initial save
  hideHome();
}

async function continueGameFlow() {
  SETTINGS = loadSettings();
  await initDecksFromSettingsForNewGame().catch(() => {});
  const ok = loadGameState();
  hideHome();

  if (typeof Swal !== "undefined") {
    await Swal.fire({
      title: ok ? "Loaded" : "No save found",
      text: ok ? "Your game was loaded." : "No valid save found. Starting fresh.",
      icon: ok ? "success" : "warning",
      timer: 900,
      showConfirmButton: false,
    });
  }

  if (!ok) {
    saveGameState();
  }

  if (!gameOver && currentSide === "ai" && !isPowerStep) {
    await triggerAITurn();
  }
}

if (btnStartGame) {
  btnStartGame.addEventListener("click", async () => {
    // clear old save when starting brand new
    localStorage.removeItem(STORAGE.SAVE);
    await startNewGameFlow();
  });
}
if (btnContinueGame) {
  btnContinueGame.addEventListener("click", async () => {
    await continueGameFlow();
  });
}


/* ═══════════════════════════════════════════════════════════════════════════════
   3-D DICE ROLLING ANIMATION
   ─────────────────────────────────────────────────────────────────────────────
   Each die is a BoxGeometry cube.  The six faces are painted on a canvas
   (one per die type × face symbol).  Dice tumble for ~1.5 s then snap to the
   rolled result face.

   Player dice  → positive-Z side of the board (near camera)
   AI dice      → negative-Z side (far side)
   ═══════════════════════════════════════════════════════════════════════════════ */

/* ── Symbol renderers ─────────────────────────────────────────────────────── */
const DIE_SYMBOLS = {
  // Attack die symbols
  hammer:          { emoji: "⚒",  color: "#e8c84a", label: "Hammer" },
  sword:           { emoji: "⚔",  color: "#e8c84a", label: "Sword"  },
  crit:            { emoji: "★",  color: "#ff4444", label: "Crit"   },
  "single support":{ emoji: "◈",  color: "#88ccff", label: "1 Sup"  },
  "double support":{ emoji: "◉",  color: "#44aaff", label: "2 Sup"  },
  // Defence die symbols
  shield:          { emoji: "🛡",  color: "#55dd55", label: "Shield" },
  dodge:           { emoji: "💨", color: "#aaddff", label: "Dodge"  },
};

// Face order for THREE.BoxGeometry: +X, -X, +Y, -Y, +Z, -Z
// We map the desired "success face" to face index 4 (+Z, which faces the camera)
const FACE_ORDER_ATTACK  = ["hammer","sword","crit","single support","double support","double support"];
const FACE_ORDER_DEFENCE = ["shield","dodge","crit","single support","double support","double support"];

function makeDieFaceCanvas(symbol, bgColor, size = 128) {
  const c   = document.createElement("canvas");
  c.width   = size;
  c.height  = size;
  const ctx = c.getContext("2d");

  // Background
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(4, 4, size - 8, size - 8, 14);
  ctx.fill();

  // Border
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth   = 3;
  ctx.stroke();

  const info = DIE_SYMBOLS[symbol] || { emoji: "?", color: "#fff", label: "?" };

  // Emoji / icon
  ctx.font         = `${Math.round(size * 0.45)}px serif`;
  ctx.textAlign    = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle    = "#fff";
  // Some emojis render oddly – draw a coloured label as fallback overlay
  ctx.fillText(info.emoji, size / 2, size / 2 - 8);

  // Small label below
  ctx.font         = `bold ${Math.round(size * 0.15)}px sans-serif`;
  ctx.fillStyle    = info.color;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(info.label, size / 2, size - 10);

  return c;
}

function makeDieMaterials(faces, bgColor) {
  return faces.map((sym) => {
    const canvas  = makeDieFaceCanvas(sym, bgColor);
    const tex     = new THREE.CanvasTexture(canvas);
    return new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide });
  });
}

// Returns the euler rotation needed so the +Z face (index 4) shows forward
// and the symbol at faceIndex shows on the +Z face.
// BoxGeometry face mapping:  px=0  nx=1  py=2  ny=3  pz=4  nz=5
// We rotate around Y/X to cycle which physical face points toward +Z camera.
const FACE_ROTATIONS = [
  new THREE.Euler(0,  Math.PI / 2, 0),   // px → front
  new THREE.Euler(0, -Math.PI / 2, 0),   // nx → front
  new THREE.Euler(-Math.PI / 2, 0, 0),   // py → front
  new THREE.Euler( Math.PI / 2, 0, 0),   // ny → front
  new THREE.Euler(0, 0, 0),              // pz → front (already)
  new THREE.Euler(0, Math.PI, 0),        // nz → front
];

function createDieMesh(isAttack, dieSize = 3) {
  const faces   = isAttack ? FACE_ORDER_ATTACK : FACE_ORDER_DEFENCE;
  const bgColor = isAttack ? "#1a1a3a" : "#1a2a1a";
  const geo     = new THREE.BoxGeometry(dieSize, dieSize, dieSize);
  const mats    = makeDieMaterials(faces, bgColor);
  const mesh    = new THREE.Mesh(geo, mats);
  mesh.castShadow    = false;
  mesh.receiveShadow = false;
  return { mesh, faces };
}

// Active dice for the animation loop
const activeDice = [];

// Hook into the existing animate() function via an array of update callbacks
const diceUpdateCallbacks = [];

/* ── Main entry point ──────────────────────────────────────────────────────── */
/**
 * Spawn dice on one side of the board, animate them tumbling, then snap to results.
 * @param {string[]}  rollResults  - array of face strings from the roll
 * @param {boolean}   isAttack     - true = attack die faces, false = defence
 * @param {"player"|"ai"} side    - which side of the board to place dice
 * @returns {Promise<void>}         resolves after animation + snap complete
 */
function animateDiceRoll(rollResults, isAttack, side) {
  return new Promise((resolve) => {
    const DIE_SIZE    = 3.5;
    const SPACING     = DIE_SIZE + 1.2;
    const Y_FLOAT     = DIE_SIZE / 2 + 0.5;
    const TUMBLE_MS   = 1400;   // how long dice tumble
    const SNAP_MS     = 350;    // how long the snap/settle takes

    // Z position: player side = positive Z end of board, ai = negative
    const zSign  = side === "player" ? 1 : -1;
    const baseZ  = zSign * (boardPixelHeight / 2 + 28);

    // X: centre the cluster
    const count  = rollResults.length;
    const totalW = count * SPACING;
    const baseX  = -totalW / 2 + SPACING / 2;

    const meshes = [];
    const faces  = isAttack ? FACE_ORDER_ATTACK : FACE_ORDER_DEFENCE;

    rollResults.forEach((result, i) => {
      const { mesh } = createDieMesh(isAttack, DIE_SIZE);
      mesh.position.set(baseX + i * SPACING, Y_FLOAT, baseZ);
      // Start tilted randomly
      mesh.rotation.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2);
      scene.add(mesh);
      activeDice.push(mesh);
      meshes.push({ mesh, result });
    });

    const startTime = performance.now();

    const cb = (now) => {
      const elapsed = now - startTime;

      if (elapsed < TUMBLE_MS) {
        // Tumbling phase: spin each die rapidly
        const speed = (1 - elapsed / TUMBLE_MS) * 0.22 + 0.04;
        meshes.forEach(({ mesh }) => {
          mesh.rotation.x += speed * (1 + Math.sin(elapsed * 0.003));
          mesh.rotation.y += speed * 1.3;
          mesh.rotation.z += speed * 0.7;
        });
      } else if (elapsed < TUMBLE_MS + SNAP_MS) {
        // Snap phase: lerp to final rotation
        const t = (elapsed - TUMBLE_MS) / SNAP_MS;
        meshes.forEach(({ mesh, result }) => {
          const faceIdx   = faces.indexOf(result);
          const target    = FACE_ROTATIONS[faceIdx >= 0 ? faceIdx : 0];
          // For AI side, flip 180° on Y so symbols read toward the camera
          const targetX   = target.x;
          const targetY   = side === "ai" ? target.y + Math.PI : target.y;
          const targetZ   = target.z;
          mesh.rotation.x += (targetX - mesh.rotation.x) * t * 0.35;
          mesh.rotation.y += (targetY - mesh.rotation.y) * t * 0.35;
          mesh.rotation.z += (targetZ - mesh.rotation.z) * t * 0.35;
        });
      } else {
        // Done – remove meshes and resolve
        meshes.forEach(({ mesh }) => {
          scene.remove(mesh);
          const ai = activeDice.indexOf(mesh);
          if (ai !== -1) activeDice.splice(ai, 1);
          mesh.geometry.dispose();
          mesh.material.forEach((m) => { m.map && m.map.dispose(); m.dispose(); });
        });
        // Remove this callback
        const cbIdx = diceUpdateCallbacks.indexOf(cb);
        if (cbIdx !== -1) diceUpdateCallbacks.splice(cbIdx, 1);
        resolve();
      }
    };

    diceUpdateCallbacks.push(cb);
  });
}

// Remove all dice immediately (e.g. on game reset)
function clearAllDice() {
  activeDice.forEach((m) => {
    scene.remove(m);
    m.geometry.dispose();
    if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
    else m.material.dispose();
  });
  activeDice.length = 0;
  diceUpdateCallbacks.length = 0;
}

/* --------------------------- Render loop --------------------------- */
function animate() {
  requestAnimationFrame(animate);
  // Drive any active dice animations
  const now = performance.now();
  for (let i = diceUpdateCallbacks.length - 1; i >= 0; i--) {
    diceUpdateCallbacks[i](now);
  }
  renderer.render(scene, camera);
}
animate();

/* --------------------------- Initial boot: show Home --------------------------- */
(async function boot() {
  try {
    // pre-load library for snappy settings preview
    await loadLibraryCsv().catch(() => {});
  } catch {
    // ignore
  }

  showHome();

  // Also prepare a new-game deck preview panel right away if settings exist (but keep hidden until start/continue)
  SETTINGS = loadSettings();
  if (playerDeckLinkInput) playerDeckLinkInput.value = SETTINGS.playerDeckLink || DEFAULT_PLAYER_DECK_LINK;
  if (aiDeckModeSelect) aiDeckModeSelect.value = SETTINGS.aiDeckMode || "default";
  if (aiDeckLinkInput) aiDeckLinkInput.value = SETTINGS.aiDeckLink || DEFAULT_AI_DECK_LINK;
  if (aiDifficultySelect) aiDifficultySelect.value = SETTINGS.aiDifficulty || "medium";
  syncAiDeckLinkFieldVisibility();
  refreshSettingsPreview().catch(() => {});
})();

/* --------------------------- Autosave on unload --------------------------- */
window.addEventListener("beforeunload", () => {
  saveGameState();
});