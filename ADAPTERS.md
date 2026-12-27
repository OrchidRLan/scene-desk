# Adapter reference

Use **Connections** for editable session profiles. **Export** writes key-free session profiles for later import. Re-enter keys after import. For persistent, read-only profiles, copy [the launch example](examples/launch.json), remove unused entries and run `node server.js desk.local.json`. The original [single-model format](examples/config.json) still works with `SCENE_MODEL_KEY` for its one model.

## Credentials and model discovery

Use a full request URL. Remote URLs require HTTPS, local HTTP is accepted for loopback. No embedded credentials, query strings or redirects. A profile's `keyEnv` references a process variable only in a trusted launch file. The UI accepts a key for the current service lifetime. Editing a profile replaces its credential, so enter it again. Supported `auth` values are `none`, `bearer`, `key` (Authorization Key), `x-api-key`, `api-key` and `x-goog-api-key`. The launch-only `headerEnv` maps additional X-*, api-key or OpenAI project/organization header names to environment variable names. Keep all secrets out of parameters and templates.

**List available models** makes an explicit GET using the destination and credential in the editor. Chat, Responses and Messages use the corresponding models path. Gemini lists models under the API version and Ollama uses tags. This is a first-page convenience, limited to 250 entries. Enter the ID directly for gateways with a custom directory.

## MCP

```json
{
  "mcpServers": {
    "Local": {"command": "node", "args": ["examples/frame-tools.js"], "passEnv": ["HOME"]},
    "Team": {"type": "http", "url": "https://tools.example.invalid/mcp", "keyEnv": "TEAM_TOKEN"}
  }
}
```

Use `type: "sse"` for a legacy endpoint. Local command execution is only available in launch files. It starts when you click Connect. Use absolute paths when needed. PATH is inherited, other inherited variables are cleared unless listed in `passEnv`. `env` supplies literal strings. The dedicated legacy model key is reserved. Do not run untrusted commands or pass unrelated secrets. See [MCP transports](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) and [tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools).

Each server has its own SDK client. Reconnect to refresh a catalog. Simple inputs become editable fields. Use raw JSON for arrays, nested inputs and other advanced schemas. The server validates arguments. Results support text, structured JSON fallback and up to four small JPEG, PNG or WebP images. Catalogs are capped at 256 tools and eight pages. Resources, sampling, elicitation and interactive OAuth are outside the current tool client. Use an approved access token where the provider supports it.

## Analysis

