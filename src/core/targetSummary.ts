/** Omit disabled or inapplicable targets. A null check is set but cannot be judged. */
export function targetSummary(checks: readonly (boolean | null)[], points: number) {
  const missed = checks.filter(pass => pass === false).length;
  const headline = checks.length === 0 ? "No target set"
    : missed ? checks.length === 1 ? "Fail, target missed" : `Fail, ${missed} of 2 targets missed`
    : checks.includes(null) ? "No result"
    : checks.length === 1 ? "Pass, target met" : "Pass, both targets met";
  const warning = points === 1 ? "1 single point of failure." : `${points || "No"} single points of failure.`;
  return { headline, warning };
}
