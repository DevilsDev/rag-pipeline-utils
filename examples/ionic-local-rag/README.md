# Ionic: fully local, checked RAG

An Ionic app that answers questions from documents bundled with it, entirely on the phone, and checks every answer before showing it:

1. **Retrieval on the device.** The documents are split along their headings (`chunkMarkdown`) and indexed for keyword search (`BM25Search`) when the app starts. The best passages are cut to fit the model's context (`packContext`).
2. **Generation on the device.** Ionic's [`@capacitor/local-llm`](https://capacitorjs.com/docs/apis/local-llm) plugin calls the phone's own model: Apple Intelligence on iOS, Gemini Nano on Android. No API key, no server, and nothing leaves the phone.
3. **A check on the device.** `checkAnswer` compares each sentence of the answer with the passages. The app highlights the sentences they support and underlines the ones they don't: a changed number, a flipped negation, a dropped condition or a claim the documents never make. "The documents don't say." counts as an abstention, not an unsupported claim.

The plugin only generates text. Retrieval and the check come from `@devilsdev/rag-pipeline-utils/edge`, the build of the library without Node.js modules, which runs in the app's web view.

## What you need

- Node.js 24 or later (the Capacitor 9 CLI needs it).
- To build for iOS: a Mac with Xcode. The model needs an iPhone 15 Pro or later, or an iPad with Apple Intelligence, on iOS 26 or later, with Apple Intelligence turned on.
- To build for Android: Android Studio. The model needs a phone with Gemini Nano, such as a Pixel 9 or later. It's downloaded through Google Play services, not bundled with the app.

The model needs a physical device. Android emulators can't run it, and the iOS simulator can only when the Mac itself runs Apple Intelligence. In a browser, or on a device without the model, the app still retrieves passages and checks an answer you type in, so you can try the check anywhere.

## Run it in a browser

```bash
npm install
npm run dev
```

Pick a question, type an answer, and press **Check answer**. Try "Full-time employees get twenty-five days of paid vacation per year." for the vacation question: the changed number is flagged.

## Run it on a phone

```bash
npm install
npx cap add ios        # and/or: npx cap add android
npm run ios            # builds, syncs and opens Xcode
npm run android        # builds, syncs and opens Android Studio
```

For Android, set `minSdkVersion = 28` in `android/variables.gradle` after `npx cap add android` (Capacitor's default is 24, and the plugin needs 28). iOS needs no extra setup: Foundation Models is a system framework.

On Android, if the model shows as downloadable, press **Download model** first. Then ask a question: the answer comes from the phone's model and is checked before it's shown.

## Tests

```bash
npm test               # retrieval and the check in Node, with a stand-in model
npm run test:browser   # the built app in Chromium (needs Playwright)
```

`test:browser` runs the check in a browser engine, which is what the iOS and Android web views are, and drives the app's on-device path with a stand-in for Capacitor's iOS bridge. The plugin's calls go through Capacitor's native path as they do in the app, and the stand-in answers them. It needs Playwright: `npm install --no-save playwright && npx playwright install chromium`.

## Files

| File               | What it does                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| `src/documents.js` | The documents the app answers from. Replace them with your own Markdown.                                       |
| `src/rag.js`       | Indexing, retrieval, the prompt and the check. No native code, so it runs in Node too.                         |
| `src/llm.js`       | The phone's model through `@capacitor/local-llm`: availability, download, and generation with retries on BUSY. |
| `src/main.js`      | The Ionic screen: the question, the answer sentence by sentence, and the passages used.                        |

## Make it yours

- **Your documents.** Replace `src/documents.js`, or read Markdown files from the device with `@capacitor/filesystem` and pass them to `createIndex()`. Indexing a few hundred pages takes milliseconds, so there is no index to ship.
- **The context budget.** Apple's on-device model has 4096 tokens for the instructions, the prompt and the answer together, so `retrieve()` keeps the passages to 1,500 tokens. Android caps the answer at 256 tokens.
- **What to do with an unsupported sentence.** The app shows it underlined. To keep it from the reader instead, drop it: from 4.2.0, `repairAnswer` does that and checks the result again.
- **Paraphrases.** The check is lexical, so a correct answer in very different words can be flagged. From 4.2.0, `checkAnswer({ paraphrase })` settles those with a local entailment model. `ParaphraseChecker` itself isn't in the `/edge` build, but the option takes any object with `entailment(pairs)`, so an NLI model run with transformers.js in the web view can fill it. This example doesn't do that yet, and the default model is an 87 MB download.

`@capacitor/local-llm` is marked experimental by Ionic. Its API may change.
