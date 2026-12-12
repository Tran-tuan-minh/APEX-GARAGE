// head2head.js — pure 3-car comparison math (theory estimates from profiles + live best runs).
const G = 9.81;
const HEAD2HEAD_CARS = [
  { id: 'supra', label: 'Supra MK4', kind: 'ICE Turbo' },
  { id: 'ev', label: 'APEX EV', kind: 'Electric' },
  { id: 'f1', label: 'Formula V10', kind: 'F1 Aero' },
];

function peakPowerKw(profile) {
  if (!profile) return 0;
  if (Number.isFinite(profile.powerKW)) return profile.powerKW;
  if (Number.isFinite(profile.horsepower)) return profile.horsepower / 1.34102209;
  return 0;
}

function brakingDistanceM(profile, fromKmh = 100) {
  const decel = Math.max(1, profile?.brakeDecel ?? 8);
  const v = fromKmh / 3.6;
  return (v * v) / (2 * decel);
}

function theoryRow(profile, best) {
  const mass = Math.max(1, profile?.mass ?? 1000);
  const powerKw = peakPowerKw(profile);
  const powerToWeight = powerKw / (mass / 1000); // kW per tonne
  const zeroTo100 = best?.zeroTo100?.timeS ?? null;
  const hundredTo200 = best?.hundredTo200?.timeS ?? null;
  return {
    id: profile?.id ?? null,
    name: profile?.name ?? '',
    powerToWeightKwT: Math.round(powerToWeight),
    maxCorneringG: profile?.frictionLimitG ?? 2,
    braking100to0M: brakingDistanceM(profile, 100),
    zeroTo100S: zeroTo100,
    hundredTo200S: hundredTo200,
    quarterMileS: best?.quarterMile?.timeS ?? null,
    trapSpeedKmh: best?.quarterMile?.trapSpeedKmh ?? null,
  };
}

export function compareThreeCars({ profiles = {}, bestRuns = [] } = {}) {
  const bestByCar = new Map((bestRuns || []).map((r) => [r.carId, r]));
  return HEAD2HEAD_CARS.map((car) => {
    const profile = profiles[car.id];
    return { ...theoryRow(profile, bestByCar.get(car.id)), id: car.id, label: car.label, kind: car.kind };
  });
}

export function bestInRow(rows, key, lowerIsBetter = true) {
  let winner = null;
  for (const row of rows || []) {
    const v = row?.[key];
    if (!Number.isFinite(v)) continue;
    if (winner == null || (lowerIsBetter ? v < winner[key] : v > winner[key])) winner = row;
  }
  return winner;
}
export default { compareThreeCars, bestInRow, HEAD2HEAD_CARS };
