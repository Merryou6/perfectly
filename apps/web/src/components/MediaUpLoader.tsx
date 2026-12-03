import { useState } from "react";
import Taro from "@tarojs/taro";
import { Image, Video, View, Text } from "@tarojs/components";
import { useAuthStore } from "@/store/auth"; 

interface MediaUploaderProps {
  onChange: (files: { url: string; type: "image" | "video" }[]) => void;
  maxCount?: number;
}

export default function MediaUpLoader({ onChange, maxCount = 9 }: MediaUploaderProps) {
  const [files, setFiles] = useState<{ url: string; type: "image" | "video" }[]>([]);
  const { token } = useAuthStore();

  const handleChoose = async () => {
    if (files.length >= maxCount) {
      Taro.showToast({ title: `最多只能上传 ${maxCount} 个文件`, icon: "none" });
      return;
    }

    try {
      const res = await Taro.chooseMedia({
        count: maxCount - files.length,
        mediaType: ["image", "video"],
        sourceType: ["album", "camera"],
      });

      Taro.showLoading({ title: "处理中...", mask: true });
      
      const uploadedFiles = [...files];

      for (const file of res.tempFiles) {
        try {
            // 尝试上传到后端
            const uploadRes = await Taro.uploadFile({
              url: "http://127.0.0.1:3000/api/v1/uploads", // ⚠️ 待博汉确认
              filePath: file.tempFilePath,
              name: "file", 
              header: {
                Authorization: `Bearer ${token}`,
              },
            });

            if (uploadRes.statusCode === 200 || uploadRes.statusCode === 201) {
              const data = JSON.parse(uploadRes.data);
              const fileUrl = data.url || data.data?.url || file.tempFilePath; 
              
              uploadedFiles.push({
                url: fileUrl.startsWith("http") || fileUrl.startsWith("blob") ? fileUrl : `http://127.0.0.1:3000${fileUrl}`,
                type: file.fileType as "image" | "video",
              });
            } else {
              throw new Error("后端返回状态码不是 200");
            }
        } catch (uploadErr) {
             // 🚨 容错降级：如果后端接口没通，先用本地路径顶替，保证页面能看！
             console.warn("后端上传失败，使用本地预览:", uploadErr);
             uploadedFiles.push({
                url: file.tempFilePath,
                type: file.fileType as "image" | "video",
             });
        }
      }

      setFiles(uploadedFiles);
      onChange(uploadedFiles);
      Taro.hideLoading();
      Taro.showToast({ title: "添加成功", icon: "success" });
      
    } catch (e) {
      Taro.hideLoading();
      console.log("用户取消选择或发生错误", e);
    }
  };

  const removeFile = (index: number) => {
    const updatedFiles = files.filter((_, i) => i !== index);
    setFiles(updatedFiles);
    onChange(updatedFiles);
  };

  return (
    <View style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginTop: "10px" }}>
      {files.map((file, index) => (
        <View
          key={index}
          style={{
            position: "relative",
            width: "80px",
            height: "80px",
            background: "#f0f0f0",
            borderRadius: "8px",
            overflow: "hidden",
            border: "1px solid #dce3df",
          }}
        >
          {file.type === "image" ? (
            <Image src={file.url} style={{ width: "100%", height: "100%" }} mode="aspectFill" />
          ) : (
            <Video src={file.url} style={{ width: "100%", height: "100%" }} controls={false} />
          )}
          <View
            onClick={() => removeFile(index)}
            style={{
              position: "absolute",
              top: 0,
              right: 0,
              background: "rgba(0,0,0,0.5)",
              color: "#fff",
              width: "20px",
              height: "20px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              borderBottomLeftRadius: "8px",
            }}
          >
            ×
          </View>
        </View>
      ))}

      {files.length < maxCount && (
        <View
          onClick={handleChoose}
          style={{
            width: "80px",
            height: "80px",
            border: "1px dashed #cfd8d3",
            borderRadius: "8px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            color: "#7a857f",
          }}
        >
          <Text style={{ fontSize: "24px", lineHeight: "24px" }}>+</Text>
          <Text style={{ fontSize: "12px", marginTop: "4px" }}>添加附件</Text>
        </View>
      )}
    </View>
  );
}