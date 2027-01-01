// Packaged Electron always opens this entry; the live-owned helper bypasses Studio startup.
require(
  process.env.STREAM3_LIVE_HELPER_DATA_DIR &&
    process.argv.includes("--stream3-live-helper")
    ? "../live-helper/main.cjs"
    : "./main.cjs",
);
