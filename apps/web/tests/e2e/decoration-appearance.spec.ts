import { expect, test, type Locator } from "@playwright/test";
import { clickEditor, loginEditor, tool } from "./admin-navigation";
import { contrast } from "../../src/decoration/palette";
import { mockDecorationFileId } from "../../src/mocks/decoration-file-id";

const select = (area: Locator, name: string) => area.getByRole("combobox",{name,exact:true});
const panel = (area: Locator, title: string) => area.locator("details").filter({has:area.page().getByText(title,{exact:true})}).last();
async function upload(area: Locator, label: string, name: string, mimeType: string, bytes: number[]) {
  await area.getByLabel(label,{exact:true}).setInputFiles({name,mimeType,buffer:Buffer.from(bytes)});
  await expect(area.getByText("已选用："+name,{exact:true})).toBeVisible();
}

test.beforeEach(async ({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({colorScheme:"light",reducedMotion:"no-preference"});
});

for (const width of [375, 768, 1440]) {
  test(`主题分组独立折叠 ${width}px`, async ({page})=>{
    await page.setViewportSize({width,height:900});
    await loginEditor(page);
    await tool(page,"主题");
    const fields=page.locator(".dc-tools");
    const basic=panel(fields,"基础配色");
    const sampling=panel(fields,"图片取色");
    const extract=sampling.getByRole("button",{name:"提取配色",exact:true});
    const primary=basic.getByRole("textbox",{name:"主色十六进制",exact:true});

    await expect(select(basic,"明暗策略")).toBeVisible();
    await primary.fill("#0d644d");
    await expect(sampling).toHaveJSProperty("open",false);
    await expect(extract).toBeHidden();

    const basicTitle=basic.locator("summary");
    await basicTitle.press("Enter");
    await expect(basic).toHaveJSProperty("open",false);
    await expect(primary).toBeHidden();
    await expect(basicTitle).toBeFocused();

    await sampling.locator("summary").first().click();
    await expect(extract).toBeVisible();
    const sample=panel(sampling,"取样图片");
    await sample.locator("summary").click();
    await expect(select(sample,"素材来源")).toBeVisible();
    await sampling.locator("summary").first().click();
    await expect(sampling).toHaveJSProperty("open",false);
    await expect(extract).toBeHidden();
    await expect(select(sample,"素材来源")).toBeHidden();

    await basicTitle.click();
    await expect(primary).toBeVisible();
    await expect(primary).toHaveValue("#0d644d");
  });
}

test("直接上传彩色、近灰、透明图取色与两种明暗模式的手动覆盖",async({page})=>{
  await loginEditor(page);await tool(page,"主题");
  const fields=page.locator(".dc-tools");const surface=page.locator(".dc-canvas .dc-surface");
  await fields.getByText("图片取色",{exact:true}).click();
  await fields.getByText("取样图片",{exact:true}).click();
  const sampling=panel(fields,"取样图片");
  await expect(sampling.getByLabel("上传图片",{exact:true})).toHaveCount(0);
  await select(sampling,"素材来源").selectOption("custom");
  for (const [name,color] of [["color.png","#0090ac"],["grey.png","#7f8182"],["alpha.png","transparent"]]) {
    const bytes=await page.evaluate(async color=>{
      const canvas=document.createElement("canvas");canvas.width=canvas.height=64;
      const ctx=canvas.getContext("2d")!;
      ctx.fillStyle=color;ctx.fillRect(0,0,64,64);
      const blob=await new Promise<Blob>(resolve=>canvas.toBlob(result=>resolve(result!)));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },color);
    await upload(sampling,"上传图片",name,"image/png",bytes);
    await fields.getByText("提取配色",{exact:true}).click();
    const palettes=fields.locator(".dc-swatch");
    await expect(palettes).toHaveCount(2);
    await palettes.first().click();
    await expect(fields.getByLabel("主色十六进制")).toHaveValue(name==="color.png"?"#0090ac":"#245da8");
  }
  await fields.getByText("高级配色",{exact:true}).click();
  await fields.getByLabel("链接 · 自动十六进制",{exact:true}).fill("#223344");
  await fields.getByLabel("主色十六进制").fill("#0d644d");
  await expect(fields.getByLabel("链接 · 手动十六进制")).toHaveValue("#223344");
  await fields.getByLabel("链接 · 手动十六进制").locator("..").getByText("还原").click();
  await expect(fields.getByLabel("链接 · 自动十六进制")).toBeVisible();
  for(const scheme of ["dark","light"] as const){
    await page.emulateMedia({colorScheme:scheme});
    await expect(surface).toHaveCSS("color-scheme",scheme);
    const values=await surface.evaluate(node=>["--dc-text","--dc-surface","--dc-link","--dc-focus","--dc-buttonText","--accent"].map(name=>getComputedStyle(node).getPropertyValue(name).trim()));
    const [text,bg,link,focus,button,accent]=values;
    expect(contrast(text,bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(link,bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(focus,bg)).toBeGreaterThanOrEqual(3);
    expect(contrast(button,accent)).toBeGreaterThanOrEqual(4.5);
  }
  await select(fields,"明暗策略").selectOption("DARK");await expect(surface).toHaveCSS("color-scheme","dark");
  await page.emulateMedia({colorScheme:"dark"});
  await select(fields,"明暗策略").selectOption("LIGHT");await expect(surface).toHaveCSS("color-scheme","light");
});

test("渐变、裁剪、图层、视差和减少动效均不阻挡画布选择",async({page})=>{
  await loginEditor(page);await tool(page,"背景装饰");
  const fields=page.locator(".dc-tools"), surface=page.locator(".dc-canvas .dc-surface");
  for(const choice of ["linear","radial","solid"]) {
    await select(fields,"底色").selectOption(choice);
    await expect(surface).toHaveCSS("background-image",choice==="solid"?"none":new RegExp(choice+"-gradient"));
  }
  await fields.getByText("背景图片或视频",{exact:true}).click();
  const media=panel(fields,"背景图片或视频");
  await select(media,"素材来源").selectOption("map");
  await select(media,"裁剪").selectOption("tile");
  await expect(surface.locator(".dc-back .dc-picture")).toHaveCSS("background-image",/data:image/);
  await select(media,"裁剪").selectOption("contain");
  await expect(surface.locator(".dc-back img")).toHaveCSS("object-fit","contain");
  await select(media,"手机显示").selectOption("hide");
  await clickEditor(page,"手机预览");await expect(surface.locator(".dc-back .dc-picture")).toHaveCount(0);
  await clickEditor(page,"桌面预览");await expect(surface.locator(".dc-back img")).toBeVisible();
  await select(fields,"滚动方式").selectOption("parallax");
  await expect(surface.locator(".dc-scroll-parallax .dc-back")).toHaveCSS("animation-name","dc-parallax");
  await fields.getByText("装饰图层",{exact:true}).click();
  for(const name of ["左侧立绘","右侧立绘","纹理","边角图片","悬浮图片","封面装饰"]){
    await fields.getByText(name,{exact:true}).click();
    await select(panel(fields,name),"素材来源").selectOption("sakura");
  }
  await expect(surface.locator(".dc-layer")).toHaveCount(6);
  await expect(surface.locator(".dc-scene")).toHaveCSS("pointer-events","none");
  for (const motion of ["snow","sakura","particles","gradient"]) {
    await select(fields,"背景动效").selectOption(motion);
    await expect(surface.locator(motion==="gradient"?".dc-wash":"canvas")).toBeVisible();
  }
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect(surface.locator("canvas,.dc-wash,.dc-scroll-parallax")).toHaveCount(0);
  await surface.locator(".dc-editable").first().press("Enter");
  await expect(page.locator(".dc-props h3").first()).toHaveText("社区封面");
  await clickEditor(page,"发布");await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Escape");await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("静音视频循环，减少动效或播放受限时显示海报，发布仅保留资源标识",async({page})=>{
  await loginEditor(page);
  const bytes=await page.evaluate(async()=>{
    const canvas=document.createElement("canvas");canvas.width=160;canvas.height=90;
    const ctx=canvas.getContext("2d")!,stream=canvas.captureStream(20);
    const recorder=new MediaRecorder(stream,{mimeType:"video/webm;codecs=vp8"});
    const chunks:Blob[]=[];
    recorder.ondataavailable=e=>chunks.push(e.data);
    const ended=new Promise<void>(resolve=>recorder.onstop=()=>resolve());
    recorder.start();
    for(let i=0;i<10;i++){
      ctx.fillStyle=i%2?"#134d48":"#2c626a";ctx.fillRect(0,0,160,90);
      await new Promise(resolve=>setTimeout(resolve,70));
    }
    recorder.stop();await ended;stream.getTracks().forEach(track=>track.stop());
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
  });
  await page.evaluate(()=>window.perfectlyMock!.enqueue({method:"POST",path:"/communities/1/decoration/assets",media:{processingMs:0}}));
  await tool(page,"背景装饰");
  const fields=page.locator(".dc-tools"), back=page.locator(".dc-canvas .dc-back");
  await fields.getByText("视频海报",{exact:true}).click();
  await select(panel(fields,"视频海报"),"素材来源").selectOption("film");
  await fields.getByText("背景图片或视频",{exact:true}).click();
  const media=panel(fields,"背景图片或视频");
  await select(media,"素材来源").selectOption("custom");
  await upload(media,"上传图片或视频","water.webm","video/webm",bytes);
  const video=back.locator("video");
  await expect(video).toHaveJSProperty("muted",true);
  await expect(video).toHaveJSProperty("loop",true);
  await expect(video).toHaveJSProperty("paused",false);
  await expect.poll(()=>video.evaluate(v=>(v as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
  await expect(back.locator(".dc-video-poster")).toHaveAttribute("src",/^data:image/);
  await select(panel(fields,"视频海报"),"素材来源").selectOption("");
  await expect(back.locator(".dc-video-poster")).toHaveCount(0);
  await expect(video).toHaveJSProperty("paused",false);
  await select(panel(fields,"视频海报"),"素材来源").selectOption("film");
  await expect(back.locator(".dc-video-poster")).toBeVisible();
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect(video).toHaveCount(0);await expect(back.locator("img")).toHaveAttribute("src",/^data:image/);
  await page.evaluate(()=>{HTMLMediaElement.prototype.play=()=>Promise.reject(new DOMException("blocked","NotAllowedError"));});
  await page.emulateMedia({reducedMotion:"no-preference"});
  await expect(back.locator("img")).toHaveJSProperty("naturalWidth",960);
  await clickEditor(page,"发布");await clickEditor(page,"确认发布");
  await expect(page.locator(".dc-bar")).toContainText("线上版本 1");
  const snapshot=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("perfectly_mock_data_v1")!).decorations[1].state.current.document);
  expect(snapshot.background.media.kind).toBe("VIDEO");
  expect(JSON.stringify(snapshot)).not.toContain("blob:");
  await clickEditor(page,"退出装修");await page.getByRole("button",{name:"返回社区",exact:true}).click();
  await expect(page.locator(".dc-back img")).toHaveJSProperty("naturalWidth",960);
  await expect(page.locator(".dc-back video")).toHaveCount(0);
});

test("背景图片替换、授权失效、渐隐和遮罩独立于导航染色",async({page})=>{
  await loginEditor(page);
  const images:Record<string,number[]>={};
  for(const name of ["edges.png","transparent.png"]) {
    images[name]=await page.evaluate(async name=>{
      const canvas=document.createElement("canvas");canvas.width=1200;canvas.height=756;
      const ctx=canvas.getContext("2d")!;
      if(name==="edges.png"){
        ctx.fillStyle="#165d51";ctx.fillRect(0,0,600,756);
        ctx.fillStyle="#ff9940";ctx.fillRect(600,0,600,756);
      }
      const blob=await new Promise<Blob>(resolve=>canvas.toBlob(result=>resolve(result!)));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },name);
  }
  await tool(page,"背景装饰");
  const fields=page.locator(".dc-tools"), shell=page.locator(".dc-preview-shell");
  const navigationColor=()=>shell.evaluate(el=>el.style.getPropertyValue("--dc-nav-surface"));
  const plain=await navigationColor();
  await page.emulateMedia({colorScheme:"dark"});
  await expect(shell.locator(".dc-surface")).toHaveCSS("color-scheme","dark");
  expect(await navigationColor()).toBe(plain);
  await page.emulateMedia({colorScheme:"light"});
  await fields.getByText("背景图片或视频",{exact:true}).click();
  const area=panel(fields,"背景图片或视频");
  await select(area,"素材来源").selectOption("custom");
  await upload(area,"上传图片或视频","edges.png","image/png",images["edges.png"]);
  const background=shell.locator(".dc-back");
  const image=background.locator("img");
  await expect(image).toHaveJSProperty("naturalWidth",1200);
  const desktop=await image.getAttribute("src");
  expect(await navigationColor()).toBe(plain);
  await select(area,"手机显示").selectOption("custom");
  await upload(area,"上传手机图片或视频","transparent.png","image/png",images["transparent.png"]);
  const fileId=mockDecorationFileId(await page.evaluate(()=>{
    const files=JSON.parse(sessionStorage.getItem("perfectly_mock_data_v1")!).files as Record<string,{summary:{name:string}}>;
    return Object.entries(files).find(([,file])=>file.summary.name==="edges.png")![0];
  }));
  await page.evaluate(fileId=>window.perfectlyMock!.enqueue({method:"GET",path:"/files/"+fileId+"/access",failure:{status:403,message:"授权已撤销"}}),fileId);
  await clickEditor(page,"手机预览");
  await expect(image).toHaveJSProperty("naturalWidth",1200);
  await expect(image).not.toHaveAttribute("src",desktop!);
  await clickEditor(page,"桌面预览");
  await expect(image).toHaveCount(0);
  expect(await navigationColor()).toBe(plain);
  await clickEditor(page,"手机预览");
  await expect(image).toHaveJSProperty("naturalWidth",1200);
  await clickEditor(page,"桌面预览");
  await expect(image).toHaveJSProperty("naturalWidth",1200);
  await select(fields,"背景渐隐").selectOption("top");
  await expect(background).toHaveCSS("mask-image",/linear-gradient/);
  await select(fields,"背景渐隐").selectOption("none");
  const range=(name:string)=>fields.getByRole("slider",{name,exact:true});
  await range("遮罩透明度").fill("100");await expect(shell.locator(".dc-mask")).toHaveCSS("opacity","1");
  await range("遮罩透明度").fill("0");
  await range("图像存在感").fill("0");await expect(background).toHaveCSS("opacity","0");
  await range("图像存在感").fill("100");await expect(background).toHaveCSS("opacity","1");
  expect(await navigationColor()).toBe(plain);
  await tool(page,"主题");
  await fields.getByLabel("主色十六进制",{exact:true}).fill("#923344");
  await fields.getByText("阅读与材质",{exact:true}).click();
  await range("导航染色比例").fill("100");
  expect(await navigationColor()).toBe("#923344");
  await expect(image).toHaveJSProperty("naturalWidth",1200);
});
