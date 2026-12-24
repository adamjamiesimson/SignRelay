import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile } from "node:fs/promises";

// SignRelay Adapt can compare personal signs with the V4 L candidate. The app's own recognition does not use it, so the model stays in
// engine-v4 and is copied for the browser here. Track L only: nothing trained on restricted data may be copied by this script.
const from = new URL("../engine-v4/models/v4.0-l1/", import.meta.url), to = new URL("../public/models/asl-v4l/", import.meta.url);
const PINS = {
  "model.onnx": "7027be80cedb1d6111b61a9fc85464d8a8216a44c1339c56019278c9d0fe437f",
  "meta.json": "0c9209fc6a259e54217286b0a5c5fe53e226b9f17fea1f85bb053e3989b160fc",
  "policy.json": "f98ed9e532f0ba4427e76baa0a4b0a994faf250e0043bf8eba9540911fbd3b7d",
};
await mkdir(to, { recursive: true });
for (const [file, sha256] of Object.entries(PINS)) {
  if (createHash("sha256").update(await readFile(new URL(file, from))).digest("hex") !== sha256) throw new Error(`engine-v4 ${file} is not the reviewed ASL V4 L file.`);
  await copyFile(new URL(file, from), new URL(file, to));
}
await copyFile(new URL("ATTRIBUTION.md", from), new URL("ATTRIBUTION.md", to));
