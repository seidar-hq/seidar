// XOXNO's mainnet swap router (CCVENF...R7F3TR) was upgraded at ledger 65566338
// (WASM 39cf2442...) with full Curve StableSwap (opcode 7) execution support, so
// Seidar's swap and lending builders now accept Curve hops directly. This helper
// remains available for route inspection and tests.

/** True when the quote's packed program contains a Curve swap hop (opcode 7). */
export async function routeUsesCurve(routeXdr: string): Promise<boolean> {
  const { decodeStellarRouteBytes } = await import("@xoxno/sdk-js/stellar-lending");
  return decodeStellarRouteBytes(routeXdr).ops.some((op) => op.kind === "swap" && op.venue === "Curve");
}
