// Reserve 70% of the fader travel for the normal mixing range, -20 to +10 dB.
export function volumeToPosition(db: number): number {
  const value = Math.max(-60, Math.min(10, db));
  return value <= -20
    ? ((value + 60) / 40) * 30
    : 30 + ((value + 20) / 30) * 70;
}
export function positionToVolume(position: number): number {
  const value = Math.max(0, Math.min(100, position));
  const db =
    value <= 30 ? -60 + (value / 30) * 40 : -20 + ((value - 30) / 70) * 30;
  return Math.round(db * 10) / 10 || 0;
}
