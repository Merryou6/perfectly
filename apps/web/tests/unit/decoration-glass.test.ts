import { test } from "node:test";
import assert from "node:assert/strict";
import { blend, contrast } from "@perfectly/contracts/decoration-colors";
import { classicDecoration, decorationIssues } from "@perfectly/contracts/decoration-policy";
import { defaultGlass, edgeMeans, glassColors, glassVariables, interpolateGlass, neutral } from "../../src/decoration/navigation";
import { applyComposition, applyLook, insertBlock, template, templateNames } from "../../src/decoration/model";
import type { DecorationTemplate } from "@perfectly/contracts";

test("边缘取色只读五个8×8区域，包含最后一行及最后一列",()=>{
  const pixels=new Uint8ClampedArray(64*64*4);
  [[0,0],[28,0],[56,0],[0,28],[0,56]].forEach(([x,y],i)=>{
    for(let j=0;j<8;j++)for(let k=0;k<8;k++)pixels.set([i*50,2*j,2*k,255],((y+j)*64+x+k)*4);
  });
  assert.deepEqual(edgeMeans(pixels),["#000707","#320707","#640707","#960707","#c80707"]);
});

test("导航染色的两个示例、极值与深色过渡对比度",()=>{
  const edges=["#165d51","#263857","#000000","#ff0000","#00ff00"];
  const primary="#efc825";
  assert.deepEqual(glassColors(edges,{primary}).surface.slice(0,2),["#99b8b4","#a0a9b7"]);
  assert.deepEqual(glassColors(edges,{primary,navigationTintPercent:0}),defaultGlass);
  assert.ok(defaultGlass.surface.every(color=>color===neutral));
  const full=glassColors(edges,{primary,navigationTintPercent:100});
  assert.deepEqual(full.surface,edges);
  assert.ok(glassVariables(full).corrected);
  for(let i=0;i<=20;i++) {
    const {values:v}=glassVariables(interpolateGlass(defaultGlass,full,i/20));
    for(const [a,b] of [[0,1],[1,2],[0,3],[3,4]])for(let j=0;j<=20;j++) {
      const color=blend(v["--dc-edge-"+a],v["--dc-edge-"+b],j/20);
      for(const under of ["#000000","#ffffff"]) {
        const surface=blend(under,color,.94);
        assert.ok(contrast(v["--dc-nav-ink"],surface)>=4.5);
        assert.ok(contrast(v["--dc-nav-muted"],surface)>=4.5);
        assert.ok(contrast(v["--dc-nav-accent"],surface)>=3);
      }
    }
    assert.ok(contrast(v["--dc-nav-accent"],"#ffffff")>=4.5);
    assert.ok(contrast(v["--dc-nav-accent"],v["--dc-nav-mark"])>=4.5);
  }
});

test("六套模板仅编排当前页，复用同源绑定、自建组件及手机顺序",()=>{
  for(const key of Object.keys(templateNames) as DecorationTemplate[]) {
    const preset=template(key);
    assert.deepEqual(JSON.parse(JSON.stringify(preset)),preset);
    const doc=classicDecoration();
    doc.theme.navigationTintPercent=0;
    doc.pages.push({pageKey:"custom",name:"自定义",order:[],blocks:{},colors:{panel:"#ddeecc"},mobile:{order:[]}});
    insertBlock(doc.pages[1],{type:"rich-text",id:"local",props:{text:"文案"}});
    const next=applyComposition(doc,"custom",key);
    const page=next.pages[1];
    assert.deepEqual({...next,pages:doc.pages},doc);
    assert.deepEqual(next.pages[0],doc.pages[0]);
    assert.deepEqual(page.colors,doc.pages[1].colors);
    assert.equal(page.order.at(-1),"local");
    assert.equal(page.order.length,template(key).pages[0].order.length+1);
    const feed=Object.values(page.blocks).find(b=>b.type==="post-list")!;
    feed.props={sectionId:12,query:"自定义"};
    assert.deepEqual(applyComposition(next,"custom",key),next);
    assert.deepEqual(decorationIssues(next),[]);
    assert.equal(applyLook(next,key).theme.navigationTintPercent,0);
  }
});
