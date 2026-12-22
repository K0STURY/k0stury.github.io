import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

// Last step of a build, on the built files only (never the art in src/assets):
//  - Astro 4.0 keeps every full-size original next to the webps made from it (it loses track of
//    which ones pages use). Pictures no page, script or stylesheet mentions are removed.
//  - Vectors carry their textures and shadows as pictures up to 5000px, tens of MB in all. They're
//    never shown anywhere near that big, so those are scaled down and saved as webp.
const TEXTURE_EDGE = 1600; // px; the prints they play on are ~800px across, twice that on a high-density screen

export default function slimBuild() {
  return {
    name: "slim-build",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const files = (await fs.readdir(root, { recursive: true })).map((name) => path.join(root, name));
        const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

        let saved = 0;
        for (const file of files.filter((f) => /^VECTOR\..*\.svg$/.test(path.basename(f)))) {
          const before = await fs.readFile(file, "utf8");
          const after = await slimVector(before);
          await fs.writeFile(file, after);
          saved += before.length - after.length;
        }

        const texts = await Promise.all(
          files.filter((f) => /\.(html|js|css|json|xml|webmanifest)$/.test(f)).map((f) => fs.readFile(f, "utf8")),
        );
        const text = texts.join("\n");
        const unused = files.filter((f) => {
          const name = path.basename(f);
          return path.basename(path.dirname(f)) === "_astro" && /\.(png|jpe?g)$/.test(name) && !text.includes(name) && !text.includes(encodeURI(name));
        });
        let dropped = 0;
        for (const file of unused) {
          dropped += (await fs.stat(file)).size;
          await fs.unlink(file);
        }
        logger.info(`vectors ${mb(saved)} lighter, ${unused.length} unused originals removed (${mb(dropped)})`);
      },
    },
  };
}

async function slimVector(svg) {
  const pictures = [...new Set(svg.match(/data:image\/(?:png|jpe?g);base64,[^"')]+/g))];
  for (const uri of pictures) {
    const picture = Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64");
    const small = await sharp(picture)
      .resize({ width: TEXTURE_EDGE, height: TEXTURE_EDGE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 75 })
      .toBuffer();
    if (small.length < picture.length) svg = svg.replace(uri, () => `data:image/webp;base64,${small.toString("base64")}`);
  }
  // Scaling rounds to whole pixels: fill each picture's own box exactly, so nothing shifts
  return svg.replaceAll("<image ", '<image preserveAspectRatio="none" ');
}
