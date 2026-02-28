// AI logic: move one fighter intelligently toward the nearest player fighter. 
export function createAIMovementController({
  scene,
  hexes,
  hexToPixel,
  hexDistance,
  playerUnits,
}) {
  function getReachableHexes(unit) {
    const originRow = unit.userData.row;
    const originCol = unit.userData.col;
    const moveRange = unit.userData.stats.move ?? 2;

    const reachable = [];
    hexes.forEach((hex) => {
      const d = hexDistance(originRow, originCol, hex.row, hex.col);
      if (d <= moveRange && !(hex.row === originRow && hex.col === originCol)) {
        reachable.push(hex);
      }
    });
    return reachable;
  }

  function moveUnitToHex(unit, hex) {
    const pos = hexToPixel(hex.row, hex.col);
    unit.userData.row = hex.row;
    unit.userData.col = hex.col;
    unit.position.set(pos.x, 1, pos.y);
  }

  function getNearestPlayerUnit(aiUnit) {
    if (!playerUnits || playerUnits.length === 0) return null;

    let bestUnit = null;
    let bestDistance = Infinity;

    playerUnits.forEach((p) => {
      const d = hexDistance(
        aiUnit.userData.row,
        aiUnit.userData.col,
        p.userData.row,
        p.userData.col
      );
      if (d < bestDistance) {
        bestDistance = d;
        bestUnit = p;
      }
    });

    return bestUnit;
  }

  function moveUnitSmart(unit) {
    const target = getNearestPlayerUnit(unit);
    if (!target) return;

    const options = getReachableHexes(unit);
    if (options.length === 0) return;

    let bestHex = null;
    let bestDistance = Infinity;

    options.forEach((hex) => {
      const d = hexDistance(hex.row, hex.col, target.userData.row, target.userData.col);
      if (d < bestDistance) {
        bestDistance = d;
        bestHex = hex;
      }
    });

    if (bestHex) {
      moveUnitToHex(unit, bestHex);
    }
  }

  function moveAllSmart(aiUnits) {
    aiUnits.forEach((unit) => moveUnitSmart(unit));
  }

  //move exactly one AI fighter 
  function moveOneSmart(aiUnits) {
    if (!aiUnits || aiUnits.length === 0) return null;

    // choose AI fighter that is closest to any player fighter
    let bestUnit = null;
    let bestDistance = Infinity;

    aiUnits.forEach((unit) => {
      const target = getNearestPlayerUnit(unit);
      if (!target) return;
      const d = hexDistance(
        unit.userData.row,
        unit.userData.col,
        target.userData.row,
        target.userData.col
      );
      if (d < bestDistance) {
        bestDistance = d;
        bestUnit = unit;
      }
    });

    if (!bestUnit) {
      // fallback to first unit
      bestUnit = aiUnits[0];
    }

    moveUnitSmart(bestUnit);
    return bestUnit;
  }

  return {
    moveAllRandom: moveAllSmart, // alias 
    moveAllSmart,
    moveOneSmart,
  };
}
