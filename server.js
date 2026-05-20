import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const publicDir = resolve(__dirname, "public");
const port = Number(process.env.PORT || 3000);

loadEnvFile();

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp"
};

createServer(async (req, res) => {
  try {
    if (req.method === "POST" && req.url === "/api/generate") {
      await handleGenerate(req, res);
      return;
    }

    if (req.method !== "GET") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }

    await serveStatic(req, res);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: "Server error" });
  }
}).listen(port, () => {
  console.log(`K-pop Thumbnail Engine running at http://localhost:${port}`);
});

function loadEnvFile() {
  const envPath = join(__dirname, ".env");
  if (!existsSync(envPath)) return;

  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [key, ...valueParts] = trimmed.split("=");
    if (!process.env[key]) {
      process.env[key] = valueParts.join("=").replace(/^["']|["']$/g, "");
    }
  }
}

async function serveStatic(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const cleanPath = requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname;
  const filePath = resolve(publicDir, `.${decodeURIComponent(cleanPath)}`);

  if (!filePath.startsWith(publicDir)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  try {
    const body = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": mimeTypes[extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(body);
  } catch {
    sendJson(res, 404, { error: "Not found" });
  }
}

async function handleGenerate(req, res) {
  const body = await readJson(req);
  const fallback = buildStructuredOutput(body);
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    sendJson(res, 200, { mode: "rules", output: fallback });
    return;
  }

  try {
    const aiOutput = await askOpenAI(apiKey, body, fallback);
    sendJson(res, 200, { mode: "ai", output: aiOutput });
  } catch (error) {
    console.error("OpenAI generation failed:", error.message);
    sendJson(res, 200, { mode: "rules", output: fallback, warning: "AI generation failed; returned rule-based output." });
  }
}

function readJson(req) {
  return new Promise((resolveRequest, reject) => {
    let raw = "";
    req.on("data", chunk => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        req.destroy();
        reject(new Error("Request too large"));
      }
    });
    req.on("end", () => {
      try {
        resolveRequest(JSON.parse(raw || "{}"));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

async function askOpenAI(apiKey, form, fallback) {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: "gpt-4.1-mini",
      temperature: 0.35,
      input: [
        {
          role: "system",
          content: "You are a thumbnail creative director for YouTube K-pop dance cover imagery. Return strict JSON matching the provided keys. Obey approved text exactly. Never add unapproved words."
        },
        {
          role: "user",
          content: JSON.stringify({
            requirements: [
              "Create a 16:9 YouTube thumbnail image generation package.",
              "Always prioritize title readability.",
              "Always preserve hero prominence.",
              "Always clean distracting background clutter.",
              "Always include only approved text.",
              "Include a border by default unless explicitly disabled.",
              "Do not include KPOP IN PUBLIC unless selected."
            ],
            form,
            fallbackShape: fallback
          })
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "thumbnail_prompt_package",
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["creativeBrief", "compositionMap", "imagePrompt", "negativePrompt", "revisionPrompt"],
            properties: {
              creativeBrief: { type: "string" },
              compositionMap: { type: "string" },
              imagePrompt: { type: "string" },
              negativePrompt: { type: "string" },
              revisionPrompt: { type: "string" }
            }
          }
        }
      }
    })
  });

  if (!response.ok) {
    throw new Error(`OpenAI API returned ${response.status}`);
  }

  const data = await response.json();
  const text = data.output_text || data.output?.flatMap(item => item.content || []).find(item => item.type === "output_text")?.text;
  return JSON.parse(text);
}

