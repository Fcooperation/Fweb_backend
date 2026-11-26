
import "dotenv/config";
import express from "express";
import multer from "multer";

const router = express.Router();

const MODELS = [
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
  "gemini-3.1-pro-preview"
];

// Tracks which model should start the next request.
let nextModelIndex = 0;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 20
  }
});

function cleanJson(answer) {
  let cleaned = answer.trim();

  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "");
  cleaned = cleaned.replace(/\s*```$/i, "");

  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");

  if (first === -1 || last === -1) {
    throw new Error("Gemini did not return a JSON object.");
  }

  return cleaned.slice(first, last + 1);
}

function validateResult(data) {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data.success !== true ||
    !Array.isArray(data.sessions)
  ) {
    throw new Error("Gemini returned an invalid notes structure.");
  }

  if (data.sessions.length === 0) {
    throw new Error("Gemini returned no study sessions.");
  }

  for (const session of data.sessions) {
    if (
      typeof session.session_number !== "number" ||
      typeof session.title !== "string" ||
      typeof session.content !== "string" ||
      !session.content.trim()
    ) {
      throw new Error("A generated session has an invalid structure.");
    }
  }

  return true;
}

router.post(
  "/fai-generate-notes",
  upload.array("files", 20),
  async (req, res) => {
    try {
      const API_KEY = process.env.GEMINI_API_KEY;

      if (!API_KEY) {
        return res.status(500).json({
          success: false,
          error: "Gemini API key is not configured."
        });
      }

      const topic = String(req.body.topic || "").trim();
      const noteContent = String(req.body.note_content || "").trim();
      const files = req.files || [];

      if (!topic) {
        return res.status(400).json({
          success: false,
          error: "Please provide a topic."
        });
      }

      if (!noteContent && files.length === 0) {
        return res.status(400).json({
          success: false,
          error: "Please provide notes or upload a file."
        });
      }

      // Validate files before contacting Gemini.
      const supportedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "application/pdf",
        "text/plain"
      ];

      for (const file of files) {
        if (!supportedTypes.includes(file.mimetype)) {
          return res.status(400).json({
            success: false,
            error: `Unsupported file type: ${file.originalname}. Use JPG, PNG, WEBP, PDF or TXT.`
          });
        }
      }

      const parts = [];

      parts.push({
        text: `
You are FAI, an exact study-note transcription and organisation engine.

TASK:
Organise the supplied study material into manageable study sessions.

TOPIC:
${topic}

==================================================
MOST IMPORTANT RULE: PRESERVE ORIGINAL WORDING
==================================================

The supplied material is the source of truth.

Do NOT summarise it.
Do NOT paraphrase it.
Do NOT simplify it.
Do NOT rewrite it.
Do NOT correct grammar or spelling.
Do NOT replace words with synonyms.
Do NOT remove repeated information.
Do NOT add explanations or outside information.

Preserve the original wording, punctuation, numbers, formulas,
symbols, names, dates and examples wherever readable.

You may create session titles and divide the material into
logical sections. These titles must not change the source content.

==================================================
TYPED NOTES
==================================================

The following is the user's typed source material.

Preserve it word-for-word.

If it contains multiple paragraphs, preserve their order and
paragraph separation.

Do not leave out any part of it.

BEGIN TYPED SOURCE:

${noteContent || "[No typed notes supplied. Read the uploaded files.]"}

END TYPED SOURCE.

==================================================
UPLOADED IMAGES AND DOCUMENTS
==================================================

Read EVERY uploaded file.

For images:
- Read all visible text.
- Read handwritten text when legible.
- Inspect diagrams, tables, labels and formulas.
- Transcribe readable content as accurately as possible.
- Do not guess words that cannot be read.

For PDFs:
- Read every supplied page.
- Preserve the original order.
- Extract all readable educational content.

For text files:
- Preserve the original text.

If something is unreadable, do not invent it.
Record a brief description of the unreadable part in
"unreadable_content".

If typed notes and uploaded files both exist, preserve both.
Do not silently remove repeated or conflicting information.

==================================================
STUDY SESSION ORGANISATION
==================================================

Divide the material into logical study sessions.

Each session should contain a manageable amount of material.
Aim for approximately 400–800 words per session when possible.

However:
- Do not cut off sentences.
- Do not remove information to meet a word limit.
- Keep related paragraphs together.
- Preserve the original order of the source material.
- Create additional sessions when necessary.
- Do not force a short note into unnecessary sessions.

The content of each session must consist of the original
source wording, not a summary.

==================================================
STRICT JSON OUTPUT
==================================================

Return ONLY valid JSON.

No Markdown.
No code fences.
No explanation outside the JSON.

Use exactly this structure:

{
  "success": true,
  "topic": "${topic.replace(/"/g, '\\"')}",
  "sessions": [
    {
      "session_number": 1,
      "title": "Session title",
      "content": "Original source material word-for-word"
    }
  ],
  "unreadable_content": []
}

