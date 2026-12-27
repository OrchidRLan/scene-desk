# Scene Desk

**Review a video frame, call an MCP tool and test a vision prompt in one local workspace.** Inspect exactly which arguments, pixels and text you are about to submit. A result can become a note or part of the next prompt. It never triggers another tool automatically.

![Scene Desk with three light studies and a local MCP frame calculation](examples/preview.png)

## Start locally

Use Node.js 22+ and a modern browser. No runtime packages or API keys are needed for the built-in tools.

```sh
node server.js
```

Open the printed loopback URL. Press Ctrl+C in the terminal when done.

1. Click **Connect** to start the included [stdio tool server](examples/frame-tools.js). Select **Study 02**, inspect the JSON, check the review box and call `frame_mark`. At 1,000 ms and 24 fps the note reads frame 24.
2. Open a local video, seek and **Pin frame**. The browser samples a JPEG at up to 960 pixels on its longest side. Up to 12 frames stay in memory. The small thumbnail is the selected frame even while the player moves.
3. Choose `luma_note` to review mean brightness. The default server gets a single numeric value. For `frame_mark`, set the intended frame rate manually. The browser time is an estimate, especially for variable frame rate media.
4. If a model is configured, switch to **Vision model**. Write a prompt or manually append the most recent tool result for this frame. Review it as untrusted text. Confirm to send the selected JPEG and prompt once.
5. **Export notes** saves timestamps, tool or model names, result text and elapsed time. Results may contain private information. Review before sharing. Export before opening another clip, clearing the log or closing the tab.

## Connect your own services

Copy [the sample configuration](examples/config.json) into `desk.local.json`, edit it, and start `node server.js desk.local.json` from the repository root. The sample points to a hypothetical local model. No weights or inference engine are included.

- `mcp.command` and `mcp.args` specify a trusted local program. The program starts when you press Connect. It runs with your OS permissions, **without a sandbox**. Use configurations and tools you trust. The child receives PATH and variables explicitly listed in `passEnv`. The dedicated model key is excluded. Omit `mcp` to use the included server.
- `model.url` is the full Chat Completions endpoint and `model.id` is the deployment name. Supply the optional bearer credential through the server environment variable `SCENE_MODEL_KEY`. The model and endpoint must support [image input](https://developers.openai.com/api/docs/guides/images-vision?api-mode=chat). Use HTTPS for remote services. Verify the destination before setting a key. Calls may be billed. Omit `model` to disable this path.
- Only run this desk on a trusted machine. It binds to an ephemeral port on 127.0.0.1. The browser cannot specify shell commands or model URLs. Origin and session checks protect against accidental cross-site submission. Other local processes share your trust boundary. Do not publish the local service through a proxy.
- A custom MCP tool may use the network or change external state. The editor sends the JSON you approve. There is no auto-retry. After an uncertain failure, inspect the external operation before resubmitting.

## Boundaries

The client implements a subset of [MCP lifecycle negotiation](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle), [stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) and [tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools). It supports one server, one request at a time, up to eight list pages and 128 tools, text or structured results, and a 15-second MCP request deadline. Reconnect to refresh discovery. Input schemas are shown for inspection. The server owns validation. Remote MCP transports, sampling and resources are outside this release.

Vision calls use one non-streaming chat request with a 45-second deadline. The app samples the current video locally. It does not upload the source file or send continuous video. It cannot infer timing across unselected frames. Browser codec support varies.

## Verify

```sh
node --test
npm install --no-save --ignore-scripts --no-audit --no-fund playwright@1.62.1 @modelcontextprotocol/sdk@1.32.3 zod@3.25.76
node tools/check-sdk.cjs
npx playwright install --only-shell chromium
node tools/check-browser.cjs
```

The SDK check launches a separate MCP server using the official JavaScript SDK and checks listing, valid invocation and input rejection. The browser test uses a local HTTP model fixture and generates a short silent video in memory. It checks frame capture, explicit approval, isolation of frame-specific prompts and JSON export. It does not measure model quality. Set `ALL_ENGINES=1` after installing Firefox and WebKit too for additional browser coverage.

## 中文速用

安装 Node.js 22 以上版本，在项目目录运行 `node server.js`，打开终端显示的本机地址。点击 Connect 使用自带 MCP 工具，打开本地视频、定位、固定帧，再查看并确认工具参数。使用自定义模型时先配置可信的视觉接口。模型只接收选中的单帧和确认过的提示词。运行日志会包含返回正文，换片前请保存，需要对外分享时请先审阅。
