// Test-only OpenAI-compatible protocol fixture. Listens on loopback and never calls an external model.
import { createServer } from "node:http";

const port = Number(process.env.PERFECTLY_FIXTURE_PORT ?? 13430);
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes") throw new Error("Enable only for a disposable local deployment.");
createServer(async (request, response) => {
  response.setHeader("Content-Type", "application/json");
  const send = (value, code = 200) => { response.writeHead(code); response.end(JSON.stringify(value)); };
  try {
    if (request.method !== "POST") return send({ error: "fixture expects POST" }, 405);
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) return send({ error: "fixture request is too large" }, 413);
      chunks.push(chunk);
    }
    if (request.url === "/v1/audio/transcriptions") {
      if (!request.headers["content-type"]?.startsWith("multipart/form-data") || !Buffer.concat(chunks).includes(Buffer.from("fixture-transcription"))) return send({ error: "bad transcription request" }, 400);
      return send({ text: "本机联调的测试转写" });
    }
    if (request.url !== "/v1/chat/completions") return send({ error: "wrong fixture path" }, 404);
    const { model, messages } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const content = messages[1]?.content;
    const input = JSON.parse(typeof content === "string" ? content : content[0].text);
    let result;
    if (model === "fixture-moderation") {
      if (input.body?.includes("fixture-unavailable")) return send({ error: "test failure" }, 503);
      if (input.body?.includes("fixture-invalid")) return send({ choices: [{ message: { content: "invalid-json" } }] });
      result = { riskLevel: input.body?.includes("fixture-high-risk") ? "HIGH" : input.body?.includes("fixture-medium-risk") ? "MEDIUM" : "LOW", labels: ["fixture"],
        recommendation: "REVIEW", rationale: "本机协议夹具测试" };
    } else if (model === "fixture-hooks") {
      if (input.request === "fixture-unavailable") return send({ error: "test failure" }, 503);
      if (input.request === "fixture-invalid") result = { summary: "语法错误", unsupported: [], script: "if (*)" };
      else if (input.event?.event === "AFTER_POST_VIEW") result = { summary: "阅读奖励", unsupported: [], script: "user.fields.coins += 5" };
      else result = { summary: "联调回调草稿", unsupported: [], script: 'community.publishAnnouncement("夹具生成的公告（未发布）")' };
    } else if (model === 'fixture-cards' && input.purpose === 'community-decoration') {
      const {document,scope,prompt,pageKey,blockId}=input;
      const page=document.pages.find(p=>p.pageKey===pageKey)??document.pages[0];
      if(prompt.includes('fixture-timeout'))await new Promise(resolve=>setTimeout(resolve,9000));
      result={document,unsupported:[]};
      if(prompt.includes('fixture-invalid'))document.platform={width:999};
      else if(prompt.includes('平台'))result.unsupported.push('平台导航尺寸不能修改');
      else if(scope==='order')page.order.reverse();
      else if(scope==='block')page.blocks[blockId].title='城市路线';
      else if(scope==='theme')document.theme.primary='#156045';
      else {document.template='city';document.theme.primary='#156045';page.name='城市路线';page.blocks.cover={id:'cover',type:'cover',props:{asset:{builtin:'map'}}};if(!page.order.includes('cover')){page.order.unshift('cover');page.mobile?.order?.unshift('cover')}}
    } else if (model === "fixture-cards" && input.purpose === "card-action") {
      result = { action: "refresh", summary: "仅刷新所绑定数据", unsupported: [] };
    } else if (model === "fixture-cards") {
      result = { summary: "联调卡片草稿", unsupported: [], schema: { version: 1, theme: { accent: "forest" },
        cards: [{ id: "fixture-hero", type: "hero", title: "联调生成卡片", body: "仅用于隔离测试" }] } };
    } else return send({ error: "unexpected model " + model }, 400);
    return send({ model, model_version: model + "-v1", choices: [{ message: { content: JSON.stringify(result) } }] });
  } catch (error) { return send({ error: String(error) }, 400); }
}).listen(port, "127.0.0.1", () => console.log("Perfectly model protocol fixture listening on " + port));
