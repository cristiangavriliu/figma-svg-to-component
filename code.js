// SVG to Icon Component — replays the manual Figma workflow for each icon:
//   1. drop SVG  2. Cmd+E flatten  3. lock aspect  4. longest side = 16px
//   5. frame it  6. center vector  7. frame = 24x24  8. resize to each row's
//      size, each with its own fixed stroke weight.
// Sizes/strokes are editable in the UI and remembered between sessions.
// Drop several SVGs at once and each becomes its own set, grouped into a grid.
// Plain JS, runs in the Figma sandbox. No build step.

figma.showUI(__html__, { width: 360, height: 540 });

// Default rows (name, frame size px, stroke weight px) — used on first run and
// by the Reset button. The user can add/remove/edit rows in the UI.
const DEFAULT_ROWS = [
  { name: "xs", size: 16, stroke: 1.5 },
  { name: "sm", size: 24, stroke: 2 },
  { name: "md", size: 32, stroke: 2.3 },
  { name: "lg", size: 40, stroke: 2.5 },
  { name: "xl", size: 48, stroke: 3 },
];
const DEFAULT_CONFIG = { rows: DEFAULT_ROWS, strokesOn: true };
const STORAGE_KEY = "icon-config"; // figma.clientStorage key for the saved table

// The manual base: the glyph's LONGEST side is GLYPH_MAX, centered in a
// REF_FRAME-wide frame (so tall and wide icons both fit). Each output size is
// this base scaled uniformly to that size's frame, so the glyph keeps a constant
// GLYPH_MAX/REF_FRAME (16/24) longest-side ratio. The stroke weight is then set
// to the row's fixed value — it does NOT scale with the icon.
const REF_FRAME = 24;
const GLYPH_MAX = 16;

// Horizontal/vertical gap (and padding) of the grid frame for multiple icons.
const SET_GAP = 48;

figma.ui.onmessage = async (msg) => {
  if (msg.type === "cancel") { figma.closePlugin(); return; }

  // UI asks for the saved table on load (and after Reset clears it).
  if (msg.type === "init-request") {
    const saved = await figma.clientStorage.getAsync(STORAGE_KEY);
    figma.ui.postMessage({ type: "init", config: saved || DEFAULT_CONFIG });
    return;
  }

  // Reset: forget the saved table and hand back the defaults.
  if (msg.type === "reset") {
    await figma.clientStorage.deleteAsync(STORAGE_KEY);
    figma.ui.postMessage({ type: "init", config: DEFAULT_CONFIG });
    return;
  }

  // Persist edits as they happen.
  if (msg.type === "save") {
    await figma.clientStorage.setAsync(STORAGE_KEY, { rows: msg.rows, strokesOn: msg.strokesOn });
    return;
  }

  if (msg.type === "generate") {
    try {
      await figma.clientStorage.setAsync(STORAGE_KEY, { rows: msg.rows, strokesOn: msg.strokesOn });
      await generateMany(msg.icons, msg.rows, msg.strokesOn);
    } catch (err) {
      figma.ui.postMessage({ type: "error", message: String(err && err.message ? err.message : err) });
    }
  }
};

// rescale() rejects factors < 0.01. Apply big shrinks in safe chunks so large
// SVGs (e.g. a 2048 viewBox) don't throw.
function rescaleSafe(node, factor) {
  while (factor > 0 && factor < 0.01) { node.rescale(0.01); factor /= 0.01; }
  node.rescale(factor);
}

// Force a fixed stroke weight on every node that carries a stroke. After flatten
// the glyph is a single vector, but this stays robust if the icon has sub-paths.
function setStrokeWeightDeep(node, weight) {
  if ("strokes" in node && Array.isArray(node.strokes) && node.strokes.length > 0 && "strokeWeight" in node) {
    try { node.strokeWeight = weight; } catch (e) { /* mixed-weight vector network */ }
  }
  if ("children" in node) {
    for (const child of node.children) setStrokeWeightDeep(child, weight);
  }
}

// Clean up the raw rows from the UI: keep positive sizes, build a unique variant
// value per row, and reject collisions (combineAsVariants needs unique values).
function normalizeRows(rawRows) {
  const out = [];
  const seen = new Set();
  for (const r of rawRows || []) {
    const size = Number(r.size);
    if (!isFinite(size) || size <= 0) continue;
    const stroke = Number(r.stroke);
    const name = (r.name == null ? "" : String(r.name)).trim();
    const value = name ? `${name} ${size}×${size}` : `${size}×${size}`;
    if (seen.has(value)) throw new Error(`Two rows make the same variant "${value}". Give them different names or sizes.`);
    seen.add(value);
    out.push({ size, stroke: isFinite(stroke) ? stroke : 0, value });
  }
  return out;
}

