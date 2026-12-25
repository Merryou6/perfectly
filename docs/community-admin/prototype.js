const $=s=>document.querySelector(s), dialog=$('dialog'),work=$('#work'), phone=matchMedia('(max-width:739px)')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icon=n=>`<svg aria-hidden="true"><use href="#i${n}"/></svg>`
const groups=[['日常管理',['内容审核','Inbox'],['加入申请','UserRoundPlus'],['成员管理','Users']],['社区设置',['社区资料','Settings2'],['分区与发帖规则','Layers3'],['频道与云盘','MessagesSquare'],['社区主题','Palette'],['页面与卡片','PanelsTopLeft'],['成员资料卡','Contact'],['排行榜','Trophy']],['内容安全',['审核策略','ShieldCheck'],['词库与拦截','BookOpen'],['事件回调','Zap']],['数据与记录',['社区统计','ChartNoAxesCombined'],['操作记录','History']]]
const items=groups.flatMap(g=>g.slice(1)),goto=(id,label)=>`<button onclick="show(${id})">${label||items[id][0]}</button>`
const posts=[
 ['帖子','末班电车经过海边的十分钟','阿岚','暗房','18:42','沿着旧码头走到堤岸，刚好碰到最后一班电车。把那天拍的几张底片拼成了这张插画，右下角的白帆是后来加上去的。'],
 ['评论','求一下这卷的冲洗参数，想自己试试','小川','器材','18:15','求一下这卷的冲洗参数，想自己试试。可以分享一下显影时间和温度吗？'],
 ['文件','周末外拍路线.pdf','花卷','社区云盘','17:58','云盘共享文件 · PDF · 1.2 MB'],
 ['帖子','第一次自己冲洗彩色负片','南山','暗房','17:35','温度一直没控制好，第二卷有点偏青。大家一般怎么给药水保温？'],
 ['频道消息','周六集合时间改到早上八点','小川','外拍交流','16:20','周六集合时间改到早上八点，大家在东门等。'],
 ['评论','这张是用什么镜头拍的？','程一','器材','15:36','这张是用什么镜头拍的？'],
 ['帖子','第一次尝试400度黑白卷','林晚','器材','12:56','颗粒比预想的明显，但在阴天反而很合适。准备周末再去试一卷。']
].map(([type,title,author,section,time,body],i)=>({type,title,author,section,time,body,id:52-i,status:i===6?'已发布':'待审核',reason:'',history:[]}))
let requests=['小白','海棠'], members=['林晚','Momo','小川'],restricted=new Set(),log=[],page=0,current=52,detail=false,offset=0,timer
let status='待审核',kind='全部类型',author='',section='',community='胶片与光',description='关于拍摄、冲洗、构图和一台旧相机的日常。',join=true,only=false
const nav=()=>groups.map(([name,...list])=>`<small>${name}</small>`+list.map(it=>{let i=items.indexOf(it),count=i===0?posts.filter(x=>x.status==='待审核').length:i===1?requests.length:0;return `<button ${i===page?'aria-current="page"':''} onclick="show(${i})">${icon(it[1])}${it[0]}${count?`<b>${count}</b>`:''}</button>`}).join('')).join('')
function toast(s){clearTimeout(timer);$('#tip').textContent=s;timer=setTimeout(()=>$('#tip').textContent='',2200)}
function modal(title,html,wide=false){dialog.className=wide?'wide':'';dialog.innerHTML=`<div class="line"><h2>${esc(title)}</h2><button aria-label="关闭" class="flat push" onclick="dialog.close()">${icon('X')}</button></div>${html}`;dialog.showModal();dialog.scrollTop=0}
$('#menu').onclick=()=>modal('社区管理',`<button onclick="dialog.close();home()">${icon('ArrowLeft')}返回社区</button><nav>${nav()}</nav>`)
$('#reset').onclick=()=>modal('重置示例？','<p>清除本次原型操作，恢复初始队列。</p><button class="primary push" onclick="location.reload()">重置示例</button>')
function options(values,chosen){return values.map(v=>`<option ${v===chosen?'selected':''}>${esc(v)}</option>`).join('')}
function home(){modal('社区首页 · 示例',`<h2>${esc(community)}</h2><small>${esc(description)}</small>${row('社区管理','审核内容、处理申请与管理成员',goto(0,'进入管理'))}${row('编辑社区页面','调整首页、公告和卡片',goto(7,'编辑页面'))}${posts.filter(p=>p.type==='帖子'&&p.status==='已发布').map(p=>row(p.title,p.author+' · '+p.section)).join('')}`)}
function show(i){if(dialog.open)dialog.close();page=i;detail=false;render();if(phone.matches)$('#menu').focus()}
function render(){ $('#page').textContent=items[page][0];$('#scope').textContent=community;$('aside nav').innerHTML=nav();if(!page)return queue();work.innerHTML=`<div class="scroll"><section class="paper"><h1>${items[page][0]}</h1>${other()}</section></div>`;if(page===6)preview() }
function queue(){
 const rows=posts.filter(x=>(status==='全部状态'||status===x.status)&&(kind==='全部类型'||kind===x.type)&&x.author.includes(author)&&(!section||section===x.section))
 const active=rows.find(x=>x.id===current)||rows[0];current=active?.id;if(!active)detail=false
 const filtered=author||section||kind!=='全部类型', empty=filtered?'没有匹配的内容':status==='待审核'?'待审内容已处理完':'这个状态下还没有内容'
 work.innerHTML=`<div class="split ${detail?'show':''}"><section class="queue"><div class="tools"><div class="line"><h1>内容审核 <span> ${rows.length} 条</span></h1><button class="flat push" onclick="show(10)" title="审核策略">${icon('ShieldCheck')}策略</button></div>
 <div class="line"><select aria-label="内容状态" onchange="status=this.value;offset=0;queue()">${options(['待审核','全部状态','已发布','已隐藏','已删除'],status)}</select><select aria-label="内容类型" onchange="kind=this.value;offset=0;queue()">${options(['全部类型','帖子','评论','文件','频道消息'],kind)}</select><button onclick="filters()">${icon('ListFilter')}筛选${(+!!author)+(+!!section)||''}</button></div></div>
 <div class="scroll" id="rows" onscroll="offset=this.scrollTop">${rows.map(x=>`<button id="r${x.id}" class="entry ${active===x&&!phone.matches?'active':''}" aria-pressed="${active===x&&!phone.matches}" onclick="pick(${x.id})"><small>${icon(({帖子:'FileText',评论:'MessageCircle',文件:'Files',频道消息:'MessagesSquare'})[x.type])}${x.type} · ${x.section}<span class="push">${x.time}</span></small><strong>${x.title}</strong><small>${x.author}${x.status==='待审核'?'':' · '+x.status} <span class="push">#${x.id}</span></small></button>`).join('')||`<div class="empty">${icon('CircleCheck')}<h3>${empty}</h3><button onclick="clearFilters('${filtered?status:'全部状态'}')">${filtered?'清除筛选':'查看全部内容'}</button>${requests.length?goto(1,'查看加入申请（'+requests.length+'）'):''}</div>`}</div><footer>${esc(community)} · ${esc(status)}${author?' · '+esc(author):''}${section?' · '+section:''}</footer></section>
 <section class="reading">${active?article(active):`<div class="empty"><h2>${esc(community)}</h2><p>${filtered?'可以取消作者、分区和类型限制，重新查看列表。':'可切换状态查看历史记录，或检查当前审核策略。'}</p></div>`}</section></div>`
 if(!detail||!phone.matches)$('#rows').scrollTop=offset
}
function pick(id){current=id;detail=true;queue();$(phone.matches?'.back':'#r'+id).focus({preventScroll:true})}
function back(){detail=false;queue();$('#r'+current)?.focus({preventScroll:true})}
phone.onchange=()=>{if(!page){detail=false;queue()}};document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog.open&&detail&&phone.matches)back()})
function clearFilters(s){kind='全部类型';status=s;author=section='';offset=0;queue()}
function filters(){modal('筛选内容',`<form onsubmit="event.preventDefault();author=this.who.value.trim();section=this.zone.value;offset=0;dialog.close();queue()"><label>作者<input name="who" placeholder="输入昵称" value="${esc(author)}"></label><label>分区<select name="zone"><option value="">全部分区</option>${options(['器材','暗房'],section)}</select></label><div class="line"><button type="button" onclick="dialog.close();clearFilters(status)">清除筛选</button><button class="primary push">应用筛选</button></div></form>`)}
function enlarge(){modal('沿岸电车 · 插画附件','<img src="bay.svg" alt="沿岸电车">',true)}
function article(x){let first=x.id===52,pass=x.status==='待审核'||x.status==='已隐藏',hide=x.status==='待审核'||x.status==='已发布';return `<div class="scroll"><article class="article"><button class="back flat" onclick="back()">${icon('ChevronLeft')}返回列表</button><div class="line"><span class="status ${x.status!=='待审核'?'done':''}">${x.status}</span><small>${x.type} #${x.id}</small><small class="push">${x.section}</small></div><h2>${x.type==='评论'||x.type==='频道消息'?x.type+'详情':x.title}</h2>
 <div class="line"><i>${x.author[0]}</i><b>${x.author}</b><small>今天 ${x.time}</small></div><p>${x.body}</p>${first?`<button class="art" aria-label="放大附件" onclick="enlarge()"><img src="bay.svg" alt="沿岸电车插画">${icon('Maximize2')}</button>`:''}
 ${first?`<div class="info"><div class="line">${icon('ShieldCheck')}<strong>模型建议转人工</strong><b>中风险</b></div><small>图片右下方有疑似联系方式的图形，请核对原图。</small></div><details><summary>模型调用记录</summary><small>示例模型 v1 · 今天 18:42 · 680 ms · 调用成功<br>标签为疑似引流，按中风险策略转人工。</small></details>`:'<div class="info">暂无模型调用记录</div>'}
 <details><summary>处置记录（${x.history.length}）</summary>${x.history.map(h=>`<small>${esc(h)}</small>`).join('')||'<small>尚无人工处置。</small>'}</details></article></div>
 ${x.status==='已删除'?'':`<div class="decision"><div><label>处置原因<input id="why" required maxlength="255" placeholder="填写判断依据，提交后写入记录" value="${esc(x.reason)}" oninput="posts.find(x=>x.id===current).reason=this.value;this.setCustomValidity('')"></label><div class="line"><button class="flat" aria-label="更多处置" onclick="more()">${icon('Ellipsis')}更多</button><span class="push"></span>${hide?`<button onclick="decide('隐藏')">${icon('EyeOff')}隐藏</button>`:''}${pass?`<button class="primary ts-button" onclick="decide('通过')">${icon('Check')}${x.status==='已隐藏'?'恢复公开':'通过'}</button>`:''}</div></div></div>`}`}
function more(){modal('更多处置',`<p>${esc(posts.find(x=>x.id===current).title)}</p><button class="danger" onclick="dialog.close();decide('删除')">${icon('Trash2')}删除内容</button>`)}
function decide(action){let x=posts.find(x=>x.id===current);if(!x.reason.trim()){let input=$('#why');input.setCustomValidity('请先填写处置原因');input.reportValidity();return}
 if(action==='通过'&&x.status==='待审核')return applyDecision(action)
 modal((action==='通过'?'恢复公开':action)+x.type+'？',`<p>${esc(community)} · ${x.title}</p><p>${action==='删除'?'删除后无法在这里恢复。':action==='隐藏'?'普通用户将无法查看这条内容。':'普通用户将重新看到这条内容。'}</p><button class="primary push ${action!=='通过'?'danger':''}" onclick="applyDecision('${action}')">确认${action==='通过'?'恢复公开':action}</button>`)}
function applyDecision(action){dialog.close();let x=posts.find(x=>x.id===current);const next=$('#r'+current)?.nextElementSibling||$('#r'+current)?.previousElementSibling;if(status!=='全部状态'&&next)current=Number(next.id.slice(1));x.status=({通过:'已发布',隐藏:'已隐藏',删除:'已删除'})[action];x.history.unshift('林晚 · '+action+' · '+x.reason);log.unshift(x.title+' · '+action+' · '+x.reason);x.reason='';detail=false;render();toast(x.type+' #'+x.id+' '+x.status);$('#r'+current)?.focus()}
const row=(title,info,actions='')=>`<div class="line row"><div><h3>${esc(title)}</h3><small>${esc(info)}</small></div><div class="push line">${actions}</div></div>`
const btn=(label,fn,cls='')=>`<button class="${cls}" onclick="${fn}">${label}</button>`
const paths={
 5:[['社区频道','频道和分组 → 选中频道 → 编辑名称、简介与访问范围。关闭前确认影响。'],['社区云盘','查看共享文件 → 核对上传者和引用 → 按权限管理文件。审核文件请从内容审核进入。']],
 7:[['首页卡片','选择社区首页 → 编辑组件或生成草稿 → 对比移动端和桌面端预览 → 校验并确认发布。'],['版本历史','选择历史版本 → 对比差异 → 确认回滚并生成新版本。']],
 8:[['字段定义','新增字段 → 选择类型、默认值与可见范围 → 保存。'],['成员字段值','查找成员 → 修改可写字段 → 保存。'],['资料卡片设置','选择公开字段 → 调整顺序 → 查看空值与默认值 → 保存。']],
 9:[['排行榜设置','选择可排序的数值字段 → 设置周期、排序与展示数量 → 检查公开范围。']],
 11:[['社区词库','新建词条 → 指定处理方式 → 保存。平台词库仅在平台管理端维护。'],['文本拦截记录','核对命中来源、处置和时间，再返回社区词库调整规则。']],
 12:[['回调列表','选择事件 → 查看参数及允许的操作 → 编辑草稿 → 试运行 → 保存后确认启用。'],['执行记录','选择回调 → 按时间查看耗时和错误摘要 → 返回回调停用异常版本。']],
 13:[['趋势','选择北京时间范围与指标 → 查看按日趋势和统计时间。'],['分区明细','沿用同一时间范围，比较各分区发帖量和评论量。']]}
const rules=[['器材',true,false],['暗房',false,true]],policies=[['通过','转人工','通过'],['通过','转人工','转人工']]
let theme='#336e52',mode='浅色'
function other(){switch(page){
 case 1:return (requests.map(n=>row(n,'申请加入'+community,btn('拒绝',`manage('${n}','拒绝')`)+btn('批准',`manage('${n}','批准')`,'primary'))).join('')||'<p>暂无待审申请。</p>')+row('加入方式',join?'加入需审核':'可直接加入',goto(3,'修改加入方式'))
 case 2:return members.map((n,i)=>row(n,i===0?'社区管理员 · 当前账号':'普通成员 · '+(restricted.has(n)?'已限制发帖':'正常'),i===0?'':(restricted.has(n)?['解除限制','移出社区']:['限制发帖','移出社区']).map((a,j)=>btn(a,`manage('${n}','${a}')`,j?'danger':'')).join(''))).join('')
 case 3:return `<form onsubmit="event.preventDefault();saveSettings(this)"><label>社区名称<input name="titleText" required maxlength="40" value="${esc(community)}"></label><label>社区简介<textarea name="intro" rows="4" maxlength="255">${esc(description)}</textarea></label><label class="line"><input type="checkbox" name="approval" ${join?'checked':''}>加入需审核</label><label class="line"><input type="checkbox" name="posting" ${only?'checked':''}>仅成员可发帖</label><p>两项条件独立生效，访客仍可查看公开内容。</p><br><button class="primary">保存社区资料</button></form>`
 case 4:return rules.map(([n,t,r],i)=>row(n,(t?'标题必填':'标题可选')+' · '+(r?'提交后审核':'按社区策略审核'),btn('编辑规则','edit('+i+')'))).join('')+row('默认审核策略','查看新内容的风险分流方式。',goto(10))
 case 6:return `<div class="panes"><div><h3>主题设置</h3><label>主题颜色<input type="color" id="accent" value="${theme}" oninput="preview()"></label><label>显示模式<select id="mode" onchange="preview()">${options(['浅色','深色','跟随系统'],mode)}</select></label><div class="line"><button class="primary" onclick="theme=$('#accent').value;mode=$('#mode').value;log.unshift('保存社区主题');toast('示例主题已保存')">保存社区主题</button><button onclick="render()">还原更改</button></div></div><div><h3>社区首页预览</h3><div class="sample"><h2>${esc(community)}</h2><small>${esc(description)}</small><span>全部</span>　器材　暗房<hr><h3>第一次尝试400度黑白卷</h3><p>颗粒比预想的明显，但在阴天反而很合适。</p></div></div></div>`+row('首页布局与内容','主视觉、公告和动作在卡片编辑器里单独发布。',goto(7))
 case 10:return `<p>保存后对新提交生效。高风险固定转人工，已有处置不变。</p><div class="panes">${policies.map((a,i)=>`<form onsubmit="event.preventDefault();savePolicy(${i},this)"><h2>${i?'云盘审核':'帖子审核'}</h2><small>${i?'上传到社区云盘的共享文件':'帖子、评论与随内容提交的媒体'}</small>${a.map((v,j)=>`<label>${['低风险','中风险','模型失败且未命中拦截词'][j]}<select onchange="this.form.querySelector('button').disabled=false">${options(j===2?['通过','转人工','拦截']:['通过','转人工'],v)}</select></label>`).join('')}<button class="primary" disabled>保存${i?'云盘':'帖子'}策略</button></form>`).join('')}</div>`
 case 14:return log.map(x=>row(x,'林晚 · 本次原型操作')).join('')||'<p>本次尚无示例操作记录。</p>'
 default:return '<small>路径示意 · 以下为现有工具的改版入口，原型不执行实际操作。</small>'+paths[page].map(x=>row(...x)).join('')+(page===5?btn('查看待审文件',"clearFilters('待审核');kind='文件';show(0)"):'')
}}
function saveSettings(f){if(!f.titleText.value.trim())return toast('请输入社区名称');community=f.titleText.value.trim();description=f.intro.value;only=f.posting.checked;join=f.approval.checked;log.unshift('保存社区资料');render();toast('社区资料已保存')}
function preview(){let box=$('.sample');box.style.setProperty('--accent',$('#accent').value);box.classList.toggle('dark',$('#mode').value==='深色'||($('#mode').value==='跟随系统'&&matchMedia('(prefers-color-scheme:dark)').matches))}
function savePolicy(i,f){policies[i]=Array.from(f.querySelectorAll('select'),s=>s.value);f.querySelector('button').disabled=true;log.unshift('保存'+(i?'云盘':'帖子')+'审核策略');toast((i?'云盘':'帖子')+'策略已保存')}
function manage(n,a){modal(a+' · '+n,`<p>只影响“${esc(community)}”内的成员关系或权限。</p><form onsubmit="event.preventDefault();changeMember('${n}','${a}',this.reason.value)"><label>${page===1?'审批说明':'处理原因'}<input name="reason" maxlength="255" ${a==='批准'?'':'required'}></label><div class="line"><button type="button" onclick="dialog.close()">取消</button><button class="primary push ${a==='移出社区'?'danger':''}">确认${a}</button></div></form>`)}
function changeMember(n,a,s){if(a!=='批准'&&!s.trim())return;if(page===1)requests=requests.filter(t=>t!==n);if(a==='批准')members.push(n);if(a==='移出社区')members=members.filter(t=>t!==n);if(a==='限制发帖')restricted.add(n);else restricted.delete(n);log.unshift(a+' · '+n+' '+s);dialog.close();render();toast(n+' · 已'+a)}
function edit(i){let [n,t,r]=rules[i];modal(n+' · 发帖规则',`<form onsubmit="event.preventDefault();rules[${i}]=['${n}',this.head.checked,this.review.checked];dialog.close();render();log.unshift('更新分区规则 · ${n}');toast('分区规则已保存')"><label class="line"><input type="checkbox" name="head" ${t?'checked':''}>标题必填</label><label class="line"><input type="checkbox" name="review" ${r?'checked':''}>提交后审核</label><p>保存后立即对新投稿生效，保留历史帖子。</p><div class="line"><button type="button" onclick="dialog.close()">取消</button><button class="primary push">保存规则</button></div></form>`)}
render()
