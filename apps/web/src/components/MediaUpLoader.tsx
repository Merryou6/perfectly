import { useEffect, useRef, useState } from "react";
import Taro from "@tarojs/taro";
import { Image, Video, View, Text } from "@tarojs/components";

type MediaPreview = {
  url: string;
  type: "image" | "video";
};

const MAX_COUNT = 9;

function getPreviewType(fileType: string | undefined): MediaPreview["type"] | undefined {
  if (fileType === "image" || fileType?.startsWith("image/")) return "image";
  if (fileType === "video" || fileType?.startsWith("video/")) return "video";
}

function releasePreview(url: string) {
  if (url.startsWith("blob:")) {
    URL.revokeObjectURL(url);
  }
}

export default function MediaUpLoader() {
  const [files, setFiles] = useState<MediaPreview[]>([]);
  const [choosing, setChoosing] = useState(false);
  const activeUrls = useRef(new Set<string>());
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const urls = activeUrls.current;
    return () => {
      mounted.current = false;
      urls.forEach(releasePreview);
      urls.clear();
    };
  }, []);

  const handleChoose = async () => {
    const remaining = MAX_COUNT - files.length;
    if (choosing || remaining <= 0) return;
    setChoosing(true);

    try {
      const { tempFiles } = await Taro.chooseMedia({
        count: remaining,
        mediaType: ["image", "video"],
        sourceType: ["album", "camera"],
      });
      const selected: MediaPreview[] = [];
      for (const file of tempFiles) {
        const url = file.tempFilePath;
        const type = getPreviewType(file.fileType);
        if (!mounted.current || selected.length >= remaining || !type) {
          releasePreview(url);
          continue;
        }
        activeUrls.current.add(url);
        selected.push({ url, type });
      }
      if (mounted.current && selected.length > 0) {
        setFiles((previous) => [...previous, ...selected]);
      }
    } catch {
      // Canceling the system picker leaves the current previews in place.
    } finally {
      if (mounted.current) setChoosing(false);
    }
  };

  const removeFile = (url: string) => {
    activeUrls.current.delete(url);
    releasePreview(url);
    setFiles((previous) => previous.filter((file) => file.url !== url));
  };

  return (
    <View style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginTop: "10px" }}>
      {files.map((file) => (
        <View
          key={file.url}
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
            onClick={() => removeFile(file.url)}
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

      {files.length < MAX_COUNT && (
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
          <Text style={{ fontSize: "12px", marginTop: "4px" }}>{choosing ? "选择中" : "选择文件"}</Text>
        </View>
      )}
    </View>
  );
}