The "sessions" array must contain every readable part of
the supplied material.

The "content" field must preserve the source wording.

The "unreadable_content" field must be an array of brief
descriptions of material that could not be read.
If everything was readable, return an empty array.

Do not include university, course, uploader, or other metadata.

Before returning, verify that:
1. Every supplied source was processed.
2. No readable information was omitted.
3. The original wording was preserved.
4. Sessions are in the correct order.
5. The response is valid JSON.
`
      });

      // Process uploaded files.
      for (const file of files) {
        const mime = file.mimetype;

        if (mime === "text/plain") {
          parts.push({
            text: `
UPLOADED TEXT FILE: ${file.originalname}

${file.buffer.toString("utf8")}
`
          });

          continue;
        }

        parts.push({
          text: `Read and transcribe all readable content from: ${file.originalname}`
        });

        parts.push({
          inline_data: {
            mime_type: mime,
            data: file.buffer.toString("base64")
          }
        });
      }

      // ROUND ROBIN MODEL SELECTION
      const startIndex = nextModelIndex;

      nextModelIndex =
        (nextModelIndex + 1) % MODELS.length;

      // Rotate model order for this request.
      const modelOrder = MODELS.map((_, index) => {
        return MODELS[
          (startIndex + index) % MODELS.length
        ];
      });

      console.log(
        "FAI model order:",
        modelOrder.join(" -> ")
      );

      let lastError = "All Gemini models failed.";
      let attemptedModels = [];

      // Try models in round-robin order.
      for (const model of modelOrder) {
        attemptedModels.push(model);

        try {
          console.log(`FAI trying model: ${model}`);

          const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-goog-api-key": API_KEY
              },
              body: JSON.stringify({
                contents: [
                  {
                    role: "user",
                    parts
                  }
                ],
                generationConfig: {
                  temperature: 0,
                  maxOutputTokens: 32768,
                  responseMimeType: "application/json"
                }
              })
            }
          );

          if (!response.ok) {
            lastError = await response.text();

            console.error(
              `Model ${model} failed with status ${response.status}:`,
              lastError
            );

            continue;
          }

          const result = await response.json();

          const answer =
            result?.candidates?.[0]?.content?.parts
              ?.map(part => part.text || "")
              .join("")
              .trim();

          if (!answer) {
            lastError =
              `Model ${model} returned an empty response.`;

            console.error(lastError);

            continue;
          }

          let noteData;

          try {
            noteData = JSON.parse(cleanJson(answer));
            validateResult(noteData);

          } catch (error) {
            lastError = error.message;

            console.error(
              `Invalid response from ${model}:`,
              answer.slice(0, 1500)
            );

            continue;
          }

          console.log(
            `FAI successfully generated notes using ${model}`
          );

          return res.status(200).json({
            ...noteData,
            model,
            attempted_models: attemptedModels
          });

        } catch (error) {
          lastError = error.message;

          console.error(
            `Gemini error (${model}):`,
            error.message
          );
        }
      }

      return res.status(502).json({
        success: false,
        error: "FAI could not generate your notes.",
        details: lastError,
        attempted_models: attemptedModels
      });

    } catch (error) {
      console.error("FAI GENERATE NOTES ERROR:", error);

      return res.status(500).json({
        success: false,
        error: "Something went wrong while generating your notes.",
        details: error.message
      });
    }
  }
);

export default router;
        
