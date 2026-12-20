
import "dotenv/config";
import express from "express";
import multer from "multer";
import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";

const router = express.Router();

/* =========================
   PUSH NOTIFICATION SETUP
========================= */

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_KEY
);

webpush.setVapidDetails(
  "mailto:thefcooperation@gmail.com",
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

/* =========================
   SEND PUSH NOTIFICATION
========================= */

async function sendPushNotification(deviceId, title, body) {
  try {
    if (!deviceId) {
      console.log("No device ID supplied. Push skipped.");
      return false;
    }

    // Retrieve this device's subscription
    const { data, error } = await supabase
      .from("fai_push_subscriptions")
      .select("subscription")
      .eq("device_id", deviceId)
      .limit(1)
      .maybeSingle();

    if (error) throw error;

    if (!data?.subscription) {
      console.log("No push subscription found for:", deviceId);
      return false;
    }

    // Send notification to the device
    await webpush.sendNotification(
      data.subscription,
      JSON.stringify({
        title,
        body,
        url: "/study"
      })
    );

    console.log("Push notification sent:", title);

    return true;

  } catch (error) {
    console.error("Push notification failed:", error.message);
    return false;
  }
}

const MODELS = [
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
  "gemini-3.1-pro-preview"
];

let nextModelIndex = 0;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 20
  }
});

/* =========================
   JSON CLEANING
========================= */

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

/* =========================
   RESULT VALIDATION
========================= */

function validateResult(data) {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    typeof data.title !== "string" ||
    !data.title.trim() ||
    !Array.isArray(data.sections) ||
    data.sections.length === 0
  ) {
    throw new Error("Gemini returned an invalid notes structure.");
  }

  for (const section of data.sections) {
    if (
      typeof section.title !== "string" ||
      !section.title.trim() ||
      typeof section.content !== "string" ||
      !section.content.trim()
    ) {
      throw new Error("A generated section has an invalid structure.");
    }
  }

  if (
    data.unreadable_content !== undefined &&
    !Array.isArray(data.unreadable_content)
  ) {
    throw new Error("Invalid unreadable_content structure.");
  }

  return true;
}

/* =========================
   GENERATE NOTES
========================= */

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
const deviceId = String(req.body.device_id || "").trim();
const files = req.files || [];

      await sendPushNotification(
  deviceId,
  "FAI is getting started",
  "Your study notes are being prepared. 10% complete."
);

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

      /* =========================
         FILE VALIDATION
      ========================= */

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

      /* =========================
         BUILD GEMINI PROMPT
      ========================= */

      const parts = [];

      await sendPushNotification(
  deviceId,
  "FAI: Preparing materials",
  "Your notes and uploaded files are being organised. 25% complete."
);

      parts.push({
        text: `
You are FAI, an intelligent study-note organisation engine.

YOUR TASK:

Organise the supplied lecture material into a properly
structured study note containing multiple sections.

The final result will be displayed to students as separate
study cards. Each section must therefore be an independent
object in the JSON sections array.

TOPIC:
${topic}

==================================================
MOST IMPORTANT RULE: PRESERVE ORIGINAL WORDING
==================================================

The supplied material is the source of truth.

Do NOT summarise.
Do NOT paraphrase.
Do NOT simplify.
Do NOT rewrite.
Do NOT correct grammar or spelling.
Do NOT replace words with synonyms.
Do NOT remove repeated information.
Do NOT add explanations or outside information.

Preserve the original wording, punctuation, numbers,
formulas, symbols, names, dates and examples wherever
readable.

You may create suitable section titles, but the content
inside each section must retain the original source wording.

==================================================
TYPED NOTES
==================================================

Preserve the following typed material word-for-word.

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
- Transcribe readable content accurately.
- Do not guess words that cannot be read.

For PDFs:
- Read every supplied page.
- Preserve the original page order.
- Extract all readable educational content.

For text files:
- Preserve the original text.

If something is unreadable, do not invent it.
Record a brief description in "unreadable_content".

If typed notes and uploaded files both exist, preserve both.
Do not silently remove repeated or conflicting information.

==================================================
SECTION ORGANISATION
==================================================

Divide the material into logical study sections.

IMPORTANT:

The sections array determines how many separate cards
the student sees.

Each section must have:

- title: A meaningful heading for that section.
- content: The original source material belonging to it.

For short notes:
- Create a reasonable number of sections.
- Do not split every sentence into a separate section.
- Do not create unnecessary sections.

For long notes:
- Create as many sections as necessary.
- Keep each section focused on one main subject.
- Aim for approximately 300–700 words per section when possible.
- A section may be longer when necessary to keep related
  information together.
- Do not remove information to meet a word limit.

Preserve the original order of the material.

Do not combine the entire lecture note into one section
when it clearly contains several different topics.

Do not create empty sections.

==================================================
STRICT JSON OUTPUT
==================================================

Return ONLY valid JSON.

No Markdown.
No code fences.
No explanation outside the JSON.

Use exactly this structure:

{
  "title": "A suitable title for the study note",
  "sections": [
    {
      "title": "Definition of the Topic",
      "content": "Original source material word-for-word."
    },
    {
      "title": "History and Development",
      "content": "Original source material word-for-word."
    }
  ],
  "unreadable_content": []
}

The title should describe the complete study note.

The sections array must contain every readable part of
the supplied material.

Each separate topic or logical subject should have its
own section when appropriate.

The content fields must preserve the original wording.

The unreadable_content field must be an array of brief
descriptions of material that could not be read.

If everything was readable, return an empty array.

Do not include university, course, uploaded_by, files,
or other metadata. The server will add those fields.

==================================================
FINAL VERIFICATION
==================================================

Before returning, verify that:

1. Every supplied source was processed.
2. No readable information was omitted.
3. Original wording was preserved.
4. Sections are logically separated.
5. Long notes have multiple sections where appropriate.
6. Sections are in the correct order.
7. No section has empty content.
8. The response is valid JSON.
`
      });

      /* =========================
         PROCESS UPLOADED FILES
      ========================= */

      for (const file of files) {
        if (file.mimetype === "text/plain") {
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
            mime_type: file.mimetype,
            data: file.buffer.toString("base64")
          }
        });
      }

      await sendPushNotification(
  deviceId,
  "FAI: Materials ready",
  "Your materials have been processed. FAI is preparing to analyse them. 45% complete."
);

      /* =========================
         ROUND ROBIN MODEL SELECTION
      ========================= */

      const startIndex = nextModelIndex;

      nextModelIndex =
        (nextModelIndex + 1) % MODELS.length;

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
      const attemptedModels = [];

await sendPushNotification(
  deviceId,
  "FAI: Analysing your materials",
  "FAI is now processing your study materials with AI. 65% complete."
);
      
      /* =========================
         TRY MODELS
      ========================= */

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

          await sendPushNotification(
  deviceId,
  "FAI: Final checks",
  "Your study notes have been generated and are being checked. 85% complete."
);

          /* =========================
             RETURN ADMIN-COMPATIBLE NOTE
          ========================= */
await sendPushNotification(
  deviceId,
  "FAI: Notes completed",
  "Your study notes are ready. 100% complete."
);
          return res.status(200).json({
            success: true,

            university: "Not specified",

            course: "Not specified",

            topic,

            title: noteData.title,

            uploaded_by: "Student",

            sections: noteData.sections,

            files: [],

            unreadable_content:
              noteData.unreadable_content || [],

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

      await sendPushNotification(
  deviceId,
  "FAI: Generation failed",
  "FAI couldn't generate your study notes. Please try again."
);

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
      