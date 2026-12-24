import { test } from "node:test";
import assert from "node:assert/strict";
import { blend, contrast } from "@perfectly/contracts/decoration-colors";
import { classicDecoration, decorationIssues } from "@perfectly/contracts/decoration-policy";
import { navigationColors } from "../../src/decoration/navigation";
import { applyComposition, applyLook, insertBlock, template, templateNames } from "../../src/decoration/model";
import type { DecorationTemplate } from "@perfectly/contracts";

test("两栏按主色染色，0%为平台底色，100%保持主题主色",()=>{
  for(const primary of ["#000000","#263857","#777777","#ff0000","#efc825","#ffffff"]) {
    assert.deepEqual(navigationColors({primary,navigationTintPercent:0}),navigationColors());
    assert.equal(navigationColors({primary})["--dc-nav-surface"],blend("#f8fafc",primary,.42));
    assert.equal(navigationColors({primary,navigationTintPercent:100})["--dc-nav-surface"],primary);
    for(let navigationTintPercent=0;navigationTintPercent<=100;navigationTintPercent++) {
      const v=navigationColors({primary,navigationTintPercent});
      const surface=v["--dc-nav-surface"];
      assert.ok(contrast(v["--dc-nav-ink"],surface)>=4.5);
      assert.ok(contrast(v["--dc-nav-muted"],surface)>=4.5);
      assert.ok(contrast(v["--dc-nav-accent"],surface)>=4.5);
      assert.ok(contrast(v["--dc-nav-on-accent"],v["--dc-nav-accent"])>=4.5);
      assert.ok(contrast(v["--dc-nav-ink"],v["--dc-nav-fill"])>=4.5);
    }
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
