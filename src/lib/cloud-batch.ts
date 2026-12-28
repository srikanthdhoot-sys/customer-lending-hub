/**
 * Chunk Firestore writeBatch operations so no single batch exceeds either:
 * - Firestore's hard write-op limit (default 400 < 500)
 * - Firestore's hard rule-evaluation lookup cap (default 15 unique parent docs < 20)
 */
export function chunkOpsByUniqueParents<T>(
  ops: T[],
  getParentId: (op: T) => string | null,
  maxOps = 400,
  maxUniqueParents = 15,
): T[][] {
  if (!ops.length) return [];
  const chunks: T[][] = [];
  let current: T[] = [];
  let parents = new Set<string>();

  for (const op of ops) {
    const parent = getParentId(op);
    const addsNewParent = parent !== null && !parents.has(parent);
    if (
      current.length > 0 &&
      (current.length >= maxOps || (addsNewParent && parents.size >= maxUniqueParents))
    ) {
      chunks.push(current);
      current = [];
      parents = new Set<string>();
    }
    current.push(op);
    if (parent !== null) parents.add(parent);
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}
