import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const requiredPaths = [
  "dist/index.html",
  "server.js",
  "firestore.rules",
  "assets/fonts/NotoNaskhArabic-Regular.ttf",
  "assets/fonts/NotoNaskhArabic-Bold.ttf",
  "assets/fonts/DejaVuSans.ttf",
];

let failed = false;
for (const rel of requiredPaths) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) {
    console.error(`[verify-build] MISSING: ${rel}`);
    failed = true;
  } else {
    const stat = fs.statSync(full);
    console.log(`[verify-build] OK: ${rel} (${stat.size} bytes)`);
  }
}

const serverJs = fs.readFileSync(path.join(root, "server.js"), "utf8");
if (!serverJs.includes("/documents:commit")) {
  console.error("[verify-build] FAIL: server.js missing /documents:commit URL assertion");
  failed = true;
} else {
  console.log("[verify-build] OK: server.js contains /documents:commit");
}

const dbGuard = "FIRESTORE_DATABASE_ID is required; refusing to fall back to (default)";
if (!serverJs.includes(dbGuard)) {
  console.error(`[verify-build] FAIL: server.js missing exact R1 guard message: ${dbGuard}`);
  failed = true;
} else {
  console.log("[verify-build] OK: server.js contains exact R1 FIRESTORE_DATABASE_ID guard");
}

const secretGuard = "DOWNLOAD_SIGNING_SECRET is required in production";
if (!serverJs.includes(secretGuard)) {
  console.error(`[verify-build] FAIL: server.js missing signing secret guard: ${secretGuard}`);
  failed = true;
} else {
  console.log("[verify-build] OK: server.js contains DOWNLOAD_SIGNING_SECRET production guard");
}

if (!serverJs.includes("/api/order-done")) {
  console.error("[verify-build] FAIL: server.js missing /api/order-done endpoint");
  failed = true;
} else {
  console.log("[verify-build] OK: server.js contains /api/order-done endpoint");
}

if (failed) {
  process.exit(1);
}
console.log("[verify-build] PASS");
