import { useState } from "react";
import Taro, { useDidShow, useRouter } from "@tarojs/taro";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { communityManagementPath } from "@/services/management";

export default function LegacyCardEditorPage() {
  const { params } = useRouter();
  const [failed, setFailed] = useState(false);
  const openEditor = () => {
    const query = new URLSearchParams({ tab: "decoration" });
    if (params.communityId) query.set("communityId", params.communityId);
    setFailed(false);
    void Taro.redirectTo({ url: `${communityManagementPath}?${query}`, fail: () => setFailed(true) });
  };
  useDidShow(openEditor);
  return <PageFrame>
    {failed ? <PageState kind="error" title="无法打开社区装修" retry={openEditor} /> :
      <PageState kind="loading" message="正在打开社区装修" />}
  </PageFrame>;
}