| Kind | Request path | Notes |
| --- | --- | --- |
| `chat` | `/v1/chat/completions` | OpenAI-compatible image_url parts, non-streaming, bearer by default |
| `responses` | `/v1/responses` | [Input image parts](https://developers.openai.com/api/docs/guides/images-vision), store disabled, text output |
| `messages` | `/v1/messages` | [Base64 JPEG sources](https://platform.claude.com/docs/en/build-with-claude/vision), x-api-key, default max_tokens 1024 |
| `gemini` | `/v1beta/models/{model}:generateContent` | [Inline data](https://ai.google.dev/gemini-api/docs/video-understanding), x-goog-api-key. The adapter substitutes the model ID |
| `ollama` | `/api/chat` | [Base64 images](https://docs.ollama.com/capabilities/vision). Select None for an unauthenticated local endpoint |

The analysis client expects complete text results. Parameters are merged into the provider request before required fields. For Gemini put model settings in `generationConfig`. Ollama uses `options`. Chat-compatible gateways vary. Keep defaults empty initially. Vision input is sampled to a maximum long edge of 960 px. Clip input sends the whole chosen file, independent of the frame tray. Supported MIME types include MP4, WebM, QuickTime, WAV, MP3, MP4 audio, Ogg and WebM audio.

## Video generation

### fal

Set the complete queue route, including the model path. The default auth scheme is Key. For example, [Kling image to video](https://fal.ai/models/fal-ai/kling-video/v2.6/pro/image-to-video/api) uses `start_image_url`. Change the image field to match your model. Check its supported resolution, duration, image representations and charges before submitting. Scene Desk follows same-origin [queue control paths](https://docs.fal.ai/model-apis/model-endpoints/queue), fetches the final response separately and supports cancellation when a cancel endpoint is provided.

### Replicate

Use `https://api.replicate.com/v1/models/OWNER/NAME/predictions` for an official model with Version blank, or `https://api.replicate.com/v1/predictions` with a version ID. The adapter wraps prompt, image and parameters under `input`. See [prediction modes](https://replicate.com/docs/topics/predictions/create-a-prediction) and [HTTP operations](https://replicate.com/docs/reference/http). A URL, a URL array or an object with a URL field is supported as the output. For an array the first output is used.

### Wan

Use the exact workspace and regional POST URL from [Model Studio](https://www.alibabacloud.com/help/en/model-studio/text-to-video-api-reference). Use a matching text-to-video or [image-to-video](https://www.alibabacloud.com/help/en/model-studio/image-to-video-api-reference) model. The adapter sends an asynchronous request with `model`, `input.prompt`, an optional image field (default `img_url`) and `parameters`. The task ID is checked on the same origin at `/api/v1/tasks/{id}`.

### ComfyUI

1. Run an existing, trusted workflow that already produces a video in ComfyUI. Export its **API format**. The visual editor graph with `nodes` and `links` is a different file type.
2. Add a ComfyUI connection with the full `/prompt` URL, typically `http://127.0.0.1:8188/prompt`. Import the API file and select a literal positive prompt input. If conditioning on a pin, select a LoadImage node. Text-only mode leaves any existing image inputs unchanged.
3. For optional literal overrides, enter a JSON object indexed by node ID, e.g. `{"3":{"seed":42,"steps":24}}`. Only existing unconnected input fields can be changed. The selected prompt and image are applied last.
4. Review the full graph. Image mode uploads one JPEG to the configured input directory before queueing. Uploaded images can remain there if queueing fails. History is checked per prompt. The first saved [video](https://docs.comfy.org/built-in-nodes/SaveVideo) in the selected output or graph is used. Browser compatibility depends on codec. Local transfers are limited to 128 MiB.

The adapter uses the [ComfyUI server routes](https://docs.comfy.org/development/comfyui-server/comms_routes). It never calls the global interrupt endpoint, which could stop a different user's render. A missing history entry is shown as queued. Use the ComfyUI queue to check execution, deletion and capacity. Use a dedicated development instance with trusted nodes.

### Custom JSON service

Start with [the import example](examples/connections.json). The following mapping submits a JSON POST and then polls with GET.

```json
{
  "body": {"model":"$model","text":"$prompt","start_frame":"$image","options":"$params"},
  "id": "task.id",
  "poll": "/tasks/{id}",
  "state": "task.state",
  "states": {"ready":"succeeded","waiting":"queued","working":"running"},
  "output": "result.video.url",
  "cancel": "/tasks/{id}/cancel",
  "cancelMethod": "POST"
}
```

Placeholders replace whole JSON values. The image is a JPEG data URL and is omitted from object fields in text-only mode. Omit `body` to submit flat parameters with model, prompt and optional reference. If the provider requires a hosted URL, choose Text only and put an authorized URL into the provider field in parameters. There is no automatic hosting of private frames.

Use dot paths, including zero-based array indices. Common status names are recognized. Map additional names in lowercase. Optional `result` provides a separate result route. Control routes must stay on the configured origin and exclude query strings. A synchronous service can simply return the media URL at `output`. It cannot be refreshed after the service stops without a poll handle. Arbitrary scripts, provider-specific signing routines and multipart APIs need an explicit adapter.

## Operational limits

Submissions require approval. Reusing the same submission identifier returns its receipt. Another click after a new approval starts a separate job. A transport error after dispatch is ambiguous. Check the provider before trying again. No automatic resubmission occurs. Job IDs, states and endpoint paths live in `.local/jobs.json`. The local journal supports up to 300 entries. Forget completed receipts when done. Forgetting a receipt does not erase any assets at a provider. Poll failures pause automatic checks.

Remote outputs are opened directly or loaded with a credential-free browser fetch, subject to HTTPS, CORS, redirects, codec support and the 128 MiB limit. The ComfyUI adapter retrieves known output files from its configured origin. Treat signed output URLs as private.
