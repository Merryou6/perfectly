import { expect, test, type Locator, type Page } from "@playwright/test";
import { clickEditor, loginEditor, openCommunityCards, tool } from "./admin-navigation";
import { contrast } from "../../src/decoration/palette";

const select = (area: Locator, name: string) => area.getByRole("combobox",{name,exact:true});
const panel = (area: Locator, title: string) => area.locator("details").filter({has:area.page().getByText(title,{exact:true})}).last();
async function upload(page: Page, name: string, mimeType: string, bytes: number[]) {
  await page.getByLabel("上传云盘文件", {exact:true}).setInputFiles({name,mimeType,buffer:Buffer.from(bytes)});
  await expect(page.getByRole("region",{name:"云盘文件"}).getByText(name,{exact:true})).toBeVisible();
}
async function drive(page:Page) {
  await page.goto("/");
  await page.getByRole("button",{name:"登录",exact:true}).click();
  await page.getByLabel("用户名",{exact:true}).fill("momo");
  await page.getByLabel("密码",{exact:true}).fill("demo12345");
  await page.locator(".auth-submit").click();
  await page.getByRole("button",{name:"社区云盘",exact:true}).click();
}

test.beforeEach(async ({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({colorScheme:"light",reducedMotion:"no-preference"});
});

test("云盘彩色、近灰、透明图取色与两种明暗模式的手动覆盖",async({page})=>{
  await drive(page);
  for (const [name,color] of [["color.png","#0090ac"],["grey.png","#7f8182"],["alpha.png","transparent"]]) {
    const bytes=await page.evaluate(async color=>{
      const canvas=document.createElement("canvas");canvas.width=canvas.height=64;
      const ctx=canvas.getContext("2d")!;
      ctx.fillStyle=color;ctx.fillRect(0,0,64,64);
      const blob=await new Promise<Blob>(resolve=>canvas.toBlob(result=>resolve(result!)));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },color);
    await upload(page,name,"image/png",bytes);
  }
  await page.goto("/");await openCommunityCards(page);await tool(page,"主题");
  const fields=page.locator(".dc-tools");const surface=page.locator(".dc-canvas .dc-surface");
  await fields.getByText("图片取色",{exact:true}).click();
  await fields.getByText("取样图片",{exact:true}).click();
  await select(fields,"素材来源").selectOption("drive");
  for(const name of ["color.png","grey.png","alpha.png"]) {
    await select(fields,"素材").selectOption({label:name});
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
  await drive(page);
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
  await page.evaluate(()=>window.perfectlyMock!.enqueue({method:"POST",path:"/files",media:{processingMs:0}}));
  await upload(page,"water.webm","video/webm",bytes);
  await page.goto("/");await openCommunityCards(page);await tool(page,"背景装饰");
  const fields=page.locator(".dc-tools"), back=page.locator(".dc-canvas .dc-back");
  const edge=()=>page.locator(".dc-preview-shell").evaluate(el=>el.style.getPropertyValue("--dc-edge-0"));
  const base=await edge();
  await fields.getByText("视频海报",{exact:true}).click();
  await select(panel(fields,"视频海报"),"素材来源").selectOption("film");
  await fields.getByText("背景图片或视频",{exact:true}).click();
  const media=panel(fields,"背景图片或视频");
  await select(media,"素材来源").selectOption("drive");
  await select(media,"素材").selectOption({label:"water.webm"});
  const video=back.locator("video");
  await expect(video).toHaveJSProperty("muted",true);
  await expect(video).toHaveJSProperty("loop",true);
  await expect(video).toHaveJSProperty("paused",false);
  await expect.poll(()=>video.evaluate(v=>(v as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
  await expect.poll(edge).not.toBe(base);
  const poster=await edge();
  await select(panel(fields,"视频海报"),"素材来源").selectOption("");
  await expect.poll(edge).toBe(base);
  await expect(video).toHaveJSProperty("paused",false);
  await select(panel(fields,"视频海报"),"素材来源").selectOption("film");
  await expect.poll(edge).toBe(poster);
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

test("首屏图片五点取色复用已解码素材，透明处、手机替换、遮罩及取样失败回退",async({page})=>{
  await drive(page);
  for(const name of ["edges.png","transparent.png"]) {
    const bytes=await page.evaluate(async name=>{
      const canvas=document.createElement("canvas");canvas.width=1200;canvas.height=756;
      const ctx=canvas.getContext("2d")!;
      if(name==="edges.png"){
        ctx.fillStyle="#165d51";ctx.fillRect(0,0,600,756);
        ctx.fillStyle="#ff9940";ctx.fillRect(600,0,600,756);
      }
      const blob=await new Promise<Blob>(resolve=>canvas.toBlob(result=>resolve(result!)));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },name);
    await upload(page,name,"image/png",bytes);
  }
  await page.goto("/");await openCommunityCards(page);await tool(page,"背景装饰");
  const fields=page.locator(".dc-tools"), shell=page.locator(".dc-preview-shell");
  const edges=()=>shell.evaluate(el=>[0,1,2,3,4].map(i=>el.style.getPropertyValue("--dc-edge-"+i)));
  const plain=await edges();
  await page.emulateMedia({colorScheme:"dark"});
  await expect.poll(edges).not.toEqual(plain);
  await page.emulateMedia({colorScheme:"light"});
  await expect.poll(edges).toEqual(plain);
  await fields.getByText("背景图片或视频",{exact:true}).click();
  const area=panel(fields,"背景图片或视频");
  await select(area,"素材来源").selectOption("drive");
  await select(area,"素材").selectOption({label:"edges.png"});
  await expect.poll(async()=>(await edges())[0]).toBe("#99b8b4");
  const split=await edges();
  expect(split[4]).toBe(split[0]); expect(split[2]).toBe("#fbd1ad");
  await select(area,"手机显示").selectOption("drive");
  await select(area,"手机素材").selectOption({label:"transparent.png"});
  const fileId=await select(area,"素材").inputValue();
  await page.evaluate(fileId=>window.perfectlyMock!.enqueue({method:"GET",path:"/files/"+fileId+"/access",failure:{status:403,message:"授权已撤销"}}),fileId);
  await clickEditor(page,"手机预览");
  await expect.poll(edges).toEqual(plain);
  await clickEditor(page,"桌面预览");
  await expect(shell.locator(".dc-back img")).toHaveCount(0);
  await expect.poll(edges).toEqual(plain);
  await clickEditor(page,"手机预览");
  await expect.poll(edges).toEqual(plain);
  await clickEditor(page,"桌面预览");
  await expect.poll(edges).toEqual(split);
  await select(fields,"背景渐隐").selectOption("top");
  expect((await edges())[0]).not.toBe(split[0]);
  await select(fields,"背景渐隐").selectOption("none");
  const range=(name:string)=>fields.getByRole("slider",{name,exact:true});
  await range("遮罩透明度").fill("100");expect(new Set(await edges()).size).toBe(1);
  await range("遮罩透明度").fill("0");
  await range("图像存在感").fill("0");expect(await edges()).toEqual(plain);
  await range("图像存在感").fill("100");await expect.poll(edges).toEqual(split);
  await page.evaluate(()=>{
    let reads=0;
    const original=CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData=function(...args:Parameters<typeof original>){
      if(this.canvas.width===64 && this.canvas.height===64)document.body.dataset.reads=String(++reads);
      return original.apply(this,args);
    };
  });
  await tool(page,"主题");
  await fields.getByLabel("主色十六进制",{exact:true}).fill("#923344");
  expect(await edges()).toEqual(split);
  await fields.getByText("阅读与材质",{exact:true}).click();
  const before=await page.locator("body").getAttribute("data-reads");
  for(const n of [0,42,100])await range("导航染色比例").fill(String(n));
  expect(await page.locator("body").getAttribute("data-reads")).toEqual(before);
  await range("导航染色比例").fill("42");
  await page.evaluate(()=>{
    CanvasRenderingContext2D.prototype.drawImage=function(){throw new DOMException("不可取样","SecurityError")};
    window.dispatchEvent(new Event("resize"));
  });
  await expect.poll(edges).toEqual(plain);
});
