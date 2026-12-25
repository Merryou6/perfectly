const properties = {
  event: 'id, type, time, source',
  community: 'id, name, memberCount',
  user: 'id, name, role, fields',
  post: 'id, title, type, author.id, author.name, section.id, section.name',
  section: 'id, name',
  comment: 'id, content, author.id, author.name, parentId',
  channel: 'id, name',
  message: 'id, text',
  file: 'id, name, size, mimeType, uploaderId',
};
const methods = ['alert(message)', 'user.notify(message)', 'community.broadcast(message)', 'community.publishAnnouncement(title, content?)', 'console.log(...values)'];
const definitions = [
  ["USER_ONLINE","用户上线","已加入成员首次连接社区，多端合并","","community.broadcast(user.name + \" 闪亮登场！\")"],
  ["AFTER_MEMBER_JOIN","成功加入","加入或审批通过后"],
  ["AFTER_MEMBER_LEAVE","退出社区","退出或移出后，成员字段仅可读"],
  ["BEFORE_POST_PUBLISH","发帖前","新帖子正式提交前","post section"],
  ["AFTER_POST_PUBLISH","帖子公开后","新帖子首次公开后","post section"],
  ["BEFORE_POST_VIEW","查看帖子前","请求公开详情，返回正文前","post section","if ((user.fields.level ?? 0) < 5) {\n  alert(\"等级达到5级后才能查看帖子\")\n  return false\n}"],
  ["AFTER_POST_VIEW","查看帖子后","成功打开公开详情后","post section","user.fields.coins += 5"],
  ["BEFORE_COMMENT","评论前","创建评论或回复前","post comment"],
  ["AFTER_COMMENT","评论公开后","评论或回复首次公开后","post comment"],
  ["AFTER_VOTE","投票后","首次投票后","post"],
  ["AFTER_RATE","参与打分后","首次参与多对象打分后","post"],
  ["AFTER_LOTTERY_JOIN","参与抽奖后","首次报名后","post"],
  ["AFTER_ANSWER_ACCEPTED","回答被采纳后","采纳结果发生变化后，成员为被采纳者","post comment"],
  ["AFTER_PREDICTION_JOIN","参与竞猜后","首次提交预测后","post"],
  ["BEFORE_MESSAGE_SEND","发送消息前","新文字消息保存前","channel message"],
  ["AFTER_MESSAGE_SEND","发送消息后","新文字消息提交后","channel message"],
  ["AFTER_FILE_UPLOAD","云盘文件公开后","共享文件首次公开后","file"],
  ["BEFORE_FILE_DOWNLOAD","云盘下载前","成员显式下载单个文件前","file"]
];
exports.catalog = definitions.map(([event, label, timing, params, example]) => ({
  event, label, timing, blocking: event.startsWith('BEFORE_'),
  parameters: Object.fromEntries(['user', 'community', 'event', ...params ? params.split(' ') : []].map(key => [key, properties[key]])),
  methods: methods.filter(method => event !== 'AFTER_MEMBER_LEAVE' || !method.startsWith('user.notify')),
  example: example || 'console.log(event.type, user.name)',
}));
