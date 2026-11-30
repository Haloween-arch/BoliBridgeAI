# Translation and voice services

## Select a mode

The demo runs the sample employment discussion using five curated Hindi, Kannada and English utterances. Its three main turns cover arrival time, daily pay and Saturday payment. Two further utterances exercise correction and clarification. Exact matching tolerates differences in capitalization, whitespace and spoken punctuation. New statements outside the sample produce a message explaining the limit. Demo interactions make zero Gemini requests.

For live translation, set `GEMINI_API_KEY` on the backend, enable live mode in deployment settings and start a new conversation. The default `GEMINI_MODEL` is `gemini-3.6-flash`. Choose another model only after checking access and support for structured text output. This integration uses the text generation API. Google’s separate realtime audio product is optional for other applications. [Model capabilities](https://ai.google.dev/gemini-api/docs/models/gemini-3.6-flash)

## What reaches Gemini

Each live turn makes one HTTPS request carrying the current transcript, participant role, language pair, category-specific terminology and up to six preceding turns. Google receives this data for processing before either participant saves a record. The request contains the API key in a server-side header. Review Google’s data terms for the tier and country used before sharing real employment details. [Gemini API terms](https://ai.google.dev/gemini-api/terms)

The backend calls `generateContent` with a Pydantic-derived JSON schema. The response carries a direct translation, proposed facts, bilingual values, verbatim evidence and fields needing clarification. BoliBridge checks the evidence against the current transcript, validates the structure and passes the remaining candidates to the understanding engine. A speaker must repeat an unclear safety instruction. Schema validation cannot establish translation accuracy. Both participants review the values before saving. [REST reference](https://ai.google.dev/api/generate-content) · [Structured outputs](https://ai.google.dev/gemini-api/docs/structured-output)

## Quotas and outages

Gemini access, quotas and prices depend on project, tier and model. Paid calls can incur input and output token charges, including the recent context and generated structured data. Set quotas and billing alerts for a public deployment. The provider returns distinct application errors for throttling, request timeout, configuration rejection, malformed output and upstream outages. Retry the turn after transient failures, or start a separate demo conversation. [Pricing](https://ai.google.dev/gemini-api/docs/pricing) · [Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)

## Speech input and playback

The browser handles recognition and speech synthesis. The platform may send microphone audio to a browser-vendor speech service. Recognition quality and language support depend on browser, operating system, microphone permissions and network. On a shared device, check who can hear playback before discussing pay. Use HTTPS or localhost for microphone access. If recognition is unavailable, type or dictate into the editable transcript with Wispr Flow. If a matching Hindi or Kannada voice is missing, read the translation on screen. [Speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) · [Available voices](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/getVoices)

## Future provider integration

A BHASHINI or other translation adapter can implement the same `interpret` contract. It must preserve direction, report ambiguity, supply field evidence during extraction and return bilingual values. Keep credentials and provider-specific handling in the backend. Server transcription, multilingual server TTS and full offline speech translation remain future work.
