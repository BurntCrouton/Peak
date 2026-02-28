export function createPlayerMovementController({
  scene,
  hexes,
  hexGeometry,
  hexToPixel,
  hexDistance,
}) {
  const movementHighlights = [];
  let selectedUnit = null;

  function clearMovementHighlights() {
    movementHighlights.forEach((h) => scene.remove(h));
    movementHighlights.length = 0;
  }

  function showMovablePaths(unit) {
    clearMovementHighlights();
    const originRow = unit.userData.row;
    const originCol = unit.userData.col;
    const moveRange = unit.userData.stats.move ?? 2;

    hexes.forEach((hex) => {
      const d = hexDistance(originRow, originCol, hex.row, hex.col);
      if (d <= moveRange && !(hex.row === originRow && hex.col === originCol)) {
        const outline = new THREE.LineSegments(
          new THREE.EdgesGeometry(hexGeometry),
          new THREE.LineBasicMaterial({ color: 0x0000ff })
        );
        outline.rotation.x = -Math.PI / 2;
        outline.position.set(hex.x, 0.03, hex.y);
        outline.userData.row = hex.row;
        outline.userData.col = hex.col;
        scene.add(outline);
        movementHighlights.push(outline);
      }
    });
  }

  function onUnitClicked(unit) {
    // This controller is used for both sides; main.js checks whose turn it is.
    selectedUnit = unit;
    showMovablePaths(unit);
  }

  function moveSelectedUnitTo(targetRow, targetCol) {
    if (!selectedUnit) return false;

    // only allow moves to currently highlighted hexes
    const allowed = movementHighlights.some(
      (h) => h.userData.row === targetRow && h.userData.col === targetCol
    );
    if (!allowed) return false;

    const pos = hexToPixel(targetRow, targetCol);
    selectedUnit.userData.row = targetRow;
    selectedUnit.userData.col = targetCol;
    selectedUnit.position.set(pos.x, 1, pos.y);

    clearMovementHighlights();
    selectedUnit = null;
    return true;
  }

  function onHighlightClicked(highlight) {
    if (!selectedUnit) return;
    moveSelectedUnitTo(highlight.userData.row, highlight.userData.col);
  }

  function onEmptyClick() {
    selectedUnit = null;
    clearMovementHighlights();
  }

  return {
    movementHighlights,
    onUnitClicked,
    onHighlightClicked,
    onEmptyClick,
    moveSelectedUnitTo,
  };
}
