/**
 * 页面配置：审核队列
 * 说明：Taro 3 也支持 definePageConfig()，这里用普通对象导出，
 * 不依赖全局类型声明，复制到你们工程里不会因为类型告警报错。
 */
export default {
  navigationBarTitleText: '内容审核与人工复核',
  navigationBarBackgroundColor: '#ffffff',
  navigationBarTextStyle: 'black',
  // 审核队列由 useDidShow 主动刷新，关闭下拉刷新避免重复请求
  enablePullDownRefresh: false,
  backgroundTextStyle: 'dark',
};