function buildStructuredOutput(form) {
  const songTitle = cleanText(form.songTitle || "SONG TITLE");
  const artist = cleanText(form.artist || "");
  const labels = Array.isArray(form.labels) ? form.labels.map(cleanText).filter(Boolean) : [];
  const customLabel = cleanText(form.customLabel || "");
  if (customLabel) labels.push(customLabel);

  const approvedText = [songTitle, artist, ...labels].filter(Boolean);
  const border = form.includeBorder !== false ? `${form.borderStyle || "clean high-contrast"} border` : "no border";
  const heroPosition = form.heroPosition || "right third";
  const titleZone = form.titleZone || "left third";
  const groupPlacement = form.groupPlacement || "wide background layer";
  const mood = form.mood || "premium performance pop";
  const color = form.colorPalette || "black, white, hot pink, cyan, and signal yellow accents";
  const typeStyle = form.typeStyle || "bold condensed headline";
  const logoLine = form.hasLogo ? "Place the uploaded logo small and clean in a corner without competing with the title." : "No logo text or marks unless supplied.";
  const referenceLine = form.hasStyleRef ? "Use the uploaded typography/style reference for layout energy and type hierarchy only." : "Use a modern K-pop YouTube thumbnail style without copying any specific reference.";
  const clutter = form.cleanup?.length ? form.cleanup.join(", ") : "background clutter, stray objects, messy wall marks, awkward crops";
  const forbiddenText = ["KPOP IN PUBLIC", "official", "MV", "reaction", "lyrics", "unapproved credits"].filter(item => !approvedText.includes(item));

  return {
    creativeBrief: [
      `Create a 16:9 YouTube thumbnail for a K-pop dance cover of "${songTitle}".`,
      artist ? `Artist/source label: ${artist}.` : "No artist/source label unless entered by the user.",
      `Approved visible text only: ${approvedText.join(" | ")}.`,
      `Mood: ${mood}. Color direction: ${color}.`,
      "The title must be immediately readable at mobile size, the hero portrait must remain the dominant figure, and the group photo should support the energy without taking over."
    ].join(" "),
    compositionMap: [
      `Canvas: 16:9 YouTube thumbnail, high-resolution, ${border}.`,
      `Hero portrait: dominant cutout on the ${heroPosition}, sharp face detail, clean edge separation, confident performance expression.`,
      `Group photo: ${groupPlacement}, treated as supporting context with cleaned background and controlled contrast.`,
      `Title: "${songTitle}" locked to the ${titleZone}, large ${typeStyle}, strong outline or shadow for readability.`,
      `Supporting labels: ${labels.length ? labels.join(", ") : "none"}. ${logoLine} ${referenceLine}`
    ].join("\n"),
    imagePrompt: [
      `Design a polished 16:9 YouTube thumbnail for a K-pop dance cover using the uploaded group photo and uploaded hero portrait.`,
      `Feature the hero portrait prominently on the ${heroPosition}; preserve face clarity, wardrobe shape, and performance attitude.`,
      `Use the group photo as ${groupPlacement}; clean distracting background clutter and keep the dancers recognizable but secondary.`,
      `Add only this approved text: ${approvedText.join(" | ")}. Set the main title "${songTitle}" in ${typeStyle} typography on the ${titleZone}, with high contrast, readable spacing, and no text collisions.`,
      `Style direction: ${mood}; palette: ${color}; add energetic K-pop editorial lighting, crisp cutouts, tasteful glow accents, depth, and a ${border}.`,
      `${logoLine} ${referenceLine}`,
      "Prioritize title readability, hero prominence, clean composition, and YouTube thumbnail impact."
    ].join(" "),
    negativePrompt: [
      `Do not add any text except: ${approvedText.join(" | ")}.`,
      `Forbidden text: ${forbiddenText.join(", ")}.`,
      "No fake logos, no watermarks, no misspelled title, no unreadable tiny lettering, no duplicated faces, no distorted hands, no warped bodies, no smeared eyes, no cluttered backgrounds, no low contrast title, no cropped-off hero face, no extra dancers invented beyond the uploaded assets."
    ].join(" "),
    revisionPrompt: [
      "Revise the thumbnail while preserving the uploaded group photo, uploaded hero portrait, approved text, 16:9 format, and border.",
      "Make the title more readable at mobile size, keep the hero portrait dominant, remove distracting background clutter, and do not introduce any new text.",
      "Requested change: [describe the specific adjustment here]."
    ].join(" ")
  };
}

function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}
