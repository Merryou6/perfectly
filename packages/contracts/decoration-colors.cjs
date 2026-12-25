function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
function hex(values) {
  return "#" + values.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}
function blend(base, color, amount) {
  const next = rgb(color);
  return hex(rgb(base).map((v, i) => v + (next[i] - v) * amount));
}
function luminance(color) {
  const [r, g, b] = rgb(color).map((c) => c / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const x = luminance(a) + 0.05;
  const y = luminance(b) + 0.05;
  return Math.max(x / y, y / x);
}
function readable(color, background, minimum = 4.5) {
  if (contrast(color, background) >= minimum) return color;
  const target = luminance(background) > 0.179 ? "#000000" : "#ffffff";
  let low = 0, high = 1;
  for (let i = 0; i < 10; i++) {
    const mid = (low + high) / 2;
    if (contrast(blend(color, target, mid), background) >= minimum) high = mid;
    else low = mid;
  }
  return blend(color, target, high);
}

function themeColors(theme, systemDark) {
  const dark = theme.mode === "SYSTEM" ? systemDark : theme.mode === "DARK";
  const overrides = dark ? theme.dark : theme.light;
  const base = dark ? "#16181b" : "#ffffff";
  const adjust = (color) => (contrast(color,"#ffffff") > 4.5) === dark ? color : blend(base,color,0.1);
  const panel = overrides.surface ?? adjust(theme.panel);
  const background = blend(adjust(theme.background), theme.secondary, theme.tint / 500);
  const accent = readable(blend(theme.primary, theme.text, Math.max(0, 100 - theme.intensity) / 400), panel, 3);
  const ink = readable(theme.text,panel);
  const selected = overrides.selected ?? blend(panel, accent, 0.13);
  const automatic = {
    heading: ink, text: ink, muted: readable(blend(ink, panel, 0.4),panel), link: readable(accent,panel), surface: panel,
    raised: blend(panel,base,0.35), divider: blend(panel,ink,0.15), border: blend(panel,ink,0.32), hover: blend(panel,accent,0.06),
    pressed: blend(panel,accent,0.19), focus: readable(accent,panel,3), selected, selectedText: readable(accent,selected),
    buttonText: readable("#ffffff",accent), pinned: theme.secondary, featured: theme.secondary, author: accent, admin: theme.secondary,
    tag: readable(theme.secondary,panel),
  };
  const tokens = { ...automatic, ...overrides };
  const problems = [];
  function guard(token, bg, min = 4.5) {
    const from = tokens[token];
    if (contrast(from,bg) >= min) return;
    const to = readable(from,bg,min);
    if (overrides[token]) problems.push({token,from,to,ratio:contrast(from,bg)});
    tokens[token] = to;
  }
  guard("buttonText",accent); guard("selectedText",selected); guard("focus", panel,3);
  for (const field of ["text","heading","muted","link","tag","author","admin","pinned","featured"]) guard(field,panel);
  return { dark, tokens, accent, background, problems };
}

function contrastIssues(theme,pages=[]){
  const pageProblems=pages.flatMap((page,index)=>page.colors ? contrastIssues({...theme,...page.colors}).map(issue=>({...issue,pageKey:page.pageKey,path:`document.pages.${index}.colors`})) : []);
  return pageProblems.concat([false,true].flatMap(systemDark=>{
    if(theme.mode!=='SYSTEM'&&systemDark!==(theme.mode==='DARK'))return [];
    const {dark,problems}=themeColors(theme,systemDark);
    return problems.map(({token,ratio,to})=>({code:'CONTRAST',path:'document.theme.'+(dark?'dark':'light')+'.'+token,
      message:'文字或控件对比度为'+ratio.toFixed(2)+'，建议改为'+to}));
  }));
}
module.exports={themeColors,contrastIssues,readable,contrast,blend,hex,rgb,luminance};
