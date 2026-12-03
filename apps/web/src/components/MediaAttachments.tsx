/**
 * 内容附件展示
 * -------------------------------------------------------------
 * 审核场景必须能直接看到图片/视频本身，否则无法判断风险。
 * - 图片：点击调用 Taro.previewImage 全屏预览
 * - 视频：内嵌 Video 组件，可直接播放
 * - 文件：只显示文件名，点击提示需在云盘模块下载（避免在审核页触发未知文件下载）
 */

import Taro from '@tarojs/taro';
import { Image, Text, Video, View } from '@tarojs/components';
import type { ContentAttachment } from '../types/moderation';

interface Props {
  attachments?: ContentAttachment[];
}

export default function MediaAttachments({ attachments }: Props) {
  if (!attachments || attachments.length === 0) return null;

  const images = attachments.filter((one) => one.kind === 'IMAGE').map((one) => one.url);

  const previewImage = (url: string) => {
    Taro.previewImage({ current: url, urls: images.length > 0 ? images : [url] });
  };

  return (
    <View className="mo-attachments">
      {attachments.map((one) => {
        if (one.kind === 'IMAGE') {
          return (
            <View key={one.id} className="mo-attachment" onClick={() => previewImage(one.url)}>
              <Image className="mo-attachment-img" src={one.url} mode="aspectFill" />
            </View>
          );
        }
        if (one.kind === 'VIDEO') {
          return (
            <Video
              key={one.id}
              src={one.url}
              poster={one.coverUrl}
              controls
              style={{ width: '100%', height: '200px', borderRadius: '8px' }}
            />
          );
        }
        // 音频/文件统一用文本卡片占位，避免在审核页里触发下载
        return (
          <View key={one.id} className="mo-attachment">
            <View className="mo-attachment-file">
              <Text>{one.name || one.url}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}
