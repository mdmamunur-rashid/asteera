/** Runs once when the server starts. */
export async function register() {
  // Only the live Node server: a development copy must not keep calling Pathao.
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production") {
    const { startPathaoAutoSync } = await import("./lib/pathao-auto");
    startPathaoAutoSync();
  }
}
