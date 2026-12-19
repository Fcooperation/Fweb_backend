
import webpush from "web-push";

let vapidKeys = null;

export default function generateKeys(req, res) {
  try {
    if (!vapidKeys) {
      vapidKeys = webpush.generateVAPIDKeys();

      console.log("FStudy VAPID keys generated.");
    }

    return res.json({
      success: true,
      publicKey: vapidKeys.publicKey,
      privateKey: vapidKeys.privateKey
    });

  } catch (error) {
    console.error("VAPID error:", error.message);

    return res.status(500).json({
      success: false,
      error: "Unable to generate VAPID keys."
    });
  }
}

export function getVapidKeys() {
  if (!vapidKeys) {
    vapidKeys = webpush.generateVAPIDKeys();
  }

  return vapidKeys;
}
