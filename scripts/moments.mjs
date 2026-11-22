/**
 * Which chat messages are worth a clip: a critical hit or a fumble. Pure rules on a plain description of the message
 * (see describeMessage in auto-clip.mjs), so the unit tests can run them.
 *
 * Systems with their own result (Pathfinder 2e degrees of success) are read from it, every other system by the generic
 * d20 rule: the die the roll kept shows 20 (critical) or 1 (fumble).
 */

/** Roll types that count as attacks per system, where the system marks them. */
const ATTACK_TYPES = {
  dnd5e: ["attack"],
  pf2e: ["attack-roll", "spell-attack-roll", "strike-attack-roll"]
};

/**
 * @typedef {object} MessageInfo
 * @property {string} systemId
 * @property {object} [flags]                 The message flags
 * @property {{faces: number, results: {result: number, active?: boolean, discarded?: boolean}[]}[][]} [dice]
 *   For each roll of the message its dice terms
 */

/**
 * The value a die term kept: the active, not discarded results; the first one counts.
 * @param {{results: {result: number, active?: boolean, discarded?: boolean}[]}} term
 * @returns {number|null}
 */
export function keptResult(term) {
  const kept = (term?.results ?? []).filter(r => (r.active !== false) && !r.discarded);
  return kept.length ? kept[0].result : null;
}

/**
 * Is it an attack roll, as far as the system says? Null when the system does not say.
 * @param {MessageInfo} info
 * @returns {boolean|null}
 */
export function isAttack(info) {
  const flags = info.flags ?? {};
  if ( info.systemId === "dnd5e" ) {
    const type = flags.dnd5e?.roll?.type;
    return type ? ATTACK_TYPES.dnd5e.includes(type) : null;
  }
  if ( info.systemId === "pf2e" ) {
    const type = flags.pf2e?.context?.type;
    return type ? ATTACK_TYPES.pf2e.includes(type) : null;
  }
  return null;
}

/**
 * The moment of a message.
 * @param {MessageInfo} info
 * @param {object} [options]
 * @param {string} [options.mode="both"]    "crits", "fumbles" or "both" ("off" finds nothing)
 * @param {string} [options.kinds="attacks"] "attacks" (where the system tells attacks apart) or "all"
 * @returns {"crit"|"fumble"|null}
 */
export function detectMoment(info, {mode = "both", kinds = "attacks"} = {}) {
  if ( !["crits", "fumbles", "both"].includes(mode) ) return null;
  if ( (kinds === "attacks") && (isAttack(info) === false) ) return null;
  let found = null;
  const outcome = info.flags?.pf2e?.context?.outcome;
  if ( (info.systemId === "pf2e") && outcome ) {
    if ( outcome === "criticalSuccess" ) found = "crit";
    else if ( outcome === "criticalFailure" ) found = "fumble";
  }
  else {
    for ( const roll of info.dice ?? [] ) {
      const terms = roll ?? [];
      const d20 = terms.find(term => term.faces === 20);
      if ( !d20 || (terms[0] !== d20) ) continue;
      const value = keptResult(d20);
      if ( value === 20 ) found = "crit";
      else if ( value === 1 ) found = "fumble";
      break;
    }
  }
  if ( found === "crit" ) return (mode === "fumbles") ? null : "crit";
  if ( found === "fumble" ) return (mode === "crits") ? null : "fumble";
  return null;
}
