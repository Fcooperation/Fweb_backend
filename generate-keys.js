
import webpush from "web-push";

export default function generateKeys(req, res) {
  try {
    const setupSecret = process.env.KEY_GENERATION_SECRET;

    if (!setupSecret) {
      return res.status(503).json({
        success: false,
        error: "Key generation is disabled."
      });
    }

    if (req.headers["x-setup-secret"] !== setupSecret) {
      return res.status(403).json({
        success: false,
        error: "Invalid setup secret."
      });
    }

    const keys = webpush.generateVAPIDKeys();

    console.log("VAPID keys generated successfully.");

    return res.json({
      success: true,
      publicKey: keys.publicKey,
      privateKey: keys.privateKey
    });

  } catch (error) {
    console.error("VAPID generation error:", error.message);

    return res.status(500).json({
      success: false,
      error: "Unable to generate VAPID keys."
    });
  }
}
