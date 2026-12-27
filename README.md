# Scene Desk

**One local workspace for MCP tools, multimodal analysis and video generation.** Pin frames from a clip, run the same prompt against two models, turn either answer into a render, and bring the finished video back into the monitor.

[中文使用与接入](GUIDE.zh-CN.md) · [Adapter reference](ADAPTERS.md) · [Connection presets](examples/connections.json) · [Launch configuration](examples/launch.json)

![Three frames compared across two local model fixtures](examples/compare.png)

## Start

Use Node.js 22+ and a modern browser. Run from the repository directory.

```sh
npm ci --omit=dev --ignore-scripts
npm start
```

Open the printed loopback address. On macOS, `Start-Scene-Desk.command` installs runtime dependencies on first launch, opens a local tab and loads `desk.local.json` if present. Use only trusted launch files. Keep the terminal open. Press Ctrl+C to stop.

## A first session without keys

1. In **MCP tools**, connect the bundled Frame tools server. Select Study 02, inspect the fields for `frame_mark` and approve. A constant 24 fps gives frame 24 at 1,000 ms.
2. Import images or a local video. Pause and pin frames. The monitor can show live playback or an individual pin. **Return to clip** resumes working from the source.
3. In **Generate**, choose **Local reel** in a WebM-capable browser. Export a silent cut sequence of up to eight pins, about one second each. This browser-only proof uses no AI or API credits.

## Connect a real workflow

Open **Connections**. Select a protocol, give the connection a unique name, confirm the full endpoint and add the appropriate key. Model listing works on compatible standard routes. A listed ID can still lack image or video support. Each service has independent credentials and default parameters.

| Workspace | Adapters | What you can do |
| --- | --- | --- |
| MCP tools | stdio, Streamable HTTP, legacy SSE | Connect multiple servers, browse schemas, edit fields or JSON, reuse text and pin tool images |
| Analyze | Chat Completions, Responses, Claude Messages, Gemini, Ollama | Send text, one JPEG or up to eight ordered pins. Gemini also accepts an explicit local audio or video file up to 12 MiB |
| Generate | fal Queue, Replicate Predictions, Wan on DashScope, ComfyUI, configurable JSON | Submit text or a reference image, monitor asynchronous jobs, request cancellation where available and retrieve outputs |

**Compare.** Add two analysis profiles, choose one as primary and select a second. Verify both settings and confirm both calls. The same prompt and media go to each endpoint. Each receives its own parameters. The run log keeps separate timings, text and errors. Either answer can become a video prompt. Native clip input is single-model only.

**Render.** Choose the correct endpoint for text or image conditioning. Match parameter names and types to the selected model. For ComfyUI, import a trusted API workflow, choose the positive text input and optionally a LoadImage node. See the [protocol-specific recipes](ADAPTERS.md).

![Image-conditioned video job using a local API fixture](examples/generate.png)

**Review.** The queue polls every five seconds for new jobs while this tab is visible. A refresh restores receipts and pauses automatic polling. Choose **Check now** or **Auto-check** to resume. A cancel request may reach the provider too late. Always verify its final state. Signed URLs expire. Save outputs before they do. If a remote server blocks browser downloads, open the result directly, save locally and import it.

## What stays local

- The browser keeps frames, prompts and responses in tab memory. Export notes before closing. Notes include result text, timing, connection names and frame labels, which can contain file names. They exclude images and prompts as dedicated fields. A tool may echo inputs.
- Session keys are held by the loopback service until replaced, removed or stopped. Exported session profiles omit keys and commands. Parameters, endpoints, workflow graphs and source text inside them may still be sensitive. Review before sharing.
- Only the job receipt journal survives a restart by default. Use a matching profile to resume. The journal excludes prompts, raw media, key fields and temporary output URLs. It contains profile names, endpoint paths, model IDs and provider job IDs. Keep `.local/` private. Run one service per checkout.
- The server listens on 127.0.0.1. Do not expose it via a public proxy. Local processes, configured commands and workflow nodes are inside your trust boundary. A configured tool can make external changes. Review tool parameters and untrusted results before reuse.
- Connecting, listing models and checking jobs make network requests to selected providers. Generation and analysis may incur charges. Only send media you are authorized to share.

## Verify

```sh
npm ci --ignore-scripts
npm test
npx playwright install --only-shell chromium
npm run test:browser
```

With WebKit and Firefox installed as well, set `ALL_ENGINES=1` to run both browser suites on all three engines. The checks include local servers built with the official MCP SDK, a browser-created video, parameter mapping, cancellation, duplicate submissions, an interrupted session, comparison, reload and download. Model and GPU APIs use local fixtures. Screenshots show those fixtures. Tests do not establish live provider availability or generation quality.

## Design references

[MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) informed named connections and explicit tool inspection. [ComfyUI](https://docs.comfy.org/interface/overview) informed queue visibility and returning outputs to the workspace. The [AI SDK provider registry](https://ai-sdk.dev/docs/ai-sdk-core/provider-management) informed separating a profile’s name from its protocol and model ID. The implementation and example artwork are original.
