import type { AssetRef, DecorationBackground, DecorationTheme } from "@perfectly/contracts";
import { blend, contrast, hex, luminance, readable } from "@perfectly/contracts/decoration-colors";

export const neutral = "#f8fafc";
const ink = "#101824";
const size = 64;
const points = [[0,0],[28,0],[56,0],[0,28],[0,56]];

export function edgeMeans(pixels: Uint8ClampedArray) {
  return points.map(([left,top]) => {
    const sums = [0,0,0];
    for (let y=top; y<top+8; y++) {
      for (let x=left; x<left+8; x++) {
        const start = (y*size+x)*4;
        for (let channel=0; channel<3; channel++) sums[channel]+=pixels[start+channel];
      }
    }
    return hex(sums.map(sum=>sum/64));
  });
}

export type Scene = Pick<DecorationBackground,"fill"|"colors"|"angle"|"brightness"|"saturation"|"presence"|"blur"|"mask"|"maskOpacity"|"fade"> & {
  base:string; asset?:AssetRef|null;
};

function paintImage(ctx:CanvasRenderingContext2D, image:HTMLImageElement, asset:AssetRef, width:number, height:number) {
  const w=image.naturalWidth, h=image.naturalHeight;
  const fit=asset.fit;
  const scale=fit==="original" || fit==="tile" ? 1 : fit==="contain" ? Math.min(width/w,height/h) : Math.max(width/w,height/h);
  const x=(width-w*scale)*(asset.x??50)/100+(asset.offsetX??0);
  const y=(height-h*scale)*(asset.y??50)/100+(asset.offsetY??0);
  if (fit==="tile") {
    ctx.translate(x,y);
    ctx.fillStyle=ctx.createPattern(image,"repeat")!;
    ctx.fillRect(-x,-y,width,height);
    return;
  }
  if (fit==="scale") {
    const zoom=(asset.scale??100)/100;
    ctx.translate(width/2,height/2);
    ctx.scale(zoom,zoom);
    ctx.translate(-width/2,-height/2);
  }
  ctx.drawImage(image,x,y,w*scale,h*scale);
}

export function fadeMask(fade:Scene["fade"]) {
  switch(fade) {
    case "top": return "linear-gradient(transparent, black 45%)";
    case "bottom": return "linear-gradient(black 55%, transparent)";
    case "sides": return "linear-gradient(90deg, transparent, black 25% 75%, transparent)";
    case "radial": return "radial-gradient(ellipse farthest-corner, black 40%, transparent)";
  }
}

function imageLayer(scene:Scene, image:HTMLImageElement, width:number, height:number) {
  const layer=document.createElement("canvas");
  layer.width=layer.height=size;
  const ctx=layer.getContext("2d")!;
  ctx.save();
  ctx.scale(size/width,size/height);
  paintImage(ctx,image,scene.asset!,width,height);
  ctx.restore();
  if (fadeMask(scene.fade)) {
    const sides=scene.fade==="sides";
    const mask=scene.fade==="radial" ? ctx.createRadialGradient(32,32,18,32,32,Math.SQRT2*32)
      : sides ? ctx.createLinearGradient(0,0,64,0) : ctx.createLinearGradient(0,0,0,64);
    if (scene.fade==="top" || sides) {
      mask.addColorStop(0,"transparent");mask.addColorStop(sides ? .25 : .45,"black");
    }
    if (scene.fade!=="top") {
      mask.addColorStop(sides ? .75 : scene.fade==="bottom" ? .55 : 0,"black");mask.addColorStop(1,"transparent");
    }
    ctx.globalCompositeOperation="destination-in";
    ctx.fillStyle=mask;
    ctx.fillRect(0,0,size,size);
  }
  return layer;
}

