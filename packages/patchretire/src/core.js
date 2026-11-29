const text = x => typeof x === 'string' && x.trim().length > 0 && !/[\x00-\x1f]/.test(x);
const invalid = () => { throw new TypeError('Invalid input'); };
const path = x => text(x) && !x.includes('\\') && !x.startsWith('/') && !x.includes(':') && x.split('/').every(p => p && p !== '.' && p !== '..');
export function evaluateSupersession(input) {
  if (!input || input.schemaVersion !== 1) invalid();
  const {local,upstream,criteria,evidence}=input;
  for (const side of [local,upstream]) {
    if (!side || !text(side.revision) || !Array.isArray(side.paths) || !side.paths.every(path) || (side.patchId !== undefined && !text(side.patchId))) invalid();
  }
  if (!Array.isArray(criteria) || !criteria.length || !Array.isArray(evidence)) invalid();
  const ids=new Set();
  for (const c of criteria) { if (!c || !text(c.id) || !text(c.description) || ids.has(c.id)) invalid(); ids.add(c.id); }
  for (const e of evidence) if (!e || !ids.has(e.criterionId) || !text(e.revision) || !['PASS','FAIL','SKIPPED','UNKNOWN'].includes(e.status)) invalid();
  const covered=[],uncovered=[],reasons=[];
  for (const id of [...ids].sort()) {
    const statuses=new Set(evidence.filter(e=>e.criterionId===id && e.revision===upstream.revision).map(e=>e.status));
    const ok=statuses.size===1 && statuses.has('PASS');
    (ok?covered:uncovered).push(id);
    reasons.push({criterionId:id,reason:statuses.size===0?'MISSING':statuses.size>1?'CONFLICTING':[...statuses][0]});
  }
  const overlap=[...new Set(local.paths.filter(p=>upstream.paths.includes(p)))].sort();
  const state=local.patchId && local.patchId===upstream.patchId?'EXACT_PATCH':uncovered.length===0?'BEHAVIOR_COVERED':covered.length?'PARTIAL':overlap.length?'OVERLAP_ONLY':'UNKNOWN';
  return {state,covered,uncovered,overlap,reasons};
}
