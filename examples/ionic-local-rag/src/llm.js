/**
 * The phone's own model, through Ionic's @capacitor/local-llm plugin:
 * Apple Intelligence (Foundation Models) on iOS 26+, Gemini Nano (ML Kit
 * GenAI) on Android. The plugin only generates text; retrieval and the
 * answer check are this library's (rag.js).
 *
 * It needs a physical device that supports one of those models: an iPhone
 * 15 Pro or later with Apple Intelligence on, or an Android phone with
 * Gemini Nano such as a Pixel 9. In a browser, a simulator without Apple
 * Intelligence or an Android emulator, status() says why and the app falls
 * back to checking an answer you type.
 */
import { Capacitor } from "@capacitor/core";
import { LocalLLM } from "@capacitor/local-llm";

/**
 * Whether the model can answer now.
 * @returns {Promise<{status: 'available'|'downloadable'|'notready'|'unavailable'|'web', message: string}>}
 */
export async function status() {
  if (!Capacitor.isNativePlatform()) {
    return {
      status: "web",
      message:
        "On-device models run only in the iOS and Android app. Type an answer to check it against the passages.",
    };
  }
  try {
    const { status } = await LocalLLM.systemAvailability();
    const messages = {
      available: "On-device model ready.",
      downloadable:
        "The on-device model isn't on this phone yet. Download it to answer offline.",
      notready: "The on-device model is still preparing. Try again shortly.",
      unavailable:
        "This device has no on-device model (Apple Intelligence or Gemini Nano). Type an answer to check it.",
    };
    return { status, message: messages[status] ?? status };
  } catch (error) {
    return { status: "unavailable", message: describeError(error) };
  }
}

/**
 * Start the model download (Android only; iOS manages its model itself),
 * then resolve when it is available.
 * @param {(state: string) => void} [onChange]
 */
export async function download(onChange = () => {}) {
  const handle = await LocalLLM.addListener(
    "systemAvailabilityChange",
    ({ status }) => onChange(status),
  );
  try {
    await LocalLLM.download();
    for (;;) {
      const { status } = await LocalLLM.systemAvailability();
      if (status === "available") return;
      if (status === "unavailable")
        throw new Error("The model can't be downloaded on this device.");
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  } finally {
    await handle.remove();
  }
}

/**
 * Generate an answer on the device. Each question is its own prompt (no
 * sessionId), so earlier answers don't leak into later ones. Android caps
 * the output at 256 tokens. AICore can answer BUSY when another app is
 * using the model, so that is retried with backoff.
 *
 * @param {string} prompt
 * @param {string} instructions
 * @returns {Promise<string>}
 */
export async function generate(prompt, instructions) {
  for (let attempt = 0; ; attempt++) {
    try {
      const { text } = await LocalLLM.prompt({
        prompt,
        instructions,
        options: { temperature: 0, maximumOutputTokens: 256 },
      });
      return text;
    } catch (error) {
      const busy =
        error?.code === "LOCAL_LLM_RESPONSE_IN_PROGRESS" ||
        /BUSY/i.test(error?.message ?? "");
      if (!busy || attempt >= 3) throw new Error(describeError(error));
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
}

/** A readable message for the plugin's error codes. */
export function describeError(error) {
  const messages = {
    LOCAL_LLM_NOT_ENABLED:
      "Turn on Apple Intelligence in Settings to use the on-device model.",
    LOCAL_LLM_NOT_READY:
      "The on-device model is still preparing. Try again shortly.",
    LOCAL_LLM_UNAVAILABLE: "This device has no on-device model.",
    LOCAL_LLM_UNSUPPORTED_PLATFORM:
      "This OS version has no on-device model (iOS 26 or later is needed).",
    LOCAL_LLM_WEB_NOT_SUPPORTED:
      "On-device models run only in the iOS and Android app.",
  };
  return messages[error?.code] ?? String(error?.message ?? error);
}