// Build one variant set from a single SVG. Does NOT position it. Returns the set.
function buildIconSet(svgString, iconName, rows, strokesOn) {
  const name = (iconName && iconName.trim()) || "icon";

  // STEP 1 — Drop in the SVG.
  const imported = figma.createNodeFromSvg(svgString);
  if (!imported.width || !imported.height) {
    imported.remove();
    throw new Error("imported with zero size — check its viewBox/width/height.");
  }

  // STEP 2 — Cmd+E: flatten into a single vector. Flatten keeps the stroke LIVE.
  const masterGlyph = figma.flatten([imported]);

  // STEP 3 + 4 — Lock the aspect ratio (uniform rescale) and size the LONGEST
  // side to 16px, so tall icons fit the frame instead of overflowing.
  const longest = Math.max(masterGlyph.width, masterGlyph.height);
  if (!longest) { masterGlyph.remove(); throw new Error("flattened to zero size."); }
  rescaleSafe(masterGlyph, GLYPH_MAX / longest);

  // STEP 8 — One component per row. Scale the base (longest side 16 in a 24px
  // frame) to the row's size, then set its fixed stroke weight if strokes are on.
  const components = [];
  for (const row of rows) {
    const frame = row.size;

    const glyph = masterGlyph.clone();
    rescaleSafe(glyph, frame / REF_FRAME); // scale geometry from the 24px base
    if (strokesOn && row.stroke > 0) setStrokeWeightDeep(glyph, row.stroke);

    // STEP 5 + 7 — Frame around the icon, sized frame x frame.
    const comp = figma.createComponent();
    comp.name = `Size=${row.value}`; // e.g. "Size=md 32×32"
    comp.resizeWithoutConstraints(frame, frame);
    comp.fills = [];
    comp.clipsContent = false; // don't clip strokes that sit on the edge

    // STEP 6 — Center the vector (after the weight is set, so the box is final).
    comp.appendChild(glyph);
    glyph.x = (frame - glyph.width) / 2;
    glyph.y = (frame - glyph.height) / 2;

    components.push(comp);
  }

  masterGlyph.remove(); // the template; each size has its own clone

  const set = figma.combineAsVariants(components, figma.currentPage);
  set.name = name;
  set.layoutMode = "VERTICAL";
  set.itemSpacing = 16;
  set.counterAxisAlignItems = "CENTER";
  set.paddingLeft = set.paddingRight = 16;
  set.paddingTop = set.paddingBottom = 16;
  set.primaryAxisSizingMode = "AUTO";
  set.counterAxisSizingMode = "AUTO";

  // Dashed purple border around the whole set (9747FF, inside, weight 1,
  // dash 10 / gap 5, corner radius 5).
  set.strokes = [{ type: "SOLID", color: { r: 0x97 / 255, g: 0x47 / 255, b: 0xff / 255 } }];
  set.strokeWeight = 1;
  set.strokeAlign = "INSIDE";
  set.dashPattern = [10, 5];
  set.cornerRadius = 5;

  return set;
}

// Build a set for every icon and place them (single = centered, many = grid).
async function generateMany(icons, rawRows, strokesOn) {
  const valid = (icons || []).filter((ic) => ic && ic.svg && ic.svg.trim());
  if (!valid.length) throw new Error("Drop an SVG file or paste SVG markup first.");

  const rows = normalizeRows(rawRows);
  if (!rows.length) throw new Error("Add at least one size row.");

  const sets = [];
  const failures = [];
  for (const icon of valid) {
    try {
      sets.push(buildIconSet(icon.svg, icon.name, rows, strokesOn));
    } catch (e) {
      failures.push(`"${icon.name || "icon"}" ${e && e.message ? e.message : e}`);
    }
  }

  if (!sets.length) throw new Error(failures.join("  •  ") || "Nothing was generated.");

  const center = figma.viewport.center;

  if (sets.length === 1) {
    // Single icon: just center it on screen, no wrapper.
    const s = sets[0];
    s.x = center.x - s.width / 2;
    s.y = center.y - s.height / 2;
    figma.currentPage.selection = sets;
    figma.viewport.scrollAndZoomIntoView(sets);
  } else {
    // Several icons: drop them all into one auto-layout WRAP frame so they form
    // a grid. Re-flow it any time by dragging the frame's width handle.
    let colW = 0;
    let rowH = 0;
    for (const s of sets) { colW = Math.max(colW, s.width); rowH = Math.max(rowH, s.height); }
    const cols = Math.ceil(Math.sqrt(sets.length)); // square-ish grid
    const gridRows = Math.ceil(sets.length / cols);

    const wrapper = figma.createFrame();
    wrapper.name = "Icons";
    wrapper.fills = [];
    wrapper.clipsContent = false;
    wrapper.layoutMode = "HORIZONTAL";
    wrapper.layoutWrap = "WRAP";
    wrapper.itemSpacing = SET_GAP;        // gap between columns
    wrapper.counterAxisSpacing = SET_GAP; // gap between wrapped rows
    wrapper.paddingLeft = wrapper.paddingRight = SET_GAP;
    wrapper.paddingTop = wrapper.paddingBottom = SET_GAP;

    // Size to exactly `cols` columns (both axes FIXED so resize is allowed),
    // append so children wrap into the grid, then hug the real height.
    wrapper.primaryAxisSizingMode = "FIXED";
    wrapper.counterAxisSizingMode = "FIXED";
    wrapper.resize(
      cols * colW + (cols - 1) * SET_GAP + SET_GAP * 2,
      gridRows * rowH + (gridRows - 1) * SET_GAP + SET_GAP * 2
    );
    for (const s of sets) wrapper.appendChild(s);
    wrapper.counterAxisSizingMode = "AUTO";

    wrapper.x = center.x - wrapper.width / 2;
    wrapper.y = center.y - wrapper.height / 2;

    figma.currentPage.selection = [wrapper];
    figma.viewport.scrollAndZoomIntoView([wrapper]);
  }

  // Keep the plugin open so you can generate more — just report success.
  const made = sets.length;
  let note = `Created ${made} icon${made === 1 ? "" : "s"}.`;
  if (failures.length) note += ` ${failures.length} skipped.`;
  figma.notify(note);
  figma.ui.postMessage({ type: "done", message: `✓ ${note} Drop more SVGs to keep going.` });
}