export function sampleEdges(scene:Scene,width:number,height:number,image?:HTMLImageElement|null):string[] {
  if (scene.maskOpacity===100) return points.map(()=>scene.mask);
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  const fallback=blend(scene.base,scene.mask,scene.maskOpacity/100);
  if (!ctx || !width || !height) return points.map(()=>fallback);
  ctx.save();
  ctx.scale(size/width,size/height);
  ctx.fillStyle=scene.base;
  if(scene.fill!=="solid" && scene.colors.length>1) {
    const angle=scene.angle*Math.PI/180;
    const dx=Math.sin(angle), dy=-Math.cos(angle);
    const half=(Math.abs(width*dx)+Math.abs(height*dy))/2;
    const gradient=scene.fill==="radial" ? ctx.createRadialGradient(32,32,0,32,32,32*Math.SQRT2) :
      ctx.createLinearGradient(width/2-half*dx,height/2-half*dy,width/2+half*dx,height/2+half*dy);
    scene.colors.forEach((color,i)=>gradient.addColorStop(i/(scene.colors.length-1),color));
    if(scene.fill==="radial")ctx.resetTransform();
    ctx.fillStyle=gradient;
  }
  ctx.fillRect(0,0,scene.fill==="radial"?size:width,scene.fill==="radial"?size:height);
  ctx.restore();
  if (image?.complete && image.naturalWidth && scene.asset && scene.presence>0) {
    try {
      ctx.save();
      ctx.globalAlpha=scene.presence/100;
      ctx.filter="blur("+scene.blur*size/Math.max(width,height)+"px) brightness("+scene.brightness+"%) saturate("+scene.saturation+"%)";
      ctx.drawImage(imageLayer(scene,image,width,height),0,0);
      ctx.restore();
    } catch {return sampleEdges(scene,width,height);}
  }
  ctx.fillStyle=scene.mask;
  ctx.globalAlpha=scene.maskOpacity/100;
  ctx.fillRect(0,0,size,size);
  try { return edgeMeans(ctx.getImageData(0,0,size,size).data); }
  catch { return image ? sampleEdges(scene,width,height) : points.map(()=>fallback); }
}

export function glassColors(edges:string[],theme?:Pick<DecorationTheme,"navigationTintPercent"|"primary">) {
  const ratio=theme ? (theme.navigationTintPercent??42)/100 : 0;
  const rim=Math.min(1,ratio+Math.min(.2,ratio/2));
  const surface=edges.map(color=>blend(neutral,color,ratio));
  const border=edges.map(color=>blend(neutral,color,rim));
  const accent=blend("#245da8",theme?.primary??"#245da8",ratio);
  return {surface,border,accent};
}

export type Glass = ReturnType<typeof glassColors>;
export const defaultGlass=glassColors(points.map(()=>neutral));
export function interpolateGlass(a:Glass,b:Glass,progress:number):Glass {
  return { surface:a.surface.map((v,i)=>blend(v,b.surface[i],progress)),
    border:a.border.map((v,i)=>blend(v,b.border[i],progress)),accent:blend(a.accent,b.accent,progress) };
}

// Check both arms, including the middle of each span. Black underneath gives
// the lowest possible contrast with the fixed dark navigation text.
export function glassVariables(glass:Glass) {
  const values:Record<string,string>={"--dc-nav-ink":ink};
  let corrected=false;
  const colors=glass.surface.map(color=>{
    for(let i=0;i<=100;i++) {
      const next=blend(color,neutral,i/100);
      if(contrast(ink,blend("#000000",next,.94))>=4.6) return next;
      corrected=true;
    }
    return neutral;
  });
  const spans=[[0,1],[1,2],[0,3],[3,4]];
  // A saturated red and green can have a darker midpoint than either end.
  for (const [a,b] of spans) {
    for(let step=0;step<100;step++) {
      const samples=[.125,.25,.375,.5,.625,.75,.875];
      if(samples.every(t=>contrast(ink,blend("#000000",blend(colors[a],colors[b],t),.94))>=4.56)) break;
      colors[a]=blend(colors[a],neutral,.025);
      colors[b]=blend(colors[b],neutral,.025);
      corrected=true;
    }
  }
  const samples=[...colors,...spans.flatMap(([a,b])=>[.25,.5,.75].map(t=>blend(colors[a],colors[b],t)))];
  const darkest=samples.map(c=>blend("#000000",c,.94)).sort((a,b)=>luminance(a)-luminance(b))[0];
  const accent=readable(readable(glass.accent,"#ffffff",4.6),darkest,3.1);
  const mark=blend("#ffffff",accent,.19);
  values["--dc-nav-accent"]=readable(accent,mark,4.6);
  values["--dc-nav-selected"]=blend("#ffffff",accent,.12);
  values["--dc-nav-mark"]=mark;
  values["--dc-nav-muted"]=readable("#485363",darkest,4.55);
  colors.forEach((color,i)=>{
    values["--dc-edge-"+i]=color;
    values["--dc-rim-"+i]=glass.border[i];
    values["--dc-inner-"+i]=blend(color,glass.border[i],1/3);
    values["--dc-middle-"+i]=blend(color,glass.border[i],2/3);
  });
  return {values,corrected};
}
